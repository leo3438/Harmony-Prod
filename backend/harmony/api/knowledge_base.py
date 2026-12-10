# -*- coding: utf-8 -*-
"""
Harmony — API Base de connaissances RAG.

Toutes les routes sont préfixées /api/kb.
"""

import logging
import time
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

import harmony.db as db
from harmony.integrations import kb_engine
from harmony.api.errors import report_errors
from harmony.plugins.guard import require_plugin

logger = logging.getLogger('harmony.api.kb')

bp = Blueprint('knowledge_base', __name__)
report_errors(bp)

PLUGIN_ID = 'plugin-knowledge-base'

# ── Config ─────────────────────────────────────────────────────────────────────

@bp.route('/api/kb/config', methods=['GET'])
def get_kb_config():
    cfg = db.get_kb_config()
    # Masquer la clé API
    cfg_out = dict(cfg)
    if cfg_out.get('claude_api_key'):
        cfg_out['claude_api_key'] = '***'
    return jsonify(cfg_out)


@bp.route('/api/kb/config', methods=['PUT'])
def update_kb_config():
    data = request.get_json(silent=True) or {}
    current = db.get_kb_config()

    # Ne pas écraser la clé si envoyée comme '***'
    new_key = data.get('claude_api_key', '')
    if new_key == '***':
        new_key = current.get('claude_api_key', '')

    cfg = {
        'llm_provider': data.get('llm_provider', current.get('llm_provider', 'none')),
        'claude_api_key': new_key,
        'ollama_url': data.get('ollama_url', current.get('ollama_url', 'http://localhost:11434')),
        'ollama_model': data.get('ollama_model', current.get('ollama_model', 'llama3')),
        'embedding_backend': data.get('embedding_backend', current.get('embedding_backend', 'auto')),
        'last_sync_at': current.get('last_sync_at'),
        'tickets_indexed': current.get('tickets_indexed', 0),
    }
    db.save_kb_config(cfg)
    # Reset backend si changé
    kb_engine.reset_backend()
    return jsonify({'ok': True})


# ── Test LLM ───────────────────────────────────────────────────────────────────

@bp.route('/api/kb/test-llm', methods=['POST'])
@require_plugin(PLUGIN_ID)
def test_llm():
    cfg = db.get_kb_config()
    provider = cfg.get('llm_provider', 'none')

    if provider == 'none':
        return jsonify({'success': False, 'provider': 'none', 'message': 'Aucun LLM configuré'})

    test_prompt = 'Réponds "OK" en un seul mot.'

    if provider == 'claude':
        result = kb_engine._generate_claude(test_prompt, cfg.get('claude_api_key', ''))
        success = not result.startswith('[Erreur') and not result.startswith('[Claude API key')
    elif provider == 'ollama':
        result = kb_engine._generate_ollama(
            test_prompt,
            cfg.get('ollama_url', 'http://localhost:11434'),
            cfg.get('ollama_model', 'llama3')
        )
        success = not result.startswith('[Erreur')
    else:
        result = 'Provider inconnu'
        success = False

    return jsonify({'success': success, 'provider': provider, 'message': result[:200]})


# ── Sync ───────────────────────────────────────────────────────────────────────

@bp.route('/api/kb/sync', methods=['POST'])
@require_plugin(PLUGIN_ID)
def sync_kb():
    t0 = time.time()
    zammad_cfg = db.get_zammad_config()
    if not (zammad_cfg.get('enabled') and zammad_cfg.get('url') and zammad_cfg.get('token')):
        return jsonify({'error': 'Zammad non configuré : aucun ticket à lire'}), 503

    from harmony.integrations.zammad_client import ZammadClient
    client = ZammadClient(zammad_cfg['url'], zammad_cfg['token'])
    tickets_to_index = []
    for t in client.closed_tickets():
        content = f"{t.get('title', '')}\n"
        for a in client.get_ticket_articles(t['id']):
            body = a.get('body', '')
            if body:
                content += body[:500] + '\n'
        tickets_to_index.append({
            'id': f"zammad-{t['id']}",
            'content': content[:2000],
            'source': 'ticket',
            'metadata': {
                'title': t.get('title', ''),
                'status': t.get('state', 'closed'),
                'ticket_id': t.get('id'),
            }
        })

    indexed = kb_engine.index_documents(tickets_to_index)

    # Mettre à jour la config
    current = db.get_kb_config()
    current['tickets_indexed'] = indexed
    current['last_sync_at'] = datetime.now(timezone.utc).isoformat()
    db.save_kb_config(current)

    duration_ms = int((time.time() - t0) * 1000)
    return jsonify({'indexed': indexed, 'duration_ms': duration_ms})


# ── Search ─────────────────────────────────────────────────────────────────────

@bp.route('/api/kb/search', methods=['GET'])
@require_plugin(PLUGIN_ID)
def search_kb():
    q = request.args.get('q', '').strip()
    top_k = min(int(request.args.get('top_k', 5)), 20)

    if not q:
        return jsonify({'results': [], 'answer': None, 'backend': 'none'})

    results = kb_engine.search(q, top_k)

    # Sérialiser les résultats (enlever les bytes d'embedding)
    clean_results = []
    for r in results:
        clean_results.append({
            'id': r.get('id', ''),
            'content': r.get('content', ''),
            'score': r.get('score', 0),
            'source': r.get('source', 'ticket'),
            'metadata': r.get('metadata', {}),
        })

    answer = None
    cfg = db.get_kb_config()
    if cfg.get('llm_provider', 'none') != 'none' and clean_results:
        try:
            answer = kb_engine.generate_answer(q, results)
        except Exception as e:
            logger.warning(f'[kb] generate_answer error: {e}')

    backend = kb_engine._get_backend().name
    return jsonify({'results': clean_results, 'answer': answer, 'backend': backend})


