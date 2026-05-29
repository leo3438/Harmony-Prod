# -*- coding: utf-8 -*-
"""
ArmonyProx — helpers SSH pour exécuter des commandes sur des nœuds distants.

Toutes les commandes lourdes (qemu-img, qm, virsh, scp…) s'exécutent
via SSH sur le nœud cible. Le backend ArmonyProx orchestre sans avoir
besoin des outils localement.
"""

import json
import logging
from datetime import datetime

log = logging.getLogger('armony.migration')


def run_ssh(host: str, username: str, password: str = None, key_path: str = None,
            command: str = '', timeout: int = 300) -> tuple[str, str, int]:
    """
    Exécute une commande SSH sur un hôte distant.

    Retourne (stdout, stderr, exit_code).
    Lève RuntimeError si la connexion échoue.
    """
    try:
        import paramiko
    except ImportError:
        raise RuntimeError('paramiko requis pour SSH (pip install paramiko)')

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())

    connect_kwargs = {
        'hostname': host,
        'username': username,
        'timeout': 10,
    }
    if password:
        connect_kwargs['password'] = password
    if key_path:
        connect_kwargs['key_filename'] = key_path

    try:
        client.connect(**connect_kwargs)
        stdin, stdout, stderr = client.exec_command(command, timeout=timeout)
        exit_code = stdout.channel.recv_exit_status()
        out = stdout.read().decode('utf-8', errors='replace').strip()
        err = stderr.read().decode('utf-8', errors='replace').strip()
        return out, err, exit_code
    finally:
        client.close()


def run_ssh_checked(host: str, username: str, password: str = None, key_path: str = None,
                    command: str = '', timeout: int = 300) -> str:
    """
    Comme run_ssh, mais lève RuntimeError si exit_code != 0.
    Retourne stdout.
    """
    out, err, rc = run_ssh(host, username, password=password, key_path=key_path,
                           command=command, timeout=timeout)
    if rc != 0:
        raise RuntimeError(f'Commande SSH échouée (rc={rc}): {err or out}')
    return out


def step(job: dict, step_name: str, fn, *args, **kwargs):
    """
    Exécute une étape et met à jour les steps du job en DB.

    - Marque l'étape 'running' avant l'appel
    - 'done' si succès
    - 'error' et re-raise si exception
    """
    from armony import db
    # Marquer running
    new_steps = _update_step_in_list(job, step_name, 'running', '')
    db.update_cross_migration(job['id'], steps=new_steps)
    # Rafraîchir job local pour les prochains appels à step()
    job['steps'] = new_steps

    try:
        result = fn(*args, **kwargs)
        msg = str(result) if result is not None else ''
        new_steps = _update_step_in_list(job, step_name, 'done', msg)
        db.update_cross_migration(job['id'], steps=new_steps)
        job['steps'] = new_steps
        return result
    except Exception as e:
        new_steps = _update_step_in_list(job, step_name, 'error', str(e))
        db.update_cross_migration(job['id'], steps=new_steps)
        job['steps'] = new_steps
        raise


def _update_step_in_list(job: dict, name: str, status: str, message: str) -> str:
    """
    Met à jour ou ajoute une étape dans la liste JSON des steps du job.
    Retourne le JSON sérialisé mis à jour.
    """
    steps = json.loads(job.get('steps') or '[]')
    now = datetime.utcnow().isoformat()

    for s in steps:
        if s['name'] == name:
            s['status'] = status
            s['message'] = message
            s['updated_at'] = now
            return json.dumps(steps)

    steps.append({
        'name': name,
        'status': status,
        'message': message,
        'created_at': now,
        'updated_at': now,
    })
    return json.dumps(steps)
