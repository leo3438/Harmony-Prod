# -*- coding: utf-8 -*-
"""
Harmony — Middleware Flask pour l'audit des requêtes.

Logger les mutations (POST/PUT/DELETE/PATCH) dans la table audit_log.
"""

import time
from flask import request, g
from harmony import db
from harmony.auth.audit_filter import summarize_body
from harmony.auth.throttle import client_ip


def audit_console(kind: str, target: str, opened: bool):
    """Note l'ouverture (ou son échec) d'un terminal « SSH » ou d'une console « VNC »."""
    db.save_audit_entry(
        method=kind,
        path=target[:200].encode('utf-8', 'replace').decode(),
        status=200 if opened else 502,
        duration_ms=0,
        ip=client_ip(),
        user_agent=request.headers.get('User-Agent', '')[:100],
        username=getattr(g, 'audit_user', ''),
    )


def init_audit(app):
    @app.before_request
    def _before():
        g._req_start = time.time()

    @app.after_request
    def _after(response):
        # Logger seulement les mutations
        if request.method in ('POST', 'PUT', 'DELETE', 'PATCH'):
            dur = int((time.time() - getattr(g, '_req_start', time.time())) * 1000)
            body = summarize_body(request.get_json(silent=True)) if request.is_json else ''
            db.save_audit_entry(
                method=request.method,
                path=request.path,
                status=response.status_code,
                duration_ms=dur,
                ip=client_ip(),
                user_agent=request.headers.get('User-Agent', '')[:100],
                body_summary=body,
                username=getattr(g, 'audit_user', ''),
            )
        return response
