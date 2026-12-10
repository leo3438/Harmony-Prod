# -*- coding: utf-8 -*-
import json as _json
import re
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging

logger = logging.getLogger('harmony.api.hw_health')
bp = Blueprint('hw_health', __name__, url_prefix='/api/hw-health')

DEMO_HW = [
    {'node': 'pve01', 'cpu_temp': 48, 'motherboard_temp': 35, 'nvme_temp': 41, 'fan_speed': 1200, 'disks': [
        {'device': '/dev/sda', 'model': 'Samsung 870 EVO 1TB',   'size': '1.0 TB', 'temperature': 34, 'smart_status': 'PASSED', 'reallocated_sectors': 0},
        {'device': '/dev/nvme0', 'model': 'Samsung 980 Pro 512GB','size': '512 GB', 'temperature': 41, 'smart_status': 'PASSED', 'reallocated_sectors': 0},
    ]},
    {'node': 'pve02', 'cpu_temp': 62, 'motherboard_temp': 42, 'nvme_temp': 0, 'fan_speed': 1800, 'disks': [
        {'device': '/dev/sda', 'model': 'WD Red 4TB', 'size': '4.0 TB', 'temperature': 38, 'smart_status': 'PASSED', 'reallocated_sectors': 2},
    ]},
    {'node': 'pve03', 'cpu_temp': 45, 'motherboard_temp': 33, 'nvme_temp': 44, 'fan_speed': 1100, 'disks': [
        {'device': '/dev/nvme0', 'model': 'Kingston NV2 1TB', 'size': '1.0 TB', 'temperature': 44, 'smart_status': 'FAILED', 'reallocated_sectors': 15},
    ]},
]

# Commande combinée : capteurs (JSON) + liste disques + SMART par disque
_HW_CMD = (
    "sensors -j 2>/dev/null"
    "; echo '===DISKS==='; lsblk -dno NAME,SIZE,MODEL,TYPE 2>/dev/null"
    "; echo '===SMART==='; "
    "for d in $(lsblk -dno NAME,TYPE 2>/dev/null | awk '$2==\"disk\"{print $1}'); do "
    "echo \"@@@$d\"; smartctl -A -H /dev/$d 2>/dev/null; done"
)


def _parse_sensors(js: str):
    """Extrait (cpu_temp, mb_temp, nvme_temp, fan_speed) de `sensors -j`."""
    cpu = mb = nvme = fan = 0
    try:
        data = _json.loads(js)
    except Exception:
        return cpu, mb, nvme, fan
    for chip, sensors in (data.items() if isinstance(data, dict) else []):
        cl = chip.lower()
        if not isinstance(sensors, dict):
            continue
        for label, vals in sensors.items():
            if not isinstance(vals, dict):
                continue
            ll = label.lower()
            temp_in = next((v for k, v in vals.items()
                            if k.endswith('_input') and 'temp' in k and isinstance(v, (int, float))), None)
            fan_in = next((v for k, v in vals.items()
                           if k.endswith('_input') and 'fan' in k and isinstance(v, (int, float))), None)
            if fan_in and fan_in > fan:
                fan = int(fan_in)
            if temp_in is None:
                continue
            t = round(temp_in)
            if 'coretemp' in cl or 'k10temp' in cl or 'zenpower' in cl:
                if 'package' in ll or 'tctl' in ll or 'tdie' in ll or cpu == 0:
                    cpu = max(cpu, t)
            elif 'nvme' in cl:
                nvme = max(nvme, t)
            elif 'acpitz' in cl or 'systin' in ll or 'mb' in ll or 'board' in ll:
                mb = max(mb, t)
    return cpu, mb, nvme, fan


def _parse_disks(disks_section: str, smart_section: str):
    """Construit la liste des disques avec température + statut SMART."""
    # modèles / tailles depuis lsblk
    meta = {}
    for line in (disks_section or '').splitlines():
        parts = line.split(None, 3)
        if len(parts) >= 2 and (len(parts) < 4 or parts[-1] in ('disk', '')):
            name = parts[0]
            size = parts[1] if len(parts) > 1 else ''
            model = parts[2] if len(parts) > 2 and parts[2] != 'disk' else ''
            meta[name] = {'size': size, 'model': model}
    # blocs smartctl par device (@@@name)
    disks = []
    blocks = re.split(r'@@@(\S+)', smart_section or '')
    # blocks = ['', name1, body1, name2, body2, ...]
    for i in range(1, len(blocks) - 1, 2):
        name = blocks[i].strip()
        body = blocks[i + 1]
        temp = 0
        realloc = 0
        status = 'UNKNOWN'
        m = re.search(r'self-assessment test result:\s*(\w+)', body)
        if m:
            status = m.group(1).upper()
        # Température : ATA (194/190) ou NVMe ("Temperature:")
        m = re.search(r'(?:Temperature_Celsius|Airflow_Temperature_Cel)\D+(\d+)', body)
        if m:
            temp = int(m.group(1))
        else:
            m = re.search(r'Temperature:\s*(\d+)\s*Celsius', body)
            if m:
                temp = int(m.group(1))
        m = re.search(r'Reallocated_Sector_Ct\D+(\d+)\s*$', body, re.MULTILINE)
        if m:
            realloc = int(m.group(1))
        info = meta.get(name, {})
        disks.append({
            'device': f'/dev/{name}',
            'model': info.get('model', '') or '—',
            'size': info.get('size', '') or '—',
            'temperature': temp,
            'smart_status': status,
            'reallocated_sectors': realloc,
        })
    return disks


@bp.route('', methods=['GET'])
def get_hw_health():
    cluster_id = request.args.get('cluster_id', '')
    client = mgr.get(cluster_id) if cluster_id else None
    if not client:
        return jsonify(DEMO_HW)
    try:
        raw_nodes = client.get('/nodes') or []
    except Exception as exc:
        logger.warning(f'hw_health nodes fallback: {exc}')
        return jsonify(DEMO_HW)

    results = []
    any_real = False
    for n in raw_nodes:
        node_name = n.get('node', '')
        # Bug #4 : nœud offline → pas de SSH (timeout)
        if n.get('status') != 'online':
            results.append({'node': node_name, 'cpu_temp': 0, 'motherboard_temp': 0,
                            'nvme_temp': 0, 'fan_speed': 0, 'disks': [], 'offline': True})
            continue
        out = ssh_exec_safe(cluster_id, _HW_CMD, node_name, timeout=14)
        if out is None:
            results.append({'node': node_name, 'cpu_temp': 0, 'motherboard_temp': 0,
                            'nvme_temp': 0, 'fan_speed': 0, 'disks': [], 'ssh': False})
            continue
        any_real = True
        sensors_part = out.split('===DISKS===', 1)[0]
        rest = out.split('===DISKS===', 1)[1] if '===DISKS===' in out else ''
        disks_part, smart_part = (rest.split('===SMART===', 1) + [''])[:2]
        cpu, mb, nvme, fan = _parse_sensors(sensors_part)
        disks = _parse_disks(disks_part, smart_part)
        results.append({'node': node_name, 'cpu_temp': cpu, 'motherboard_temp': mb,
                        'nvme_temp': nvme, 'fan_speed': fan, 'disks': disks})

    # Si rien de réel (SSH KO partout) et aucun nœud → démo
    if not results:
        return jsonify(DEMO_HW)
    return jsonify(results)
