"""Chronologie des événements : les actions du journal d'audit, racontées en français.

Seules les actions sur l'infrastructure y figurent (machines, snapshots, sauvegardes,
migrations, maintenances). Le détail de chaque requête reste dans le journal d'audit.
"""

import json
import logging
import re
from datetime import datetime
from typing import Optional

from flask import Blueprint, jsonify, request

from harmony import db
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.backups.timeline')
bp = Blueprint('timeline', __name__, url_prefix='/api/timeline')
report_errors(bp)

VM_ACTIONS = {
    'start': 'Démarrage', 'stop': 'Arrêt forcé', 'shutdown': 'Arrêt', 'reboot': 'Redémarrage',
    'reset': 'Réinitialisation', 'suspend': 'Mise en pause', 'resume': 'Reprise',
}

CLUSTER = r'/api/clusters/(?P<cid>[^/]+)'
VM = CLUSTER + r'/vms/(?:[a-z]+/)?(?P<vmid>[^/]+)'

# (méthode, chemin, type d'événement, titre). Le titre reprend les parties du chemin
# ({vmid}, {node}, {snap}, {disk}) et {action}, l'action demandée dans la requête.
RULES = [
    ('POST', VM + r'/action', 'vm_action', '{action} de la machine {vmid}'),
    ('POST', CLUSTER + r'/vms/bulk-action', 'vm_action', '{action} de plusieurs machines'),
    ('POST', CLUSTER + r'/provision', 'vm_action', "Création d'une machine"),
    ('POST', CLUSTER + r'/vms/import-yaml', 'vm_action', 'Création de machines depuis un fichier YAML'),
    ('POST', VM + r'/clone', 'vm_action', 'Clonage de la machine {vmid}'),
    ('PUT', VM + r'/config', 'vm_action', 'Modification de la configuration de la machine {vmid}'),
    ('PUT', VM + r'/disks/(?P<disk>[^/]+)/resize', 'vm_action', 'Agrandissement du disque {disk} de la machine {vmid}'),
    ('POST', VM + r'/migrate', 'migration', 'Migration de la machine {vmid}'),
    ('POST', r'/api/cross-migrations', 'migration', 'Migration entre hyperviseurs'),
    ('POST', VM + r'/snapshots?', 'snapshot', 'Snapshot de la machine {vmid}'),
    ('POST', VM + r'/snapshots/(?P<snap>[^/]+)/rollback', 'snapshot', 'Retour au snapshot {snap} de la machine {vmid}'),
    ('DELETE', VM + r'/snapshots/(?P<snap>[^/]+)', 'snapshot', 'Suppression du snapshot {snap} de la machine {vmid}'),
    ('POST', VM + r'/backups', 'backup', 'Sauvegarde de la machine {vmid}'),
    ('DELETE', CLUSTER + r'/nodes/(?P<node>[^/]+)/backups/.+', 'backup', "Suppression d'une sauvegarde sur {node}"),
    ('POST', CLUSTER + r'/nodes/(?P<node>[^/]+)/maintenance/start', 'maintenance', 'Début de maintenance de {node}'),
    ('POST', CLUSTER + r'/nodes/(?P<node>[^/]+)/maintenance/[^/]+/end', 'maintenance', 'Fin de maintenance de {node}'),
]
RULES = [(m, re.compile(p + '$'), t, title) for m, p, t, title in RULES]


def _body(summary: str) -> dict:
    """Champs lisibles du résumé de la requête (déjà filtré par le journal d'audit)."""
    try:
        data = json.loads(summary or '{}')
    except ValueError:  # résumé tronqué
        return {}
    if not isinstance(data, dict):
        return {}
    return {k: str(v) for k, v in data.items() if isinstance(v, (str, int)) and v != '***'}


def _iso(ts) -> str:
    """Date du journal (UTC, sans fuseau dans SQLite) au format ISO avec fuseau."""
    text = str(ts or '')
    if re.fullmatch(r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d', text):
        return text.replace(' ', 'T') + 'Z'
    return text


def describe(entry: dict, cluster_names: dict) -> Optional[dict]:
    """L'événement raconté par une ligne du journal, ou None si ce n'est pas une action à montrer."""
    method, path = entry.get('method', ''), entry.get('path', '')
    for rule_method, pattern, etype, title in RULES:
        found = pattern.match(path) if method == rule_method else None
        if not found:
            continue
        parts = found.groupdict()
        body = _body(entry.get('body_summary', ''))
        status = entry.get('status') or 0
        cid = parts.get('cid')
        details = [f"par {entry['username']}"] if entry.get('username') else []
        if status >= 400:
            details.append(f'échec (code {status})')
        return {
            'id': f"audit-{entry.get('id')}",
            'type': etype,
            'title': title.format(**parts, action=VM_ACTIONS.get(body.get('action', ''), 'Action')),
            'description': ', '.join(details),
            'cluster_id': cid,
            'cluster_name': cluster_names.get(cid, cid),
            'node': parts.get('node') or body.get('node') or None,
            'vmid': parts.get('vmid'),
            'severity': 'error' if status >= 400 else 'success',
            'ts': _iso(entry.get('ts')),
        }
    return None


def _after(ts: str, since: datetime) -> bool:
    try:
        moment = datetime.fromisoformat(ts.replace('Z', '+00:00'))
    except ValueError:
        return True
    if (moment.tzinfo is None) != (since.tzinfo is None):
        moment, since = moment.replace(tzinfo=None), since.replace(tzinfo=None)
    return moment >= since


@bp.route('/', methods=['GET'])
def get_timeline():
    """Événements récents. Paramètres : limit, cluster_id, since (date ISO)."""
    try:
        limit = int(request.args.get('limit', 100))
    except (ValueError, TypeError):
        limit = 100
    cluster_id = request.args.get('cluster_id', '').strip() or None
    since = None
    if request.args.get('since', '').strip():
        try:
            since = datetime.fromisoformat(request.args['since'].strip().replace('Z', '+00:00'))
        except ValueError:
            pass

    names = {c['id']: c.get('name') or c['id'] for c in db.load_all_clusters() or []}
    events = []
    for entry in db.load_audit_log(limit=500) or []:
        event = describe(entry, names)
        if not event or not event['ts']:
            continue
        if cluster_id and event['cluster_id'] not in (None, cluster_id):
            continue
        if since and not _after(event['ts'], since):
            continue
        events.append(event)

    events.sort(key=lambda e: e['ts'], reverse=True)
    return jsonify(events[:limit])
