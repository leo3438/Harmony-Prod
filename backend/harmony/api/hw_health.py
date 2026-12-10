# -*- coding: utf-8 -*-
import json as _json
import re
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.api.errors import message, report_errors
from harmony.proxmox.ssh_exec import ssh_read
import logging

logger = logging.getLogger('harmony.api.hw_health')
bp = Blueprint('hw_health', __name__, url_prefix='/api/hw-health')
report_errors(bp)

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
    raw_nodes = mgr.require(cluster_id).nodes()

    results = []
    for n in raw_nodes:
        node_name = n.get('node', '')
        try:
            if n.get('status') != 'online':
                raise RuntimeError('Nœud hors ligne')
            out = ssh_read(cluster_id, _HW_CMD, node_name, timeout=14)
        except Exception as exc:
            results.append({'node': node_name, 'cpu_temp': 0, 'motherboard_temp': 0,
                            'nvme_temp': 0, 'fan_speed': 0, 'disks': [], 'error': message(exc)})
            continue
        sensors_part = out.split('===DISKS===', 1)[0]
        rest = out.split('===DISKS===', 1)[1] if '===DISKS===' in out else ''
        disks_part, smart_part = (rest.split('===SMART===', 1) + [''])[:2]
        cpu, mb, nvme, fan = _parse_sensors(sensors_part)
        disks = _parse_disks(disks_part, smart_part)
        results.append({'node': node_name, 'cpu_temp': cpu, 'motherboard_temp': mb,
                        'nvme_temp': nvme, 'fan_speed': fan, 'disks': disks})

    return jsonify(results)
