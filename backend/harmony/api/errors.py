# -*- coding: utf-8 -*-
"""Réponse commune en cas de panne : on affiche l'erreur, on n'invente rien."""

import logging

from flask import jsonify
from werkzeug.exceptions import HTTPException

from harmony.proxmox.manager import ClusterNotConnected

logger = logging.getLogger('harmony.api.errors')


def _answer(exc: Exception):
    if isinstance(exc, HTTPException):
        return exc
    if isinstance(exc, ClusterNotConnected):
        return jsonify({'error': str(exc)}), 404
    logger.warning(f'{type(exc).__name__} : {exc}', exc_info=True)
    return jsonify({'error': message(exc)}), 502


def message(exc: Exception) -> str:
    # Un délai dépassé arrive souvent sans texte
    return str(exc) or 'Pas de réponse du serveur'


def report_errors(bp):
    """Toute exception d'une route du blueprint devient {'error': …}."""
    bp.register_error_handler(Exception, _answer)
