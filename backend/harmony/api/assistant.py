# -*- coding: utf-8 -*-
"""
Harmony — Assistant IA intégré.

Routes:
  POST /api/assistant/chat     — {message, history:[]} → {answer, context_used}
  GET  /api/assistant/context  — snapshot de l'état infra
"""

import logging
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request
from harmony.api.errors import report_errors

import harmony.db as db
from harmony.integrations import kb_engine
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.assistant')

bp = Blueprint('assistant', __name__)
report_errors(bp)

def _get_infra_context() -> dict:
    """Ce que Proxmox répond ; un cluster injoignable n'est pas compté."""
    ctx = {'cluster_count': 0, 'node_count': 0, 'vm_count': 0}
    for cid, client in mgr.all_clients().items():
        try:
            kinds = [r.get('type') for r in client.cluster_resources()]
        except Exception as exc:
            logger.warning(f'[assistant] cluster {cid} : {exc}')
            continue
        ctx['cluster_count'] += 1
        ctx['node_count'] += kinds.count('node')
        ctx['vm_count'] += kinds.count('qemu') + kinds.count('lxc')
    return ctx


def _build_system_prompt(ctx: dict) -> str:
    now = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    return (
        f"Tu es l'assistant IA intégré à Harmony, un tableau de bord Proxmox multi-cluster. "
        f"Date actuelle : {now}. "
        f"Infra actuelle : {ctx['cluster_count']} clusters, {ctx['node_count']} nœuds, {ctx['vm_count']} VMs/LXCs. "
        "Réponds toujours en français, de façon concise et technique. "
        "Tu peux donner des conseils sur la gestion Proxmox, les VMs, les migrations, les sauvegardes et les alertes."
    )


@bp.get('/api/assistant/context')
def get_context():
    ctx = _get_infra_context()
    ctx['timestamp'] = datetime.now(timezone.utc).isoformat()
    return jsonify(ctx)


@bp.post('/api/assistant/chat')
def chat():
    data = request.get_json(force=True, silent=True) or {}
    message: str = (data.get('message') or '').strip()
    if not message:
        return jsonify({'error': 'message is required'}), 400

    cfg = db.get_kb_config() or {}
    provider = cfg.get('llm_provider', 'none')
    if provider not in ('claude', 'ollama'):
        return jsonify({'error': "Aucun modèle d'IA configuré : "
                                 'à régler dans la base de connaissances.'}), 503

    lines = [_build_system_prompt(_get_infra_context()), '']
    for h in (data.get('history') or [])[-6:]:
        if h.get('role') in ('user', 'assistant') and h.get('content'):
            lines.append(f"{'Utilisateur' if h['role'] == 'user' else 'Assistant'} : {h['content']}")
    lines.append(f'Utilisateur : {message}')
    prompt = '\n'.join(lines)

    if provider == 'claude':
        answer = kb_engine._generate_claude(prompt, cfg.get('claude_api_key', ''))
    else:
        answer = kb_engine._generate_ollama(
            prompt, cfg.get('ollama_url', 'http://localhost:11434'), cfg.get('ollama_model', 'llama3'))
    # kb_engine rend ses erreurs sous forme de texte entre crochets
    if not answer or answer.startswith(('[Erreur', '[Claude API key', '[requests')):
        return jsonify({'error': answer.strip('[]') or 'Réponse vide du modèle'}), 502
    return jsonify({'answer': answer, 'context_used': True})
