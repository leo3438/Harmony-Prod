# -*- coding: utf-8 -*-
"""
ArmonyProx — Middleware Flask pour l'audit des requêtes.

Logger les mutations (POST/PUT/DELETE/PATCH) dans la table audit_log.
"""

import time
from flask import request, g
from armony import db


def init_audit(app):
    @app.before_request
    def _before():
        g._req_start = time.time()

    @app.after_request
    def _after(response):
        # Logger seulement les mutations
        if request.method in ('POST', 'PUT', 'DELETE', 'PATCH'):
            dur = int((time.time() - getattr(g, '_req_start', time.time())) * 1000)
            body = ''
            try:
                if request.is_json:
                    data = request.get_json(silent=True) or {}
                    # Masquer les champs sensibles
                    safe = {
                        k: '***' if k in ('password', 'secret', 'token', 'credentials') else v
                        for k, v in data.items()
                    }
                    import json
                    body = json.dumps(safe)[:200]
            except Exception:
                pass
            db.save_audit_entry(
                method=request.method,
                path=request.path,
                status=response.status_code,
                duration_ms=dur,
                ip=request.remote_addr or '',
                user_agent=request.headers.get('User-Agent', '')[:100],
                body_summary=body,
            )
        return response
