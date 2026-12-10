# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony.proxmox.ssh_exec import ssh_read
from harmony.api.errors import report_errors
import logging

logger = logging.getLogger('harmony.api.package_inventory')
bp = Blueprint('package_inventory', __name__, url_prefix='/api/packages')
report_errors(bp)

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
            'security': False,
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
            pkg['security'] = '-security' in fields[0]
    return packages


@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_packages(cluster_id: str, node: str):
    search = request.args.get('q', '').lower()

    # SSH réel : paquets installés + paquets upgradables en une session
    cmd = ("dpkg-query -W -f='${Package}\\t${Version}\\t${Architecture}\\t${Section}\\n'"
           "; echo '---SPLIT---'; "
           "apt list --upgradable 2>/dev/null")
    packages = _parse_packages(ssh_read(cluster_id, cmd, node, timeout=15))
    if not packages:
        raise RuntimeError(f'Liste des paquets illisible sur {node}')
    return jsonify([p for p in packages if search in p['name'].lower()])
