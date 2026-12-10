# -*- coding: utf-8 -*-
from flask import Blueprint, jsonify
from harmony.proxmox.ssh_exec import ssh_read
from harmony.api.errors import report_errors
import logging

logger = logging.getLogger('harmony.api.unix_users')
bp = Blueprint('unix_users', __name__, url_prefix='/api/unix-users')
report_errors(bp)

def _parse_users(out: str) -> list:
    """Parse `getent passwd` + `getent group sudo` + `lastlog` (---SPLIT---)."""
    sections = (out or '').split('---SPLIT---')
    passwd_part = sections[0] if len(sections) > 0 else ''
    sudo_part = sections[1] if len(sections) > 1 else ''
    lastlog_part = sections[2] if len(sections) > 2 else ''
    locked_part = sections[3] if len(sections) > 3 else ''

    users = []
    by_name = {}
    for line in passwd_part.splitlines():
        parts = line.split(':')
        if len(parts) < 7:
            continue
        try:
            uid = int(parts[2])
            gid = int(parts[3])
        except ValueError:
            continue
        u = {
            'username': parts[0],
            'uid': uid,
            'gid': gid,
            'shell': parts[6],
            'home': parts[5],
            'sudo': uid == 0,
            'last_login': '—',
            'locked': False,
        }
        users.append(u)
        by_name[parts[0]] = u

    # getent group sudo -> "sudo:x:27:user1,user2"
    for line in sudo_part.splitlines():
        parts = line.split(':')
        if len(parts) >= 4 and parts[0] == 'sudo':
            for member in parts[3].split(','):
                member = member.strip()
                if member in by_name:
                    by_name[member]['sudo'] = True

    for name in locked_part.split():
        if name in by_name:
            by_name[name]['locked'] = True
    # lastlog : "Username  Port  From  Latest" — on saute l'en-tête
    for line in lastlog_part.splitlines():
        if not line.strip():
            continue
        cols = line.split()
        if cols[0] in ('Username', 'Nom'):
            continue
        name = cols[0]
        if name not in by_name:
            continue
        if '**Never logged in**' in line:
            by_name[name]['last_login'] = None
        else:
            # tout après la 1ère colonne (Port/From + date)
            rest = line[len(cols[0]):].strip()
            by_name[name]['last_login'] = rest or '—'
    return users


@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_users(cluster_id: str, node: str):
    cmd = ("getent passwd"
           "; echo '---SPLIT---'; "
           "getent group sudo"
           "; echo '---SPLIT---'; "
           "lastlog 2>/dev/null"
           "; echo '---SPLIT---'; "
           # Les noms seulement : les empreintes de mots de passe restent sur le serveur
           "getent shadow | awk -F: '$2 ~ /^!/ {print $1}'")
    users = _parse_users(ssh_read(cluster_id, cmd, node, timeout=10))
    if not users:
        raise RuntimeError(f'Liste des comptes illisible sur {node}')
    return jsonify(users)
