# -*- coding: utf-8 -*-
import uuid, datetime, hashlib
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging

logger = logging.getLogger('harmony.api.cron_manager')
bp = Blueprint('cron_manager', __name__, url_prefix='/api/crons')

DEMO_CRONS = [
    {'id':'c1','node':'pve01','user':'root',   'schedule':'0 3 * * *',  'command':'/usr/local/bin/backup.sh',        'desc':'Backup quotidien',    'last_run':'2026-06-01 03:00','next_run':'2026-06-02 03:00','enabled':True},
    {'id':'c2','node':'pve01','user':'root',   'schedule':'*/5 * * * *','command':'/usr/local/bin/health-check.sh',  'desc':'Health check VMs',    'last_run':'2026-06-01 14:55','next_run':'2026-06-01 15:00','enabled':True},
    {'id':'c3','node':'pve01','user':'app',    'schedule':'0 * * * *',  'command':'python3 /app/sync.py',            'desc':'Sync données',         'last_run':'2026-06-01 14:00','next_run':'2026-06-01 15:00','enabled':True},
    {'id':'c4','node':'pve01','user':'root',   'schedule':'0 4 * * 0',  'command':'apt-get update && apt-get -y upgrade','desc':'Mises à jour auto','last_run':'2026-05-26 04:00','next_run':'2026-06-02 04:00','enabled':False},
    {'id':'c5','node':'pve01','user':'root',   'schedule':'0 0 1 * *',  'command':'/usr/local/bin/monthly-report.sh','desc':'Rapport mensuel',     'last_run':'2026-06-01 00:00','next_run':'2026-07-01 00:00','enabled':True},
    {'id':'c6','node':'pve02','user':'postgres','schedule':'30 1 * * *','command':'pg_dump -U postgres mydb > /backup/db.sql','desc':'Dump PostgreSQL','last_run':'2026-06-01 01:30','next_run':'2026-06-02 01:30','enabled':True},
    {'id':'c7','node':'pve02','user':'root',   'schedule':'*/15 * * * *','command':'/usr/local/bin/logrotate-check.sh','desc':'Rotation logs',     'last_run':'2026-06-01 14:45','next_run':'2026-06-01 15:00','enabled':True},
]


def _cron_id(*parts) -> str:
    """Identifiant court et stable basé sur le contenu de la ligne cron."""
    return hashlib.sha1('|'.join(parts).encode('utf-8', 'replace')).hexdigest()[:8]


def _make_cron(node: str, user: str, schedule: str, command: str) -> dict:
    return {
        'id': _cron_id(node, user, schedule, command),
        'node': node,
        'user': user,
        'schedule': schedule,
        'command': command,
        'desc': '',
        'last_run': '—',
        'next_run': '—',
        'enabled': True,
    }


def _split_schedule(tokens: list):
    """(schedule, command) depuis les tokens cron. Gère @reboot/@daily (1 champ)."""
    if not tokens:
        return '', ''
    if tokens[0].startswith('@'):
        return tokens[0], ' '.join(tokens[1:])
    if len(tokens) < 5:
        return ' '.join(tokens), ''
    return ' '.join(tokens[:5]), ' '.join(tokens[5:])


def _parse_crons(out: str, node: str) -> list:
    """Parse les crontabs utilisateurs + /etc/crontab (---SPLIT---)."""
    user_part, _, system_part = (out or '').partition('---SPLIT---')
    crons = []

    # Section 1 : "user\t<5 champs cron> <command>"
    for line in user_part.splitlines():
        if '\t' not in line:
            continue
        user, rest = line.split('\t', 1)
        rest = rest.strip()
        if not rest:
            continue
        schedule, command = _split_schedule(rest.split())
        if command:
            crons.append(_make_cron(node, user.strip(), schedule, command))

    # Section 2 : /etc/crontab -> "<5 champs> user command" (ou "@daily user command")
    for line in system_part.splitlines():
        line = line.strip()
        if not line:
            continue
        tokens = line.split()
        if tokens[0].startswith('@'):
            # @daily user command...
            if len(tokens) < 3:
                continue
            schedule = tokens[0]
            user = tokens[1]
            command = ' '.join(tokens[2:])
        else:
            if len(tokens) < 7:
                continue
            schedule = ' '.join(tokens[:5])
            user = tokens[5]
            command = ' '.join(tokens[6:])
        crons.append(_make_cron(node, user, schedule, command))
    return crons


def _resolve_node(cluster_id: str, node):
    """Node fourni, sinon 1er nœud online. None si indisponible."""
    if node:
        return node
    try:
        client = mgr.get(cluster_id)
        if not client:
            return None
        for n in (client.nodes() or []):
            if n.get('status') == 'online' and n.get('node'):
                return n['node']
    except Exception as exc:
        logger.debug(f'cron resolve node: {exc}')
    return None


@bp.route('/<cluster_id>', methods=['GET'])
def list_crons(cluster_id: str):
    node = request.args.get('node')
    target = _resolve_node(cluster_id, node)

    if target:
        cmd = ("for u in $(cut -d: -f1 /etc/passwd); do "
               "crontab -l -u \"$u\" 2>/dev/null "
               "| grep -vE '^[[:space:]]*#' | grep -vE '^[[:space:]]*$' "
               "| sed \"s|^|$u\\t|\"; done"
               "; echo '---SPLIT---'; "
               "grep -vE '^[[:space:]]*#|^[[:space:]]*$' /etc/crontab 2>/dev/null")
        out = ssh_exec_safe(cluster_id, cmd, target, timeout=12)
        if out is not None:
            crons = _parse_crons(out, target)
            if crons:
                return jsonify(crons)

    # Fallback démo
    crons = DEMO_CRONS
    if node:
        crons = [c for c in crons if c['node'] == node]
    return jsonify(crons)


@bp.route('/<cluster_id>', methods=['POST'])
def create_cron(cluster_id: str):
    data = request.json or {}
    data['id'] = str(uuid.uuid4())[:8]
    data['enabled'] = data.get('enabled', True)
    data['last_run'] = '—'
    data['next_run'] = '—'
    return jsonify(data), 201


@bp.route('/<cluster_id>/<cron_id>', methods=['PUT'])
def update_cron(cluster_id: str, cron_id: str):
    data = request.json or {}
    data['id'] = cron_id
    return jsonify(data)


@bp.route('/<cluster_id>/<cron_id>', methods=['DELETE'])
def delete_cron(cluster_id: str, cron_id: str):
    return jsonify({'ok': True})


@bp.route('/<cluster_id>/<cron_id>/run', methods=['POST'])
def run_now(cluster_id: str, cron_id: str):
    return jsonify({'ok': True, 'message': 'Exécution déclenchée', 'demo': True})
