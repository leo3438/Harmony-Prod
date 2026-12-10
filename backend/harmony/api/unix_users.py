# -*- coding: utf-8 -*-
from flask import Blueprint, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging

logger = logging.getLogger('harmony.api.unix_users')
bp = Blueprint('unix_users', __name__, url_prefix='/api/unix-users')

DEMO_USERS = [
    {'username':'root',     'uid':0,    'gid':0,    'shell':'/bin/bash', 'home':'/root',         'sudo':True,  'last_login':'2026-06-01 09:12', 'locked':False},
    {'username':'deploy',   'uid':1001, 'gid':1001, 'shell':'/bin/bash', 'home':'/home/deploy',  'sudo':True,  'last_login':'2026-06-01 14:33', 'locked':False},
    {'username':'app',      'uid':1002, 'gid':1002, 'shell':'/bin/bash', 'home':'/home/app',     'sudo':False, 'last_login':'2026-05-30 11:05', 'locked':False},
    {'username':'postgres', 'uid':999,  'gid':999,  'shell':'/bin/sh',   'home':'/var/lib/postgresql','sudo':False,'last_login':'—',         'locked':False},
    {'username':'www-data', 'uid':33,   'gid':33,   'shell':'/usr/sbin/nologin','home':'/var/www','sudo':False,'last_login':'—',             'locked':False},
    {'username':'redis',    'uid':998,  'gid':998,  'shell':'/usr/sbin/nologin','home':'/var/lib/redis','sudo':False,'last_login':'—',       'locked':False},
    {'username':'backup',   'uid':1003, 'gid':1003, 'shell':'/bin/bash', 'home':'/home/backup',  'sudo':False, 'last_login':'2026-05-28 03:00', 'locked':False},
    {'username':'oldadmin', 'uid':1004, 'gid':1004, 'shell':'/bin/bash', 'home':'/home/oldadmin','sudo':True,  'last_login':'2026-02-14 08:22', 'locked':True},
]


def _parse_users(out: str) -> list:
    """Parse `getent passwd` + `getent group sudo` + `lastlog` (---SPLIT---)."""
    sections = (out or '').split('---SPLIT---')
    passwd_part = sections[0] if len(sections) > 0 else ''
    sudo_part = sections[1] if len(sections) > 1 else ''
    lastlog_part = sections[2] if len(sections) > 2 else ''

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
            'sudo': False,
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
            by_name[name]['last_login'] = '—'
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
           "lastlog 2>/dev/null")
    out = ssh_exec_safe(cluster_id, cmd, node, timeout=10)
    if out is not None:
        users = _parse_users(out)
        if users:
            return jsonify(users)
    return jsonify(DEMO_USERS)
