# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony.proxmox.ssh_exec import ssh_exec, ssh_read
from harmony.api.errors import report_errors
import logging
import re

logger = logging.getLogger('harmony.api.systemd_services')
bp = Blueprint('systemd_services', __name__, url_prefix='/api/systemd')
report_errors(bp)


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
        })
    return services

@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_services(cluster_id: str, node: str):
    # SSH réel : systemctl list-units + list-unit-files en une session
    cmd = ("systemctl list-units --type=service --all --no-pager --no-legend --plain"
           "; echo '---SPLIT---'; "
           "systemctl list-unit-files --type=service --no-pager --no-legend")
    out = ssh_read(cluster_id, cmd, node, timeout=10)
    units_out, _, files_out = out.partition('---SPLIT---')
    services = _parse_systemd(units_out, files_out)
    if not services:
        raise RuntimeError(f'systemd ne répond pas sur {node}')
    return jsonify(services)


@bp.route('/<cluster_id>/<node>/<service>/action', methods=['POST'])
def service_action(cluster_id: str, node: str, service: str):
    action = (request.get_json(silent=True) or {}).get('action', '')
    if action not in ('start', 'stop', 'restart', 'reload', 'enable', 'disable'):
        return jsonify({'error': 'invalid action'}), 400
    # Le nom part dans une commande : ni caractère spécial, ni option (« --now »)
    if not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.@:-]*', service):
        return jsonify({'error': 'nom de service invalide'}), 400
    out, _ = ssh_exec(cluster_id, f'systemctl {action} {service} 2>&1; echo EXIT:$?', node, timeout=15)
    output, _, code = out.rpartition('EXIT:')
    if code.strip() != '0':
        return jsonify({'error': output.strip() or f'Échec de {action}'}), 502
    return jsonify({'ok': True, 'action': action, 'service': service})
