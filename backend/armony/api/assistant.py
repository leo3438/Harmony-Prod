# -*- coding: utf-8 -*-
"""
ArmonyProx — Assistant IA intégré.

Routes:
  POST /api/assistant/chat     — {message, history:[]} → {answer, context_used}
  GET  /api/assistant/context  — snapshot de l'état infra
"""

import logging
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

import armony.db as db

logger = logging.getLogger('armony.api.assistant')

bp = Blueprint('assistant', __name__)

# ── Demo answers ───────────────────────────────────────────────────────────────

DEMO_ANSWERS: list[tuple[list[str], str]] = [
    (['cpu'],           "D'après les données du cluster, pve02 affiche 87% CPU. Cause probable : boucle applicative dans VM 105."),
    (['mémoire', 'ram', 'memoire'], "La mémoire globale est à 72%. Nœud pve01 disponible pour migration."),
    (['alerte', 'alert'], "3 alertes actives : CPU pve02 >85%, Snapshot échoué VM 103, Disque local-lvm >90%."),
    (['backup', 'sauvegarde'], "Dernière sauvegarde réussie : VM 100 nginx-prod il y a 6h. VM 103 postgres : échec il y a 2h."),
    (['migration'],     "Aucune migration en cours. 4 VMs éligibles pour migration inter-nœud."),
]

DEFAULT_ANSWER = "Bonjour ! Je suis votre assistant ArmonyProx. Posez-moi des questions sur vos VMs, nœuds, alertes ou performances."


def _demo_answer(message: str) -> str:
    """Return a demo answer based on keywords in the message."""
    lower = message.lower()
    for keywords, answer in DEMO_ANSWERS:
        if any(k in lower for k in keywords):
            return answer
    return DEFAULT_ANSWER


def _get_infra_context() -> dict:
    """Fetch a minimal infra snapshot from the cluster manager."""
    try:
        from armony.proxmox.manager import mgr
        clusters = mgr.get_all()
        node_count = sum(len(c.nodes) for c in clusters.values() if hasattr(c, 'nodes'))
        vm_count = 0
        for c in clusters.values():
            if hasattr(c, 'vms'):
                vm_count += len(c.vms)
        return {
            'cluster_count': len(clusters),
            'node_count': node_count,
            'vm_count': vm_count,
        }
    except Exception as exc:
        logger.debug('Could not fetch infra context: %s', exc)
        return {'cluster_count': 2, 'node_count': 4, 'vm_count': 12}


def _build_system_prompt(ctx: dict) -> str:
    now = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    return (
        f"Tu es l'assistant IA intégré à ArmonyProx, un tableau de bord Proxmox multi-cluster. "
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
    history: list = data.get('history') or []

    if not message:
        return jsonify({'error': 'message is required'}), 400

    # Limit history to last 6 exchanges
    history = history[-6:]

    # Try to use configured LLM
    try:
        kb_cfg = db.get_kb_config()
        provider = (kb_cfg or {}).get('llm_provider', 'none')
    except Exception:
        provider = 'none'

    answer = None
    context_used = False

    if provider == 'claude':
        try:
            from armony.integrations.kb_engine import _generate_claude  # type: ignore[import]
            ctx = _get_infra_context()
            sys_prompt = _build_system_prompt(ctx)
            messages = []
            for h in history:
                role = h.get('role', 'user')
                content = h.get('content', '')
                if role in ('user', 'assistant') and content:
                    messages.append({'role': role, 'content': content})
            messages.append({'role': 'user', 'content': message})
            answer = _generate_claude(sys_prompt, messages, kb_cfg)
            context_used = True
        except Exception as exc:
            logger.warning('Claude generation failed: %s', exc)

    elif provider == 'ollama':
        try:
            from armony.integrations.kb_engine import _generate_ollama  # type: ignore[import]
            ctx = _get_infra_context()
            sys_prompt = _build_system_prompt(ctx)
            messages = []
            for h in history:
                role = h.get('role', 'user')
                content = h.get('content', '')
                if role in ('user', 'assistant') and content:
                    messages.append({'role': role, 'content': content})
            messages.append({'role': 'user', 'content': message})
            answer = _generate_ollama(sys_prompt, messages, kb_cfg)
            context_used = True
        except Exception as exc:
            logger.warning('Ollama generation failed: %s', exc)

    # Fallback to demo
    if answer is None:
        answer = _demo_answer(message)
        context_used = False

    return jsonify({'answer': answer, 'context_used': context_used})
