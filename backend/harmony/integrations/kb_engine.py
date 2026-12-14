# -*- coding: utf-8 -*-
"""
Harmony — Moteur RAG pour la base de connaissances.

Stratégie d'embeddings (ordre de priorité) :
  1. sentence-transformers (local, ~90MB, all-MiniLM-L6-v2)
  2. BM25 (implémentation maison) — pas d'embeddings réels
  3. TF-IDF maison — dernier fallback

Stratégie LLM :
  1. claude  → API Anthropic (ANTHROPIC_API_KEY ou config DB)
  2. ollama  → HTTP local sur http://localhost:11434
  3. none    → pas de synthèse, retourner juste les tickets
"""

import json
import logging
import re
from typing import Optional

logger = logging.getLogger('harmony.kb')

# ── Embedding backend ──────────────────────────────────────────────────────────

class EmbeddingBackend:
    def embed(self, texts: list) -> list:
        raise NotImplementedError
    @property
    def name(self) -> str:
        return 'base'


class SentenceTransformerBackend(EmbeddingBackend):
    def __init__(self, model_name: str = 'all-MiniLM-L6-v2'):
        from sentence_transformers import SentenceTransformer
        self.model = SentenceTransformer(model_name)
        self._name = f'sentence-transformers:{model_name}'

    def embed(self, texts: list) -> list:
        return self.model.encode(texts, show_progress_bar=False).tolist()

    @property
    def name(self):
        return self._name


class BM25Backend(EmbeddingBackend):
    """Pseudo-backend BM25 : ne génère pas de vrais vecteurs.
    La recherche est effectuée directement par _bm25_search()."""
    @property
    def name(self):
        return 'bm25'

    def embed(self, texts: list) -> list:
        return [[] for _ in texts]  # pas de vecteur


def get_embedding_backend() -> EmbeddingBackend:
    """Retourne le meilleur backend disponible."""
    try:
        b = SentenceTransformerBackend()
        logger.info(f'[kb] Embedding backend: {b.name}')
        return b
    except Exception as e:
        logger.warning(f'[kb] sentence-transformers non dispo ({e}), fallback BM25')
        return BM25Backend()


# Singleton
_backend: Optional[EmbeddingBackend] = None


def _get_backend() -> EmbeddingBackend:
    global _backend
    if _backend is None:
        _backend = get_embedding_backend()
    return _backend


def reset_backend() -> None:
    """Réinitialise le singleton (utile après changement de config)."""
    global _backend
    _backend = None


# ── Indexation ─────────────────────────────────────────────────────────────────

def index_documents(docs: list) -> int:
    """
    Indexe une liste de documents dans kb_embeddings.

    docs : [{id, content, source, metadata}]
    Retourne le nombre de documents indexés.
    """
    import harmony.db as db
    backend = _get_backend()

    texts = [d['content'] for d in docs]
    if backend.name != 'bm25' and texts:
        try:
            embeddings = backend.embed(texts)
        except Exception as e:
            logger.warning(f'[kb] embed error: {e}')
            embeddings = [[] for _ in texts]
    else:
        embeddings = [[] for _ in texts]

    for doc, emb in zip(docs, embeddings):
        try:
            import numpy as np
            emb_bytes = np.array(emb, dtype=np.float32).tobytes() if emb else None
        except Exception:
            emb_bytes = None
        db.save_kb_embedding(
            id=doc['id'],
            content=doc['content'],
            embedding_bytes=emb_bytes,
            source=doc.get('source', 'ticket'),
            metadata=doc.get('metadata', {})
        )
    return len(docs)


# ── Recherche ──────────────────────────────────────────────────────────────────

def _cosine_similarity(a, b) -> float:
    try:
        import numpy as np
        na, nb = float(np.linalg.norm(a)), float(np.linalg.norm(b))
        if na == 0 or nb == 0:
            return 0.0
        return float(np.dot(a, b) / (na * nb))
    except Exception:
        return 0.0


def _bm25_search(query: str, docs: list, top_k: int = 5) -> list:
    """Recherche BM25 simple (scoring TF-IDF approché)."""
    q_terms = set(re.findall(r'\w+', query.lower()))

    def score(content: str) -> float:
        words = re.findall(r'\w+', content.lower())
        if not words:
            return 0.0
        return sum(1 for w in words if w in q_terms) / len(words)

    scored = [(d, score(d['content'])) for d in docs]
    scored.sort(key=lambda x: x[1], reverse=True)
    results = []
    for doc, s in scored[:top_k]:
        if s > 0:
            results.append({**doc, 'score': round(s, 4)})
    return results


