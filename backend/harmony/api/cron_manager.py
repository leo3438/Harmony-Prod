# -*- coding: utf-8 -*-
import hashlib
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.api.errors import report_errors
from harmony.proxmox.ssh_exec import ssh_read
import logging

logger = logging.getLogger('harmony.api.cron_manager')
bp = Blueprint('cron_manager', __name__, url_prefix='/api/crons')
report_errors(bp)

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


@bp.route('/<cluster_id>', methods=['GET'])
def list_crons(cluster_id: str):
    node = request.args.get('node')
    client = mgr.require(cluster_id)
    nodes = [node] if node else [
        n['node'] for n in client.nodes() if n.get('status') == 'online']
    cmd = ("for u in $(cut -d: -f1 /etc/passwd); do "
           "crontab -l -u \"$u\" 2>/dev/null "
           "| grep -vE '^[[:space:]]*#' | grep -vE '^[[:space:]]*$' "
           "| sed \"s|^|$u\\t|\"; done"
           "; echo '---SPLIT---'; "
           "grep -vE '^[[:space:]]*#|^[[:space:]]*$' /etc/crontab 2>/dev/null")
    crons = []
    for n in nodes:
        crons += _parse_crons(ssh_read(cluster_id, cmd, n, timeout=12), n)
    return jsonify(crons)

