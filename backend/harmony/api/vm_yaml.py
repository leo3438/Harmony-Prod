# -*- coding: utf-8 -*-
"""
Harmony — Import/Export YAML de VMs.

GET  /api/clusters/<cid>/vms/export-yaml          la flotte, telle que Proxmox la décrit
POST /api/clusters/<cid>/vms/import-yaml/check    simulation : vérifie tout, ne crée rien
POST /api/clusters/<cid>/vms/import-yaml          vérifie tout, puis crée ; rien si une VM pose problème

Format d'une VM (mémoire en Mo, disque en Go) :
  name, type (qemu|lxc), node, vmid (facultatif), cores, memory, disk,
  storage, bridge, vlan (facultatif), image (ISO ou modèle), tags (facultatif), start (facultatif)
  conteneur : password, ip (dhcp ou 10.0.0.5/24), gateway
"""

import logging
import re

import yaml
from flask import Blueprint, jsonify, request, Response

from harmony.api import provision
from harmony.api.errors import message, report_errors
from harmony.proxmox import manager as mgr
from harmony.vm_layout import layout

logger = logging.getLogger('harmony.api.vm_yaml')
bp = Blueprint('vm_yaml', __name__, url_prefix='/api/clusters')
report_errors(bp)

MAX_VMS = 50
TAG = re.compile(r'[A-Za-z0-9_][A-Za-z0-9_+.-]*')
FIELDS = ('name', 'type', 'node', 'vmid', 'cores', 'memory', 'disk', 'storage', 'bridge', 'vlan',
          'image', 'tags', 'start', 'password', 'ip', 'gateway')
# Contenu qu'un stockage doit accepter pour recevoir le disque
DISK_CONTENT = {'qemu': 'images', 'lxc': 'rootdir'}


# ── Export ──────────────────────────────────────────────────────────────────

def _describe(client, vm: dict) -> dict:
    lay = layout(client, vm)
    disk = lay['disks'][0] if lay['disks'] else {}
    net = lay['nets'][0] if lay['nets'] else {}
    entry = {
        'name': vm.get('name') or f"vm{vm['vmid']}", 'type': vm['type'], 'node': vm['node'],
        'vmid': vm['vmid'], 'cores': lay['cores'], 'memory': lay['memory'],
        'disk': disk.get('size'), 'storage': disk.get('storage'), 'bridge': net.get('bridge'),
        'vlan': net.get('tag'), 'image': lay['iso'], 'tags': lay['tags'] or None,
    }
    if vm['type'] == 'lxc' and net.get('ip') and net['ip'] != 'dhcp':
        entry['ip'] = net['ip']
    return {k: v for k, v in entry.items() if v not in (None, '')}


@bp.route('/<cluster_id>/vms/export-yaml', methods=['GET'])
def export_yaml(cluster_id):
    """Exporte les VM et conteneurs, dans le format que l'import comprend."""
    client = mgr.require(cluster_id)
    entries, skipped = [], []
    for vm in sorted(client.cluster_resources('vm'), key=lambda v: v['vmid']):
        if vm.get('template'):
            continue
        try:
            entries.append(_describe(client, vm))
        except Exception as e:
            skipped.append(f"{vm['vmid']} ({vm.get('name', '')}) : {message(e)}")
    head = ['# Flotte exportée par Harmony. Mémoire en Mo, disque en Go.',
            '# Pour recréer : retirer vmid (ou en choisir un libre) ; un conteneur demande aussi',
            '# image (modèle) et password, qui ne sont jamais exportés.']
    if skipped:
        head += ['# Non exportées, configuration illisible :'] + [f'#   {s}' for s in skipped]
    content = '\n'.join(head) + '\n' + yaml.safe_dump({'vms': entries}, sort_keys=False, allow_unicode=True)
    return Response(content, mimetype='text/plain',
                    headers={'Content-Disposition': 'attachment; filename="fleet.yaml"'})


# ── Import ──────────────────────────────────────────────────────────────────

class Unreadable(ValueError):
    pass


def _read(body) -> list:
    text = body.get('yaml_content') if isinstance(body, dict) else None
    if not isinstance(text, str) or not text.strip():
        raise Unreadable('yaml_content est requis')
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as e:
        raise Unreadable(f'YAML illisible : {e}') from None
    vms = data.get('vms') if isinstance(data, dict) else None
    if not isinstance(vms, list) or not vms:
        raise Unreadable('Aucune VM : le fichier doit contenir une liste « vms: »')
    if len(vms) > MAX_VMS:
        raise Unreadable(f'{MAX_VMS} VM au plus par import')
    return vms


