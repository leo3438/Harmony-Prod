# -*- coding: utf-8 -*-
"""
Harmony — Exporteur de métriques au format Prometheus text 0.0.4.

Scrape tous les clusters connectés et expose :
  - harmony_vm_*           métriques par VM/LXC
  - harmony_node_*         métriques par noeud
  - harmony_cluster_*      métriques par cluster
  - harmony_scrape_*       métriques d'auto-surveillance
"""

import time
import logging
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.metrics_exporter')

# ── Helpers format Prometheus ─────────────────────────────────────────────────

def _labels(**kw) -> str:
    parts = []
    for k, v in kw.items():
        safe = str(v).replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')
        parts.append(f'{k}="{safe}"')
    return '{' + ','.join(parts) + '}'


def _metric(name: str, labels: dict, value, ts: int = None) -> str:
    lstr = _labels(**labels) if labels else ''
    v    = f'{value:.6g}' if isinstance(value, float) else str(value)
    line = f'{name}{lstr} {v}'
    if ts is not None:
        line += f' {ts}'
    return line


def _header(name: str, help_text: str, mtype: str = 'gauge') -> str:
    return f'# HELP {name} {help_text}\n# TYPE {name} {mtype}'


# ── Génération des métriques ──────────────────────────────────────────────────

def generate() -> str:
    t0 = time.time()
    lines: list[str] = []

    # ── Métadonnées globales ──────────────────────────────────────────────────

    lines += [
        _header('harmony_info', 'Harmony information', 'gauge'),
        _metric('harmony_info', {'version': '0.1.0'}, 1),
        '',
    ]

    clusters = list(mgr.all_clients().items())   # [(cluster_id, client), ...]

    lines += [
        _header('harmony_clusters_connected', 'Number of connected clusters'),
        _metric('harmony_clusters_connected', {}, len(clusters)),
        '',
    ]

    # ── Par cluster ───────────────────────────────────────────────────────────

    vm_lines:   list[str] = []
    node_lines: list[str] = []
    scrape_lines: list[str] = []

    # Entêtes VM
    vm_meta = [
        ('harmony_vm_cpu_ratio',            'gauge',   'VM/LXC CPU usage ratio (0-1)'),
        ('harmony_vm_memory_used_bytes',     'gauge',   'VM/LXC memory used in bytes'),
        ('harmony_vm_memory_total_bytes',    'gauge',   'VM/LXC memory total in bytes'),
        ('harmony_vm_disk_used_bytes',       'gauge',   'VM/LXC disk used in bytes'),
        ('harmony_vm_disk_total_bytes',      'gauge',   'VM/LXC disk total in bytes'),
        ('harmony_vm_uptime_seconds',        'counter', 'VM/LXC uptime in seconds'),
        ('harmony_vm_running',               'gauge',   '1 if VM/LXC is running, 0 otherwise'),
    ]
    node_meta = [
        ('harmony_node_cpu_ratio',           'gauge',   'Node CPU usage ratio (0-1)'),
        ('harmony_node_memory_used_bytes',   'gauge',   'Node memory used in bytes'),
        ('harmony_node_memory_total_bytes',  'gauge',   'Node memory total in bytes'),
        ('harmony_node_uptime_seconds',      'counter', 'Node uptime in seconds'),
        ('harmony_node_online',              'gauge',   '1 if node is online, 0 otherwise'),
    ]

    for mname, mtype, mhelp in vm_meta:
        vm_lines += [_header(mname, mhelp, mtype)]
    for mname, mtype, mhelp in node_meta:
        node_lines += [_header(mname, mhelp, mtype)]

    scrape_lines += [
        _header('harmony_scrape_success',         'gauge',   '1 if last scrape of cluster succeeded'),
        _header('harmony_scrape_duration_seconds', 'gauge',  'Duration of last cluster scrape in seconds'),
        _header('harmony_cluster_vms_total',       'gauge',  'Total VMs and LXC per cluster'),
        _header('harmony_cluster_nodes_total',     'gauge',  'Total nodes per cluster'),
    ]

    for cluster_id, client in clusters:
        tc = time.time()
        success = 1
        vm_count = 0
        node_count = 0

        try:
            resources = client.cluster_resources() or []
        except Exception as e:
            logger.warning(f'[exporter] cluster {cluster_id}: {e}')
            success = 0
            resources = []

        for r in resources:
            rtype = r.get('type', '')
            lbl = {
                'cluster': cluster_id,
                'node':    r.get('node', ''),
                'vmid':    str(r.get('vmid', '')),
                'name':    r.get('name', '') or str(r.get('vmid', '')),
                'type':    rtype,
            }

            if rtype in ('qemu', 'lxc'):
                vm_count += 1
                cpu    = r.get('cpu', 0)
                mem    = r.get('mem', 0)
                maxmem = r.get('maxmem', 0)
                disk   = r.get('disk', 0)
                maxdisk= r.get('maxdisk', 0)
                uptime = r.get('uptime', 0)
                status = r.get('status', 'stopped')

                vm_lines += [
                    _metric('harmony_vm_cpu_ratio',         lbl, cpu),
                    _metric('harmony_vm_memory_used_bytes', lbl, mem),
                    _metric('harmony_vm_memory_total_bytes',lbl, maxmem),
                    _metric('harmony_vm_disk_used_bytes',   lbl, disk),
                    _metric('harmony_vm_disk_total_bytes',  lbl, maxdisk),
                    _metric('harmony_vm_uptime_seconds',    lbl, uptime),
                    _metric('harmony_vm_running',           {**lbl, 'status': status},
                            1 if status == 'running' else 0),
                ]

            elif rtype == 'node':
                node_count += 1
                cpu    = r.get('cpu', 0)
                mem    = r.get('mem', 0)
                maxmem = r.get('maxmem', 0)
                uptime = r.get('uptime', 0)
                status = r.get('status', 'unknown')
                nlbl   = {'cluster': cluster_id, 'node': r.get('node', '')}

                node_lines += [
                    _metric('harmony_node_cpu_ratio',          nlbl, cpu),
                    _metric('harmony_node_memory_used_bytes',  nlbl, mem),
                    _metric('harmony_node_memory_total_bytes', nlbl, maxmem),
                    _metric('harmony_node_uptime_seconds',     nlbl, uptime),
                    _metric('harmony_node_online',
                            {**nlbl, 'status': status},
                            1 if status == 'online' else 0),
                ]

        dur = time.time() - tc
        clbl = {'cluster': cluster_id}
        scrape_lines += [
            _metric('harmony_scrape_success',          clbl, success),
            _metric('harmony_scrape_duration_seconds', clbl, round(dur, 4)),
            _metric('harmony_cluster_vms_total',       clbl, vm_count),
            _metric('harmony_cluster_nodes_total',     clbl, node_count),
        ]

    lines += vm_lines + ['']
    lines += node_lines + ['']
    lines += scrape_lines + ['']

    # Durée totale de génération
    total_dur = time.time() - t0
    lines += [
        _header('harmony_generation_duration_seconds', 'gauge',
                'Total metrics generation duration in seconds'),
        _metric('harmony_generation_duration_seconds', {}, round(total_dur, 4)),
        '',
    ]

    return '\n'.join(lines)