def search(query: str, top_k: int = 5) -> list:
    """
    Recherche sémantique dans la KB.
    Retourne les top_k documents les plus similaires.
    """
    import harmony.db as db
    backend = _get_backend()

    all_docs = db.list_kb_embeddings()
    if not all_docs:
        return []

    if backend.name == 'bm25':
        return _bm25_search(query, all_docs, top_k)

    # Vecteur de la requête
    try:
        import numpy as np
        q_vec = np.array(backend.embed([query])[0], dtype=np.float32)
    except Exception as e:
        logger.warning(f'[kb] embed query error: {e}, fallback BM25')
        return _bm25_search(query, all_docs, top_k)

    # Calcul similarité cosinus
    scored = []
    for doc in all_docs:
        if not doc.get('embedding'):
            continue
        try:
            import numpy as np
            # Octets bruts, jamais pickle : une base modifiée ne doit pas faire exécuter de code
            emb = np.frombuffer(doc['embedding'], dtype=np.float32)
            sim = _cosine_similarity(q_vec, emb)
            scored.append({**doc, 'score': round(sim, 4)})
        except Exception:
            continue

    scored.sort(key=lambda x: x['score'], reverse=True)
    return scored[:top_k]


# ── LLM synthesis ──────────────────────────────────────────────────────────────

def generate_answer(query: str, context_docs: list) -> str:
    """
    Génère une réponse synthétisée à partir des documents contextuels.
    Utilise le LLM configuré (claude, ollama, ou none).
    """
    import harmony.db as db
    cfg = db.get_kb_config()
    provider = cfg.get('llm_provider', 'none')

    if provider == 'none' or not context_docs:
        return ''

    context = '\n\n'.join([
        f"--- Ticket #{i+1} (score: {d.get('score', '?')}) ---\n{d['content'][:800]}"
        for i, d in enumerate(context_docs[:3])
    ])
    prompt = f"""Tu es un assistant technique pour une infrastructure Proxmox.
Voici des tickets similaires résolus dans le passé :

{context}

Question : {query}

Synthétise les solutions trouvées dans ces tickets en une réponse claire et actionnable.
Si les tickets ne contiennent pas de solution pertinente, dis-le clairement.
Réponds en français, de façon concise."""

    if provider == 'claude':
        return _generate_claude(prompt, cfg.get('claude_api_key', ''))
    elif provider == 'ollama':
        return _generate_ollama(
            prompt,
            cfg.get('ollama_url', 'http://localhost:11434'),
            cfg.get('ollama_model', 'llama3')
        )
    return ''


def _generate_claude(prompt: str, api_key: str) -> str:
    import os
    try:
        import requests
    except ImportError:
        return '[requests non disponible]'
    key = api_key or os.environ.get('ANTHROPIC_API_KEY', '')
    if not key:
        return '[Claude API key non configurée]'
    try:
        r = requests.post(
            'https://api.anthropic.com/v1/messages',
            headers={
                'x-api-key': key,
                'anthropic-version': '2023-06-01',
                'content-type': 'application/json',
            },
            json={
                'model': 'claude-haiku-4-5',
                'max_tokens': 1024,
                'messages': [{'role': 'user', 'content': prompt}]
            },
            timeout=30
        )
        r.raise_for_status()
        return r.json()['content'][0]['text']
    except Exception as e:
        logger.warning(f'[kb] Claude API error: {e}')
        return f'[Erreur Claude API: {e}]'


def _generate_ollama(prompt: str, url: str, model: str) -> str:
    try:
        import requests
    except ImportError:
        return '[requests non disponible]'
    try:
        r = requests.post(
            f'{url.rstrip("/")}/api/generate',
            json={'model': model, 'prompt': prompt, 'stream': False},
            timeout=60
        )
        r.raise_for_status()
        return r.json().get('response', '')
    except Exception as e:
        logger.warning(f'[kb] Ollama error: {e}')
        return f'[Erreur Ollama: {e}]'


def generate_article_from_ticket(ticket: dict) -> dict:
    """
    Génère automatiquement un article KB depuis un ticket Zammad.
    Ticket format: {id, title, articles: [{body}]}
    Retourne: {title, problem, solution, tags}
    """
    import harmony.db as db
    cfg = db.get_kb_config()
    provider = cfg.get('llm_provider', 'none')

    content = ticket.get('title', '') + '\n\n'
    for article in ticket.get('articles', []):
        content += article.get('body', '') + '\n'
    content = content[:3000]

    if provider == 'none':
        return {
            'title': ticket.get('title', 'Article sans titre'),
            'problem': content[:300],
            'solution': '(Générer avec LLM pour extraire la solution)',
            'tags': ''
        }

    prompt = f"""Analyse ce ticket de support et génère un article de base de connaissances.

Ticket : {content}

Réponds UNIQUEMENT en JSON avec ce format :
{{
  "title": "titre court de l'article",
  "problem": "description du problème (2-3 phrases)",
  "solution": "solution ou procédure (étapes numérotées si pertinent)",
  "tags": "tag1,tag2,tag3"
}}"""

    if provider == 'claude':
        raw = _generate_claude(prompt, cfg.get('claude_api_key', ''))
    elif provider == 'ollama':
        raw = _generate_ollama(prompt, cfg.get('ollama_url', ''), cfg.get('ollama_model', ''))
    else:
        raw = ''

    try:
        match = re.search(r'\{.*\}', raw, re.DOTALL)
        if match:
            return json.loads(match.group())
    except Exception:
        pass

    return {
        'title': ticket.get('title', 'Article'),
        'problem': content[:300],
        'solution': raw[:500] if raw else '',
        'tags': ''
    }
