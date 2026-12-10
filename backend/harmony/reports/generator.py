# -*- coding: utf-8 -*-
"""Génération de rapports HTML/PDF pour les clients."""

import uuid
import smtplib
import logging
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from harmony import db, trust
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.reports')

COST_DEFAULTS = {'cpu_per_hour': 0.005, 'ram_gb_per_hour': 0.002, 'disk_gb_per_month': 0.05}


def _fmt_bytes(b: float) -> str:
    if b >= 1e9:
        return f'{b/1e9:.1f} GB'
    return f'{b/1e6:.0f} MB'


def _vm_cost(vm: dict, cfg: dict) -> float:
    cores = vm.get('maxcpu', 1)
    ram_gb = vm.get('maxmem', 0) / 1e9
    disk_gb = vm.get('maxdisk', 0) / 1e9
    return (
        cores * cfg.get('cpu_per_hour', 0.005) * 24 * 30
        + ram_gb * cfg.get('ram_gb_per_hour', 0.002) * 24 * 30
        + disk_gb * cfg.get('disk_gb_per_month', 0.05)
    )


def generate_html(client: dict, resources: list, cfg: dict, include_costs: bool) -> str:
    cost_cfg = db.load_cost_config() or COST_DEFAULTS
    now = datetime.now(timezone.utc).strftime('%d/%m/%Y %H:%M UTC')
    color = client.get('color', '#6366f1')

    rows = ''
    total_cost = 0.0
    for r in resources:
        client_obj = mgr.get(r['cluster_id'])
        vm = {'vmid': r['vmid'], 'name': r['vm_name'], 'node': r['node'],
              'status': 'inconnu', 'maxcpu': 1, 'maxmem': 0, 'maxdisk': 0, 'cpu': 0}
        if client_obj:
            try:
                res_list = client_obj.cluster_resources()
                match = next((x for x in res_list if x.get('vmid') == r['vmid']), None)
                if match:
                    vm.update(match)
            except Exception:
                pass

        cost = _vm_cost(vm, cost_cfg) if include_costs else 0
        total_cost += cost
        status_color = '#22c55e' if vm.get('status') == 'running' else '#6b7280'
        cost_cell = f'<td style="padding:8px 12px;text-align:right">{cost:.2f} €</td>' if include_costs else ''
        rows += f'''
        <tr style="border-bottom:1px solid #e5e7eb">
          <td style="padding:8px 12px">{vm.get("name") or f"VM {r['vmid']}"}</td>
          <td style="padding:8px 12px;text-align:center">#{r["vmid"]}</td>
          <td style="padding:8px 12px;text-align:center">
            <span style="color:{status_color};font-weight:600">{vm.get("status","—").capitalize()}</span>
          </td>
          <td style="padding:8px 12px;text-align:center">{vm.get("maxcpu",1)} vCPU</td>
          <td style="padding:8px 12px;text-align:center">{_fmt_bytes(vm.get("maxmem",0))}</td>
          <td style="padding:8px 12px;text-align:center">{_fmt_bytes(vm.get("maxdisk",0))}</td>
          {cost_cell}
        </tr>'''

    cost_header = '<th style="padding:8px 12px;background:#f9fafb;text-align:right">Coût/mois</th>' if include_costs else ''
    cost_total = f'''
    <tr style="background:#f9fafb;font-weight:700">
      <td colspan="6" style="padding:8px 12px;text-align:right">Total estimé</td>
      <td style="padding:8px 12px;text-align:right">{total_cost:.2f} €</td>
    </tr>''' if include_costs else ''

    return f'''<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><title>Rapport — {client["name"]}</title>
<style>body{{font-family:Arial,sans-serif;color:#1f2937;margin:0;padding:0}}
table{{border-collapse:collapse;width:100%}}th{{text-align:left}}</style>
</head>
<body>
  <div style="background:{color};padding:32px 40px;color:white">
    <h1 style="margin:0;font-size:24px">{client["name"]}</h1>
    {f'<p style="margin:4px 0 0;opacity:.8">{client.get("company","")}</p>' if client.get("company") else ""}
    <p style="margin:8px 0 0;font-size:14px;opacity:.7">Rapport généré le {now}</p>
  </div>

  <div style="padding:32px 40px">
    <h2 style="color:#374151;margin-bottom:4px">Résumé des ressources</h2>
    <p style="color:#6b7280;margin-top:0">{len(resources)} ressource(s) assignée(s)</p>

    <table style="margin-top:16px;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
      <thead>
        <tr style="background:#f9fafb">
          <th style="padding:10px 12px">Nom</th>
          <th style="padding:10px 12px;text-align:center">VMID</th>
          <th style="padding:10px 12px;text-align:center">Statut</th>
          <th style="padding:10px 12px;text-align:center">CPU</th>
          <th style="padding:10px 12px;text-align:center">RAM</th>
          <th style="padding:10px 12px;text-align:center">Disque</th>
          {cost_header}
        </tr>
      </thead>
      <tbody>
        {rows if rows else '<tr><td colspan="7" style="padding:16px;text-align:center;color:#9ca3af">Aucune ressource</td></tr>'}
        {cost_total}
      </tbody>
    </table>

    {f'<p style="margin-top:8px;color:#6b7280;font-size:12px">* Coûts estimatifs basés sur la consommation théorique.</p>' if include_costs else ""}
  </div>

  <div style="padding:16px 40px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:12px">
    Harmony — Rapport automatique
  </div>
</body>
</html>'''


