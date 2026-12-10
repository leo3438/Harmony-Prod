# -*- coding: utf-8 -*-
"""
Harmony — API Ansible (playbooks et jobs).

GET    /api/ansible/playbooks             → liste des playbooks sauvegardés
POST   /api/ansible/playbooks             → body: {name, content} → {id}
DELETE /api/ansible/playbooks/<id>        → supprime un playbook

GET    /api/ansible/jobs                  → liste des jobs
GET    /api/ansible/jobs/<job_id>         → détail d'un job avec output

POST   /api/ansible/run
         body: {"playbook_id": "xxx", "hosts": "192.168.1.1,...", "extra_vars": {...}}
         Lance ansible-playbook en arrière-plan (thread daemon).
         Retourne immédiatement: {"job_id": "xxx", "status": "running"}
"""

import os
import uuid
import json
import logging
import threading
import subprocess
import tempfile
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from harmony import db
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
    known_hosts = os.path.join(
        os.path.abspath(os.environ.get('HARMONY_DATA_DIR', './data')), 'known_hosts')
    env.setdefault('ANSIBLE_SSH_COMMON_ARGS',
                   '-o StrictHostKeyChecking=accept-new '
                   f'-o UserKnownHostsFile="{known_hosts}"')
    env.setdefault('ANSIBLE_NOCOLOR', '1')
    return env


def _run_ansible(job_id: str, playbook_content: str, hosts: str, extra_vars: dict):
    """Exécute ansible-playbook dans un thread daemon et met à jour le job en DB."""
    tmp_playbook = None
    tmp_inventory = None
    try:
        # Écrire le playbook dans un fichier temporaire
        with tempfile.NamedTemporaryFile(
            mode='w', suffix='.yml', prefix='harmony_pb_',
            delete=False, dir='/tmp'
        ) as f:
            f.write(playbook_content)
            tmp_playbook = f.name

        # Créer l'inventory
        host_list = [h.strip() for h in hosts.split(',') if h.strip()]
        inventory_content = '[harmony_targets]\n' + '\n'.join(host_list) + '\n'
        with tempfile.NamedTemporaryFile(
            mode='w', suffix='.ini', prefix='harmony_inv_',
            delete=False, dir='/tmp'
        ) as f:
            f.write(inventory_content)
            tmp_inventory = f.name

        # Construire la commande
        cmd = ['ansible-playbook', tmp_playbook, '-i', tmp_inventory]
        # `hosts: "{{ hosts }}"` dans un playbook désigne les machines choisies
        cmd += ['--extra-vars', json.dumps({'hosts': 'harmony_targets', **extra_vars})]

        # Lancer le process
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            env=_ansible_env(),
        )
        output_lines = []
        for line in proc.stdout:
            output_lines.append(line)

        proc.wait()
        final_output = ''.join(output_lines)
        status = 'success' if proc.returncode == 0 else 'failed'
        db.update_ansible_job(job_id, status=status, output=final_output)

    except FileNotFoundError:
        db.update_ansible_job(job_id, status='error',
                              output="Ansible n'est pas installé sur le serveur Harmony.")
    except Exception as e:
        logger.warning(f'ansible run job {job_id}: {e}')
        db.update_ansible_job(job_id, status='error', output=str(e))
    finally:
        # Nettoyage des fichiers temporaires
        for tmp in [tmp_playbook, tmp_inventory]:
            if tmp:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass


@bp.route('/run', methods=['POST'])
@require_plugin(PLUGIN_ID)
def run_playbook():
    body = request.get_json(silent=True) or {}
    playbook_id = body.get('playbook_id', '').strip()
    hosts       = body.get('hosts', '').strip()
    extra_vars  = body.get('extra_vars', {})

    if not playbook_id:
        return jsonify({'error': '"playbook_id" requis'}), 400
    if not hosts:
        return jsonify({'error': '"hosts" requis'}), 400

    try:
        playbook = db.get_ansible_playbook(playbook_id)
        if not playbook:
            return jsonify({'error': 'Playbook introuvable'}), 404

        job_id = str(uuid.uuid4())
        now = _now()
        db.save_ansible_job(job_id, playbook_id, hosts, 'running', '', now, now)

        # Lancer en arrière-plan (thread daemon)
        t = threading.Thread(
            target=_run_ansible,
            args=(job_id, playbook['content'], hosts, extra_vars or {}),
            daemon=True,
        )
        t.start()

        logger.info(f'Ansible job lancé: {job_id} (playbook={playbook_id})')
        return jsonify({'job_id': job_id, 'status': 'running'}), 202

    except Exception as e:
        logger.warning(f'run_playbook: {e}')
        return jsonify({'error': str(e)}), 500
