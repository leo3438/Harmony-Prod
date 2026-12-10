# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging

logger = logging.getLogger('harmony.api.package_inventory')
bp = Blueprint('package_inventory', __name__, url_prefix='/api/packages')

DEMO_PKGS = [
    {'name':'nginx',          'version':'1.24.0-1',    'arch':'amd64','section':'web',      'installed_at':'2026-01-15','upgrade':None},
    {'name':'postgresql-15',  'version':'15.6-1',      'arch':'amd64','section':'database', 'installed_at':'2026-01-15','upgrade':'15.7-1'},
    {'name':'python3',        'version':'3.11.6-1',    'arch':'amd64','section':'python',   'installed_at':'2026-01-10','upgrade':None},
    {'name':'docker-ce',      'version':'26.1.3',      'arch':'amd64','section':'docker',   'installed_at':'2026-02-01','upgrade':'26.1.4'},
    {'name':'nodejs',         'version':'20.11.0',     'arch':'amd64','section':'web',      'installed_at':'2026-01-20','upgrade':None},
    {'name':'redis',          'version':'7.2.4-1',     'arch':'amd64','section':'database', 'installed_at':'2026-01-15','upgrade':None},
    {'name':'certbot',        'version':'2.9.0-1',     'arch':'all',  'section':'security', 'installed_at':'2026-01-15','upgrade':None},
    {'name':'fail2ban',       'version':'1.0.2-3',     'arch':'all',  'section':'security', 'installed_at':'2026-01-10','upgrade':None},
    {'name':'ufw',            'version':'0.36.2-1',    'arch':'all',  'section':'security', 'installed_at':'2026-01-10','upgrade':None},
    {'name':'htop',           'version':'3.3.0-4',     'arch':'amd64','section':'utils',    'installed_at':'2026-01-10','upgrade':None},
    {'name':'vim',            'version':'9.0.2127-1',  'arch':'amd64','section':'editors',  'installed_at':'2026-01-10','upgrade':None},
    {'name':'git',            'version':'1:2.43.0-1',  'arch':'amd64','section':'vcs',      'installed_at':'2026-01-10','upgrade':'1:2.44.0-1'},
    {'name':'curl',           'version':'8.6.0-1',     'arch':'amd64','section':'web',      'installed_at':'2026-01-10','upgrade':None},
    {'name':'rsync',          'version':'3.2.7-1',     'arch':'amd64','section':'utils',    'installed_at':'2026-01-10','upgrade':None},
    {'name':'openssh-server', 'version':'1:9.6p1-3',   'arch':'amd64','section':'net',      'installed_at':'2026-01-10','upgrade':None},
    {'name':'logrotate',      'version':'3.21.0-1',    'arch':'amd64','section':'utils',    'installed_at':'2026-01-10','upgrade':None},
    {'name':'prometheus-node-exporter','version':'1.7.0-1','arch':'amd64','section':'monitoring','installed_at':'2026-02-10','upgrade':None},
    {'name':'linux-image-6.1','version':'6.1.0-28-1',  'arch':'amd64','section':'kernel',   'installed_at':'2026-03-01','upgrade':'6.1.0-29-1'},
]


def _parse_packages(out: str) -> list:
    """Parse `dpkg-query` + `apt list --upgradable` (séparés par ---SPLIT---)."""
    installed_part, _, upgrade_part = (out or '').partition('---SPLIT---')

    packages = []
    by_name = {}
    for line in installed_part.splitlines():
        parts = line.split('\t')
        if len(parts) < 2 or not parts[0].strip():
            continue
        pkg = {
            'name': parts[0],
            'version': parts[1],
            'arch': parts[2] if len(parts) > 2 else '',
            'section': parts[3] if len(parts) > 3 else '',
            'installed_at': '',
            'upgrade': None,
        }
        packages.append(pkg)
        by_name[parts[0]] = pkg

    # apt list --upgradable : "nom/repo nouvelle_version arch [upgradable from: ancienne]"
    for line in upgrade_part.splitlines():
        line = line.strip()
        if not line or line.lower().startswith('listing'):
            continue
        fields = line.split()
        if len(fields) < 2 or '/' not in fields[0]:
            continue
        name = fields[0].split('/', 1)[0]
        new_version = fields[1]
        pkg = by_name.get(name)
        if pkg is not None:
            pkg['upgrade'] = new_version
    return packages


@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_packages(cluster_id: str, node: str):
    search = request.args.get('q', '').lower()

    # SSH réel : paquets installés + paquets upgradables en une session
    cmd = ("dpkg-query -W -f='${Package}\\t${Version}\\t${Architecture}\\t${Section}\\n'"
           "; echo '---SPLIT---'; "
           "apt list --upgradable 2>/dev/null")
    out = ssh_exec_safe(cluster_id, cmd, node, timeout=15)
    if out is not None:
        parsed = _parse_packages(out)
        if parsed:
            if search:
                parsed = [p for p in parsed if search in p['name'].lower()]
            return jsonify(parsed)

    # Fallback démo
    pkgs = DEMO_PKGS
    if search:
        pkgs = [p for p in pkgs if search in p['name'].lower()]
    return jsonify(pkgs)