def generate_and_store(config_id: str) -> str:
    """Génère un rapport, le stocke en DB et retourne l'ID."""
    cfg = db.get_report_config(config_id)
    if not cfg:
        raise ValueError(f'Config {config_id} introuvable')

    client = db.get_client(cfg['client_id'])
    if not client:
        raise ValueError(f'Client {cfg["client_id"]} introuvable')

    resources = db.get_client_resources(cfg['client_id'])
    html = generate_html(client, resources, cfg, bool(cfg.get('include_costs', 1)))

    now = datetime.now(timezone.utc).isoformat()
    report_id = str(uuid.uuid4())
    db.save_report_history({
        'id': report_id,
        'config_id': config_id,
        'client_id': client['id'],
        'client_name': client['name'],
        'generated_at': now,
        'format': 'html',
        'content': html,
        'sent_email': False,
    })
    db.update_report_last_run(config_id, now)

    # Envoi email si activé
    if cfg.get('send_email') and cfg.get('email'):
        try:
            send_report_email(cfg['email'], client['name'], html)
            db.save_report_history({**db.get_report_content(report_id), 'sent_email': True})
        except Exception as e:
            logger.warning(f'[reports] Email échoué pour {config_id}: {e}')

    return report_id


def send_report_email(to: str, client_name: str, html: str):
    smtp = db.get_smtp_config()
    if not smtp.get('host'):
        raise RuntimeError('SMTP non configuré')

    msg = MIMEMultipart('alternative')
    msg['Subject'] = f'Rapport mensuel — {client_name}'
    msg['From'] = smtp.get('from_addr') or smtp.get('username')
    msg['To'] = to
    msg.attach(MIMEText(html, 'html', 'utf-8'))

    host, port = smtp['host'], int(smtp.get('port', 587))
    if smtp.get('use_tls'):
        server = smtplib.SMTP(host, port, timeout=10)
        server.starttls(context=trust.verified_context())
    else:
        server = smtplib.SMTP_SSL(host, port, timeout=10, context=trust.verified_context())

    if smtp.get('username') and smtp.get('password'):
        server.login(smtp['username'], smtp['password'])
    server.sendmail(msg['From'], [to], msg.as_string())
    server.quit()
    logger.info(f'[reports] Email envoyé à {to}')
