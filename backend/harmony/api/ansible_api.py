# -*- coding: utf-8 -*-
"""
Harmony — API Ansible (playbooks et jobs).

GET    /api/ansible/playbooks             → liste des playbooks sauvegardés
POST   /api/ansible/playbooks             → body: {name, content} → {id}
DELETE /api/ansible/playbooks/<id>        → supprime un playbook

GET    /api/ansible/jobs                  → liste des jobs
GET    /api/ansible/jobs/<job_id>         → détail d'un job avec output

POST   /api/ansible/run
         body: {"playbook_id": "xxx", "hosts": "192.168.1.1,...", "credential_id": "…", "extra_vars": {...}}
         credential_id : un compte SSH du coffre (clé ou mot de passe). Le secret
         passe par un fichier privé, jamais par la ligne de commande ni la base.
         Lance ansible-playbook en arrière-plan (thread daemon).
         Retourne immédiatement: {"job_id": "xxx", "status": "running"}
"""

import os
import re
import shutil
import uuid
import json
import logging
import threading
import subprocess
import tempfile
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from harmony import db
from harmony.trust import known_hosts_path
from harmony.plugins.guard import require_plugin

logger = logging.getLogger('harmony.api.ansible')
bp = Blueprint('ansible', __name__, url_prefix='/api/ansible')
PLUGIN_ID = 'plugin-ansible'


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ── Playbooks ─────────────────────────────────────────────────────────────────

@bp.route('/playbooks', methods=['GET'])
@require_plugin(PLUGIN_ID)
def list_playbooks():
    try:
        playbooks = db.load_ansible_playbooks()
        return jsonify({'playbooks': playbooks})
    except Exception as e:
        logger.warning(f'list_playbooks: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/playbooks', methods=['POST'])
@require_plugin(PLUGIN_ID)
def create_playbook():
    body = request.get_json(silent=True) or {}
    name    = body.get('name', '').strip()
    content = body.get('content', '').strip()

    if not name:
        return jsonify({'error': '"name" requis'}), 400
    if not content:
        return jsonify({'error': '"content" requis'}), 400

    pid = str(uuid.uuid4())
    try:
        db.save_ansible_playbook(pid, name, content, _now())
        return jsonify({'id': pid}), 201
    except Exception as e:
        logger.warning(f'create_playbook: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/playbooks/<playbook_id>', methods=['DELETE'])