# ── Chat ───────────────────────────────────────────────────────────────────────

@bp.route('/api/kb/chat', methods=['POST'])
@require_plugin(PLUGIN_ID)
def chat_kb():
    data = request.get_json(silent=True) or {}
    message = data.get('message', '').strip()
    history = data.get('history', [])

    if not message:
        return jsonify({'answer': '', 'sources': []})

    results = kb_engine.search(message, top_k=5)
    clean_sources = []
    for r in results:
        clean_sources.append({
            'id': r.get('id', ''),
            'content': r.get('content', ''),
            'score': r.get('score', 0),
            'source': r.get('source', 'ticket'),
            'metadata': r.get('metadata', {}),
        })

    cfg = db.get_kb_config()
    provider = cfg.get('llm_provider', 'none')

    if provider == 'none' or not clean_sources:
        # Pas de LLM : retourner les tickets similaires sous forme textuelle
        if clean_sources:
            answer = f"Voici {len(clean_sources)} ticket(s) similaire(s) trouvé(s) :\n\n"
            for i, s in enumerate(clean_sources[:3], 1):
                title = s['metadata'].get('title', s['id'])
                answer += f"{i}. **{title}** (score: {s['score']:.0%})\n{s['content'][:200]}...\n\n"
        else:
            answer = "Aucun ticket similaire trouvé dans la base de connaissances. Effectuez d'abord une synchronisation."
        return jsonify({'answer': answer, 'sources': clean_sources})

    # Avec LLM : générer une réponse en tenant compte de l'historique
    context = '\n\n'.join([
        f"--- Ticket #{i+1} (score: {r.get('score', '?')}) ---\n{r['content'][:600]}"
        for i, r in enumerate(results[:3])
    ])

    history_text = ''
    for msg in history[-4:]:  # 4 derniers messages max
        role = 'Utilisateur' if msg.get('role') == 'user' else 'Assistant'
        history_text += f"{role}: {msg.get('content', '')}\n"

    prompt = f"""Tu es un assistant technique pour une infrastructure Proxmox.
Voici des tickets similaires résolus dans le passé :

{context}

{'Historique de la conversation:' + chr(10) + history_text if history_text else ''}
Question actuelle : {message}

Réponds en français de façon concise et actionnable. Cite les tickets pertinents."""

    if provider == 'claude':
        answer = kb_engine._generate_claude(prompt, cfg.get('claude_api_key', ''))
    elif provider == 'ollama':
        answer = kb_engine._generate_ollama(
            prompt,
            cfg.get('ollama_url', 'http://localhost:11434'),
            cfg.get('ollama_model', 'llama3')
        )
    else:
        answer = ''

    return jsonify({'answer': answer, 'sources': clean_sources})


# ── Articles ───────────────────────────────────────────────────────────────────

@bp.route('/api/kb/articles', methods=['GET'])
@require_plugin(PLUGIN_ID)
def list_articles():
    articles = db.list_kb_articles(limit=100)
    return jsonify(articles)


@bp.route('/api/kb/articles/generate/<ticket_id>', methods=['POST'])
@require_plugin(PLUGIN_ID)
def generate_article(ticket_id: str):
    """Génère un article KB depuis un ticket Zammad."""
    zammad_cfg = db.get_zammad_config()
    if not (zammad_cfg.get('enabled') and zammad_cfg.get('url')):
        return jsonify({'error': 'Zammad non configuré'}), 503
    from harmony.integrations.zammad_client import ZammadClient
    client = ZammadClient(zammad_cfg['url'], zammad_cfg['token'])
    ticket = client.get_ticket(ticket_id)
    ticket['articles'] = client.get_ticket_articles(ticket_id)

    generated = kb_engine.generate_article_from_ticket(ticket)

    import uuid
    article_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    article = {
        'id': article_id,
        'ticket_id': str(ticket_id),
        'title': generated.get('title', f'Article #{ticket_id}'),
        'problem': generated.get('problem', ''),
        'solution': generated.get('solution', ''),
        'tags': generated.get('tags', ''),
        'source': 'zammad',
        'views': 0,
        'helpful': 0,
        'created_at': now,
        'updated_at': now,
    }
    db.save_kb_article(article)
    return jsonify(article), 201


@bp.route('/api/kb/articles/<article_id>', methods=['DELETE'])
@require_plugin(PLUGIN_ID)
def delete_article(article_id: str):
    db.delete_kb_article(article_id)
    return jsonify({'ok': True})


@bp.route('/api/kb/articles/<article_id>/helpful', methods=['POST'])
@require_plugin(PLUGIN_ID)
def mark_helpful(article_id: str):
    db.increment_kb_helpful(article_id)
    return jsonify({'ok': True})


# ── Stats ──────────────────────────────────────────────────────────────────────

@bp.route('/api/kb/stats', methods=['GET'])
@require_plugin(PLUGIN_ID)
def get_stats():
    cfg = db.get_kb_config()
    articles = db.list_kb_articles(limit=1000)
    backend_name = 'none'
    try:
        backend_name = kb_engine._get_backend().name
    except Exception:
        pass
    return jsonify({
        'tickets_indexed': cfg.get('tickets_indexed', 0),
        'articles_count': len(articles),
        'last_sync_at': cfg.get('last_sync_at'),
        'backend': backend_name,
        'llm_provider': cfg.get('llm_provider', 'none'),
    })
