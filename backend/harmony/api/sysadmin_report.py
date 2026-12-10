# -*- coding: utf-8 -*-
"""
Génère un rapport PDF de l'état de santé sysadmin (SSL + Patches + SLA + HW).
"""
import io, datetime
from flask import Blueprint, request, make_response
from harmony import db
import logging

logger = logging.getLogger('harmony.api.sysadmin_report')
bp = Blueprint('sysadmin_report', __name__, url_prefix='/api/sysadmin-report')

try:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
    REPORTLAB_OK = True
    # ── Couleurs (uniquement si reportlab est dispo) ──────────────────────────
    C_OK      = colors.HexColor('#10b981')
    C_WARN    = colors.HexColor('#f59e0b')
    C_ERR     = colors.HexColor('#ef4444')
    C_PURPLE  = colors.HexColor('#6366f1')
    C_BG      = colors.HexColor('#16162a')
    C_TEXT    = colors.HexColor('#e5e7eb')
    C_GRAY    = colors.HexColor('#6b7280')
    C_WHITE   = colors.white
except ImportError:
    REPORTLAB_OK = False

def _days_until(date_str: str) -> int:
    try:
        return (datetime.datetime.fromisoformat(date_str).date() - datetime.date.today()).days
    except Exception:
        return 999

def _status_color(days: int):
    if days < 0:    return C_ERR
    if days < 14:   return C_ERR
    if days < 30:   return C_WARN
    if days < 60:   return C_WARN
    return C_OK


