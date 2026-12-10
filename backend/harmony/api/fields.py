# -*- coding: utf-8 -*-
"""Harmony — lecture des formulaires faits de textes."""

MAX_LENGTH = 10_000


def read_texts(body, fields) -> dict:
    """{champ: texte} pour les seuls champs connus. ValueError si l'un n'est pas un texte."""
    if not isinstance(body, dict):
        raise ValueError('Formulaire illisible')
    texts = {}
    for field in fields:
        value = body.get(field)
        if value is None:
            value = ''
        if not isinstance(value, str) or len(value) > MAX_LENGTH:
            raise ValueError(f'Champ invalide : {field}')
        # SQLite refuse l'Unicode invalide
        texts[field] = value.strip().encode('utf-8', 'replace').decode()
    return texts