@require_plugin(PLUGIN_ID)
def delete_playbook(playbook_id):
    try:
        db.delete_ansible_playbook(playbook_id)
        return jsonify({'ok': True})
    except Exception as e:
        logger.warning(f'delete_playbook {playbook_id}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Jobs ──────────────────────────────────────────────────────────────────────

@bp.route('/jobs', methods=['GET'])
@require_plugin(PLUGIN_ID)
def list_jobs():
    try:
        jobs = db.list_ansible_jobs()
        return jsonify({'jobs': jobs})
    except Exception as e:
        logger.warning(f'list_jobs: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/jobs/<job_id>', methods=['GET'])
@require_plugin(PLUGIN_ID)
def get_job(job_id):
    try:
        job = db.get_ansible_job(job_id)
        if not job:
            return jsonify({'error': 'Job introuvable'}), 404
        return jsonify({'job': job})
    except Exception as e:
        logger.warning(f'get_job {job_id}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Run ───────────────────────────────────────────────────────────────────────

def _ansible_env() -> dict:
    """Environnement d'ansible-playbook : sans les secrets d'Harmony."""
    env = {k: v for k, v in os.environ.items() if not k.startswith('HARMONY_')}
    # Retenir l'identité de chaque serveur au premier contact, puis refuser si elle change
    env.setdefault('ANSIBLE_SSH_COMMON_ARGS',
                   '-o StrictHostKeyChecking=accept-new -o HashKnownHosts=no '
                   f'-o UserKnownHostsFile="{known_hosts_path()}"')
    env.setdefault('ANSIBLE_NOCOLOR', '1')
    return env


HOST = re.compile(r'[A-Za-z0-9][A-Za-z0-9._:-]{0,252}')
SSH_TYPES = ('ssh_key', 'ssh_password')


def _write(folder: str, name: str, content: str) -> str:
    path = os.path.join(folder, name)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(content)
    return path


def _run_ansible(job_id: str, playbook_content: str, hosts: str, extra_vars: dict, cred: dict):
    """Exécute ansible-playbook et garde son résultat. cred : compte SSH du coffre, secret compris."""
    folder = tempfile.mkdtemp(prefix='harmony_ansible_')  # 0700 : lisible par Harmony seul
    secret = cred.get('secret') or ''
    try:
        playbook = _write(folder, 'playbook.yml', playbook_content)
        host_list = [h.strip() for h in hosts.split(',') if h.strip()]
        inventory = _write(folder, 'inventory.ini', '[harmony_targets]\n' + '\n'.join(host_list) + '\n')
        access = {'ansible_port': int(cred.get('port') or 22)}
        cmd = ['ansible-playbook', playbook, '-i', inventory, '-u', cred.get('username') or 'root']
        if cred['type'] == 'ssh_key':
            cmd += ['--private-key', _write(folder, 'key', secret.strip() + '\n')]
        else:
            access['ansible_password'] = secret
        # `hosts: "{{ hosts }}"` dans un playbook désigne les machines choisies
        cmd += ['--extra-vars', '@' + _write(folder, 'access.json', json.dumps(access)),
                '--extra-vars', json.dumps({'hosts': 'harmony_targets', **extra_vars})]

        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, env=_ansible_env())
        output = ''.join(proc.stdout)
        proc.wait()
        if secret:  # au cas où une tâche l'afficherait
            output = output.replace(secret, '***')
        db.update_ansible_job(job_id, status='success' if proc.returncode == 0 else 'failed', output=output)

    except FileNotFoundError:
        db.update_ansible_job(job_id, status='error',
                              output="Ansible n'est pas installé sur le serveur Harmony.")
    except Exception as e:
        logger.warning(f'ansible run job {job_id}: {e}')
        db.update_ansible_job(job_id, status='error', output=str(e))
    finally:
        shutil.rmtree(folder, ignore_errors=True)


@bp.route('/run', methods=['POST'])
@require_plugin(PLUGIN_ID)
def run_playbook():
    body = request.get_json(silent=True) or {}
    playbook_id = body.get('playbook_id') or ''
    hosts = body.get('hosts') or ''
    extra_vars = body.get('extra_vars') or {}
    if not isinstance(playbook_id, str) or not playbook_id.strip():
        return jsonify({'error': '"playbook_id" requis'}), 400
    host_list = [h.strip() for h in hosts.split(',') if h.strip()] if isinstance(hosts, str) else []
    if not host_list:
        return jsonify({'error': 'Indiquer au moins une machine'}), 400
    wrong = [h for h in host_list if not HOST.fullmatch(h)]
    if wrong:
        return jsonify({'error': f'Machine invalide : {wrong[0]} (nom ou adresse IP)'}), 400
    if not isinstance(extra_vars, dict):
        return jsonify({'error': 'Variables invalides'}), 400
    cred = db.get_credential(body.get('credential_id') or '')
    if not cred or cred.get('type') not in SSH_TYPES:
        return jsonify({'error': 'Choisir un compte SSH du coffre (clé ou mot de passe)'}), 400

    try:
        playbook = db.get_ansible_playbook(playbook_id.strip())
        if not playbook:
            return jsonify({'error': 'Playbook introuvable'}), 404

        job_id = str(uuid.uuid4())
        now = _now()
        hosts = ','.join(host_list)
        db.save_ansible_job(job_id, playbook['id'], hosts, 'running', '', now, now)
        db.update_credential_last_used(cred['id'])

        threading.Thread(target=_run_ansible, daemon=True,
                         args=(job_id, playbook['content'], hosts, extra_vars, cred)).start()

        logger.info(f'Ansible job lancé: {job_id} (playbook={playbook_id})')
        return jsonify({'job_id': job_id, 'status': 'running'}), 202

    except Exception as e:
        logger.warning(f'run_playbook: {e}')
        return jsonify({'error': str(e)}), 500
