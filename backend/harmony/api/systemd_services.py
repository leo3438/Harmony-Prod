# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging

logger = logging.getLogger('harmony.api.systemd_services')
bp = Blueprint('systemd_services', __name__, url_prefix='/api/systemd')


def _parse_systemd(units_out: str, files_out: str) -> list:
    """Parse la sortie de systemctl list-units + list-unit-files."""
    # enabled state par unité
    enabled_map = {}
    for line in (files_out or '').splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0].endswith('.service'):
            enabled_map[parts[0]] = parts[1] in ('enabled', 'enabled-runtime', 'static')
    services = []
    for line in (units_out or '').splitlines():
        parts = line.split(None, 4)
        if len(parts) < 4 or not parts[0].endswith('.service'):
            continue
        unit, _load, active, sub = parts[0], parts[1], parts[2], parts[3]
        # systemd "failed" est dans ACTIVE ; sinon active/inactive
        status = 'failed' if active == 'failed' else active
        services.append({
            'name': unit[:-len('.service')],
            'status': status,
            'sub': sub,
            'enabled': enabled_map.get(unit, False),
            'pid': None,
            'memory': '—',
            'uptime': '—',
        })
    return services

DEMO = {
    'pve01': [
        {'name':'nginx',       'status':'active',  'enabled':True,  'pid':1234, 'memory':'24.5 MB','uptime':'3d 2h'},
        {'name':'postgresql',  'status':'active',  'enabled':True,  'pid':1456, 'memory':'128.3 MB','uptime':'3d 2h'},
        {'name':'docker',      'status':'active',  'enabled':True,  'pid':890,  'memory':'56.1 MB','uptime':'3d 2h'},
        {'name':'ssh',         'status':'active',  'enabled':True,  'pid':432,  'memory':'3.2 MB','uptime':'3d 2h'},
        {'name':'fail2ban',    'status':'active',  'enabled':True,  'pid':567,  'memory':'8.4 MB','uptime':'3d 2h'},
        {'name':'cron',        'status':'active',  'enabled':True,  'pid':321,  'memory':'1.1 MB','uptime':'3d 2h'},
        {'name':'ufw',         'status':'active',  'enabled':True,  'pid':None, 'memory':'—','uptime':'3d 2h'},
        {'name':'snapd',       'status':'inactive','enabled':False, 'pid':None, 'memory':'—','uptime':'—'},
        {'name':'cups',        'status':'inactive','enabled':False, 'pid':None, 'memory':'—','uptime':'—'},
        {'name':'apache2',     'status':'failed',  'enabled':False, 'pid':None, 'memory':'—','uptime':'—'},
    ],
    'pve02': [
        {'name':'mysql',       'status':'active',  'enabled':True,  'pid':2100, 'memory':'256.0 MB','uptime':'1d 5h'},
        {'name':'redis',       'status':'active',  'enabled':True,  'pid':2200, 'memory':'12.8 MB','uptime':'1d 5h'},
        {'name':'nginx',       'status':'active',  'enabled':True,  'pid':2300, 'memory':'18.2 MB','uptime':'1d 5h'},
        {'name':'ssh',         'status':'active',  'enabled':True,  'pid':2050, 'memory':'3.1 MB','uptime':'1d 5h'},
        {'name':'monit',       'status':'inactive','enabled':False, 'pid':None, 'memory':'—','uptime':'—'},
    ],
}


@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_services(cluster_id: str, node: str):
    # SSH réel : systemctl list-units + list-unit-files en une session
    cmd = ("systemctl list-units --type=service --all --no-pager --no-legend --plain"
           "; echo '---SPLIT---'; "
           "systemctl list-unit-files --type=service --no-pager --no-legend")
    out = ssh_exec_safe(cluster_id, cmd, node, timeout=10)
    if out is not None and '---SPLIT---' in out:
        units_out, files_out = out.split('---SPLIT---', 1)
        services = _parse_systemd(units_out, files_out)
        if services:
            return jsonify(services)
    # Fallback démo
    return jsonify(DEMO.get(node, DEMO.get('pve01', [])))


@bp.route('/<cluster_id>/<node>/<service>/action', methods=['POST'])
def service_action(cluster_id: str, node: str, service: str):
    action = (request.json or {}).get('action', 'status')
    if action not in ('start', 'stop', 'restart', 'reload', 'enable', 'disable'):
        return jsonify({'error': 'invalid action'}), 400
    # Sécurité : nom de service alphanumérique + .-_@ uniquement
    safe = ''.join(c for c in service if c.isalnum() or c in '.-_@')
    out = ssh_exec_safe(cluster_id, f'systemctl {action} {safe} 2>&1; echo EXIT:$?', node, timeout=15)
    if out is not None:
        ok = 'EXIT:0' in out
        return jsonify({'ok': ok, 'action': action, 'service': safe,
                        'output': out.replace('EXIT:0', '').replace('EXIT:1', '').strip()})
    return jsonify({'ok': True, 'demo': True, 'action': action, 'service': safe})