def _plan(client, vms: list) -> list:
    """Chaque VM avec ses paramètres de création et ce qui l'empêcherait."""
    existing = client.cluster_resources('vm')
    used = {int(v['vmid']) for v in existing}
    names = {v.get('name') for v in existing}
    online = {n['node'] for n in client.nodes() if n.get('status') == 'online'}
    resources, next_free = {}, None
    plan = []
    for i, raw in enumerate(vms, 1):
        entry = raw if isinstance(raw, dict) else {}
        label = str(entry.get('name') or f'VM n°{i}')
        problems, warnings = [], []
        unknown = sorted(set(entry) - set(FIELDS))
        if unknown:
            warnings.append(f'Champs ignorés : {", ".join(map(str, unknown))}')
        body = {k: entry.get(k) for k in FIELDS if k != 'tags'}
        body['type'] = body.get('type') or 'qemu'
        # Un VMID libre si le fichier n'en donne pas
        if body.get('vmid') is None:
            if next_free is None:
                next_free = client.qemu_next_id()
            while next_free in used:
                next_free += 1
            body['vmid'] = next_free
        tags = entry.get('tags') or ''
        tags = [t for t in re.split(r'[;,\s]+', tags) if t] if isinstance(tags, str) else None
        if tags is None or not all(TAG.fullmatch(t) for t in tags):
            problems.append('Tags invalides (lettres, chiffres, _ + . -)')
            tags = []
        tags = ';'.join(tags)
        try:
            kind, params = provision._parse(body)
        except provision.Invalid as e:
            plan.append({'name': label, 'type': body['type'], 'node': body.get('node'), 'vmid': body.get('vmid'),
                         'problems': problems + [str(e)], 'warnings': warnings, 'params': None})
            continue
        vmid, node = params['vmid'], params['node']
        if vmid in used:
            problems.append(f'VMID {vmid} déjà pris')
        used.add(vmid)
        name = params.get('name') or params.get('hostname')
        if name in names:
            warnings.append(f'Une machine porte déjà le nom {name}')
        names.add(name)
        if node not in online:
            problems.append(f'Nœud {node} inconnu ou éteint')
        else:
            if node not in resources:
                try:
                    resources[node] = client.provision_resources(node)
                except Exception as e:
                    resources[node] = {'unreadable': message(e)}
            res = resources[node]
            if 'unreadable' in res:
                problems.append(f'Ressources de {node} illisibles : {res["unreadable"]}')
            else:
                storage = next((s for s in res['storages'] if s['storage'] == params['storage']), None)
                if not storage:
                    problems.append(f'Stockage {params["storage"]} absent de {node}')
                elif DISK_CONTENT[kind] not in (storage.get('content') or '').split(','):
                    problems.append(f'Le stockage {params["storage"]} n\'accepte pas de disque de {"VM" if kind == "qemu" else "conteneur"}')
                if params['bridge'] not in {b['iface'] for b in res['bridges']}:
                    problems.append(f'Pont réseau {params["bridge"]} absent de {node}')
                image = params.get('iso') or params.get('ostemplate')
                images = res['isos'] if kind == 'qemu' else res['templates']
                if image not in {x['volid'] for x in images}:
                    problems.append(f'Image {image} introuvable sur {node}')
                warnings += [f'{node} : {e}' for e in res.get('errors', [])]
        if tags:
            params['tags'] = tags
        plan.append({'name': name, 'type': kind, 'node': node, 'vmid': vmid,
                     'problems': problems, 'warnings': warnings, 'params': params})
    return plan


def _public(plan: list) -> list:
    """Sans les paramètres de création (le mot de passe d'un conteneur y est)."""
    return [{k: v for k, v in p.items() if k != 'params'} for p in plan]


@bp.route('/<cluster_id>/vms/import-yaml/check', methods=['POST'])
def check_yaml(cluster_id):
    """Simulation : ce que l'import ferait, sans rien créer."""
    try:
        vms = _read(request.get_json(silent=True))
    except Unreadable as e:
        return jsonify({'error': str(e)}), 400
    plan = _plan(mgr.require(cluster_id), vms)
    return jsonify({'plan': _public(plan), 'ready': not any(p['problems'] for p in plan)})


@bp.route('/<cluster_id>/vms/import-yaml', methods=['POST'])
def import_yaml(cluster_id):
    """Crée les VM du YAML, si aucune ne pose problème."""
    try:
        vms = _read(request.get_json(silent=True))
    except Unreadable as e:
        return jsonify({'error': str(e)}), 400
    client = mgr.require(cluster_id)
    if client.get_type() != 'proxmox':
        return jsonify({'error': 'Création possible uniquement sur Proxmox'}), 400
    plan = _plan(client, vms)
    if any(p['problems'] for p in plan):
        return jsonify({'error': 'Rien n\'a été créé : corriger les VM signalées', 'plan': _public(plan)}), 400
    results = []
    for p in plan:
        create = client.create_vm if p['type'] == 'qemu' else client.create_lxc
        try:
            upid = create(**p['params'])
            results.append({'name': p['name'], 'vmid': p['vmid'], 'node': p['node'], 'upid': upid})
            logger.info(f"[yaml] création lancée : {p['type']} {p['vmid']}@{p['node']}")
        except Exception as e:
            results.append({'name': p['name'], 'vmid': p['vmid'], 'node': p['node'], 'error': message(e)})
    return jsonify({'results': results})
