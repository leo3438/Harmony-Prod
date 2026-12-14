# -*- coding: utf-8 -*-
"""
Chaque appel du front (api.get/post/…, useFetch) vise une route qui existe au backend.

Les adresses sont lues dans le code TypeScript : `${…}` devient « 1 », la partie
après « ? » est ignorée. Les appels dont l'adresse est une variable ne sont pas vérifiés.
"""

import re
from pathlib import Path

import pytest
from werkzeug.exceptions import MethodNotAllowed, NotFound

FRONT = Path(__file__).parents[2] / 'frontend' / 'src'
CALL = re.compile(r'\b(?:api\.(get|post|put|patch|delete)|(useFetch))\s*([<(])')


def _skip_generic(text: str, i: int) -> int:
    """Après « api.get< », saute le type jusqu'à la parenthèse."""
    depth = 0
    while i < len(text):
        c = text[i]
        if c == '<':
            depth += 1
        elif c == '>':
            depth -= 1
        elif c == '(' and depth <= 0:
            return i
        i += 1
    return i


def _template(text: str, i: int):
    """Lit la chaîne qui commence en i ; renvoie (texte avec ${…} → 1, fin)."""
    quote, out, i = text[i], [], i + 1
    while i < len(text):
        c = text[i]
        if c == '\\':
            out.append(text[i:i + 2])
            i += 2
        elif c == quote:
            return ''.join(out), i + 1
        elif quote == '`' and text.startswith('${', i):
            depth, i = 1, i + 2
            while depth:
                if text[i] in '`\'"':
                    _, i = _template(text, i)
                    continue
                depth += {'{': 1, '}': -1}.get(text[i], 0)
                i += 1
            out.append('1')
        else:
            out.append(c)
            i += 1
    raise ValueError('chaîne non fermée')


def front_calls(root=FRONT):
    calls = []
    for path in sorted(root.rglob('*.ts*')):
        if '.test.' in path.name:
            continue
        text = path.read_text()
        for m in CALL.finditer(text):
            method = (m[1] or 'get').upper()
            start = _skip_generic(text, m.end() - 1)
            # Premier littéral de l'appel, s'il commence l'adresse (useFetch : souvent après « x ? »)
            head = text[start + 1:start + 160]
            lit = re.search(r'[`\'"]', head)
            before = head[:lit.start()].strip() if lit else ''
            # useFetch(cond ? `/adresse` : null) : la condition est permise
            if not lit or (before and not (m[2] and re.fullmatch(r'[\w.?!&|=\s()\[\]\'"-]*\?', before))):
                continue
            url, _ = _template(text, start + 1 + lit.start())
            if not url.startswith('/'):
                continue
            line = text.count('\n', 0, m.start()) + 1
            calls.append((f'{path.relative_to(root)}:{line}', method, url.split('?')[0]))
    return calls


CALLS = front_calls()


def test_calls_are_found():
    assert len(CALLS) > 300


def missing_routes(app, calls):
    adapter = app.url_map.bind('localhost')
    missing = []
    for where, method, url in calls:
        try:
            adapter.match('/api' + url, method=method)
        except (NotFound, MethodNotAllowed) as e:
            missing.append(f'{where} {method} /api{url} ({type(e).__name__})')
        except Exception:
            pass  # redirection (barre finale) : la route existe
    return missing


def test_every_call_has_a_route(app):
    assert missing_routes(app, CALLS) == []


def test_a_wrong_call_is_seen(app, tmp_path):
    (tmp_path / 'page.tsx').write_text(
        "const { data } = useFetch<{ a: B<C> }>(id ? `/clusters/${id}/vms` : null)\n"
        "api.get<X>(`/clusters/${a ? `${b}` : 'c'}/vms?x=${y}`)\n"
        "await api.delete(`/clusters/${id}/vms`)\n"
        "api.post('/n-existe-pas', {})\n"
        "api.get(url)\n")
    calls = front_calls(tmp_path)
    assert [(m, u) for _, m, u in calls] == [
        ('GET', '/clusters/1/vms'), ('GET', '/clusters/1/vms'), ('DELETE', '/clusters/1/vms'), ('POST', '/n-existe-pas')]
    assert missing_routes(app, calls) == [
        'page.tsx:3 DELETE /api/clusters/1/vms (MethodNotAllowed)', 'page.tsx:4 POST /api/n-existe-pas (NotFound)']