def _build_pdf(cluster_id: str) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4,
                            leftMargin=20*mm, rightMargin=20*mm,
                            topMargin=20*mm, bottomMargin=20*mm)

    styles = getSampleStyleSheet()
    h1 = ParagraphStyle('h1', parent=styles['Heading1'],
                        textColor=C_WHITE, fontSize=18, spaceAfter=4)
    h2 = ParagraphStyle('h2', parent=styles['Heading2'],
                        textColor=C_PURPLE, fontSize=12, spaceBefore=12, spaceAfter=4)
    body = ParagraphStyle('body', parent=styles['Normal'],
                          textColor=C_TEXT, fontSize=9)
    small = ParagraphStyle('small', parent=styles['Normal'],
                           textColor=C_GRAY, fontSize=8)

    story = []

    # ── En-tête ────────────────────────────────────────────────────────────────
    now = datetime.datetime.now().strftime('%d/%m/%Y %H:%M')
    story.append(Paragraph('🛡 Rapport Sysadmin — Harmony', h1))
    story.append(Paragraph(f'Cluster : <b>{cluster_id or "tous"}</b> &nbsp;·&nbsp; Généré le {now}', small))
    story.append(HRFlowable(width='100%', thickness=1, color=C_PURPLE, spaceAfter=8))

    # ── SSL ────────────────────────────────────────────────────────────────────
    story.append(Paragraph('Certificats SSL', h2))
    certs = db.list_ssl_certs() or []

    if not certs:
        story.append(Paragraph('Aucun certificat enregistré.', body))
    else:
        data = [['Nom', 'Domaine', 'Expiration', 'État', 'J restants']]
        for c in sorted(certs, key=lambda x: x.get('expires_at', '')):
            days = _days_until(c.get('expires_at', '9999-01-01'))
            col = _status_color(days)
            label = 'Expiré' if days < 0 else ('Critique' if days < 14 else ('Attention' if days < 30 else 'Valide'))
            data.append([
                c.get('name', ''), c.get('domain', ''),
                c.get('expires_at', '')[:10],
                Paragraph(f'<font color="#{col.hexval()[1:]}"><b>{label}</b></font>', body),
                str(max(0, days)) if days >= 0 else 'Expiré',
            ])
        tbl = Table(data, colWidths=[40*mm, 50*mm, 30*mm, 25*mm, 20*mm])
        tbl.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), C_BG),
            ('TEXTCOLOR',  (0, 0), (-1, 0), C_PURPLE),
            ('FONTSIZE',   (0, 0), (-1, -1), 8),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.HexColor('#0f0f1a'), colors.HexColor('#16162a')]),
            ('TEXTCOLOR',  (0, 1), (-1, -1), C_TEXT),
            ('GRID',       (0, 0), (-1, -1), 0.25, colors.HexColor('#2a2a4a')),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ]))
        story.append(tbl)

    story.append(Spacer(1, 4*mm))

    # ── Runbooks ───────────────────────────────────────────────────────────────
    story.append(Paragraph('Runbooks', h2))
    runbooks = db.list_runbooks() or []
    if not runbooks:
        story.append(Paragraph('Aucun runbook enregistré.', body))
    else:
        data = [['Titre', 'Catégorie', 'Tags', 'Mis à jour']]
        for r in runbooks:
            data.append([
                r.get('title', ''), r.get('category', ''),
                r.get('tags', ''), r.get('updated_at', '')[:10],
            ])
        tbl = Table(data, colWidths=[60*mm, 30*mm, 40*mm, 30*mm])
        tbl.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), C_BG),
            ('TEXTCOLOR',  (0, 0), (-1, 0), C_PURPLE),
            ('FONTSIZE',   (0, 0), (-1, -1), 8),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.HexColor('#0f0f1a'), colors.HexColor('#16162a')]),
            ('TEXTCOLOR',  (0, 1), (-1, -1), C_TEXT),
            ('GRID',       (0, 0), (-1, -1), 0.25, colors.HexColor('#2a2a4a')),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ]))
        story.append(tbl)

    story.append(Spacer(1, 4*mm))

    # ── Plans DR ──────────────────────────────────────────────────────────────
    story.append(Paragraph('Plans DR', h2))
    plans = db.list_dr_plans() or []
    if not plans:
        story.append(Paragraph('Aucun plan DR enregistré.', body))
    else:
        data = [['Nom', 'Priorité', 'RTO', 'RPO', 'Dernier contrôle', 'Résultat']]
        for p in plans:
            result = {'pass': 'OK', 'fail': 'Échec'}.get(p['test_result'], '—')
            data.append([
                p.get('name', ''), p.get('priority', ''),
                f"{p.get('rto_minutes', '?')} min", f"{p.get('rpo_minutes', '?')} min",
                (p.get('last_tested') or '—')[:10], result,
            ])
        tbl = Table(data, colWidths=[50*mm, 22*mm, 20*mm, 20*mm, 28*mm, 20*mm])
        tbl.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), C_BG),
            ('TEXTCOLOR',  (0, 0), (-1, 0), C_PURPLE),
            ('FONTSIZE',   (0, 0), (-1, -1), 8),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.HexColor('#0f0f1a'), colors.HexColor('#16162a')]),
            ('TEXTCOLOR',  (0, 1), (-1, -1), C_TEXT),
            ('GRID',       (0, 0), (-1, -1), 0.25, colors.HexColor('#2a2a4a')),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ]))
        story.append(tbl)

    story.append(Spacer(1, 4*mm))

    # ── SSH Keys ──────────────────────────────────────────────────────────────
    story.append(Paragraph('Inventaire Clés SSH', h2))
    ssh_keys = db.list_ssh_keys() or []
    if not ssh_keys:
        story.append(Paragraph('Aucune clé SSH enregistrée.', body))
    else:
        data = [['Nom', 'Utilisateur', 'VM associée', 'Fingerprint']]
        for k in ssh_keys:
            fp = k.get('fingerprint', '') or ''
            data.append([
                k.get('name', ''), k.get('username', ''),
                k.get('vm_name', '') or '—',
                fp[:32] + '…' if len(fp) > 32 else fp,
            ])
        tbl = Table(data, colWidths=[40*mm, 25*mm, 35*mm, 60*mm])
        tbl.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), C_BG),
            ('TEXTCOLOR',  (0, 0), (-1, 0), C_PURPLE),
            ('FONTSIZE',   (0, 0), (-1, -1), 8),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.HexColor('#0f0f1a'), colors.HexColor('#16162a')]),
            ('TEXTCOLOR',  (0, 1), (-1, -1), C_TEXT),
            ('GRID',       (0, 0), (-1, -1), 0.25, colors.HexColor('#2a2a4a')),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ]))
        story.append(tbl)

    # ── Pied de page ──────────────────────────────────────────────────────────
    story.append(Spacer(1, 8*mm))
    story.append(HRFlowable(width='100%', thickness=0.5, color=C_GRAY))
    story.append(Paragraph(f'Harmony — Rapport généré automatiquement le {now}', small))

    doc.build(story)
    buf.seek(0)
    return buf.read()


@bp.route('/pdf', methods=['GET'])
def generate_pdf():
    if not REPORTLAB_OK:
        return {'error': 'reportlab non installé — pip install reportlab'}, 500

    cluster_id = request.args.get('cluster_id', '')
    try:
        pdf_bytes = _build_pdf(cluster_id)
        date_str = datetime.datetime.now().strftime('%Y%m%d_%H%M')
        filename = f'sysadmin_report_{date_str}.pdf'
        response = make_response(pdf_bytes)
        response.headers['Content-Type'] = 'application/pdf'
        response.headers['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response
    except Exception as exc:
        logger.error(f'sysadmin_report error: {exc}')
        return {'error': str(exc)}, 500
