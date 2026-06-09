# -*- coding: utf-8 -*-
"""
Configuration pytest partagée pour les smoke tests du backend ArmonyProx.

Objectif : exercer les blueprints Flask en mode démo/fallback, SANS aucun
accès réseau réel vers un cluster Proxmox et SANS toucher la base de données
de production (``./data/armony.db``).

Stratégie :
- On pointe ``ARMONY_DATA_DIR`` vers un répertoire temporaire AVANT tout import
  d'``armony`` afin que ``store.init()`` crée une base SQLite jetable.
- On désactive l'auth (``ARMONY_AUTH_ENABLED`` non défini) pour que les
  endpoints répondent sans token.
- On construit une application Flask « légère » : init DB + enregistrement des
  blueprints + route ``/api/health``. On n'appelle volontairement PAS la
  factory complète ``create_app()`` car celle-ci démarre des threads
  d'arrière-plan (évaluateur d'alertes, schedulers, exécuteur de migrations),
  initialise les WebSockets (flask-sock) et tente de pinguer les clusters
  persistés — autant d'effets de bord indésirables et lents dans des tests.
  Les blueprints testés sont strictement les mêmes que ceux servis en prod.
"""

import os
import sys
import tempfile
from pathlib import Path

import pytest

# --- Rendre le package ``armony`` importable -------------------------------
# Ce fichier vit dans ``<backend>/tests/`` ; le package ``armony`` est dans
# ``<backend>/armony``. On ajoute ``<backend>`` au sys.path pour pouvoir lancer
# pytest depuis n'importe quel répertoire (racine du repo ou ``backend/``).
_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

# --- Variables d'environnement de test (définies avant import d'armony) ----
# Répertoire DB temporaire : jamais la base de prod.
_TMP_DATA_DIR = tempfile.mkdtemp(prefix="armony-test-data-")
os.environ["ARMONY_DATA_DIR"] = _TMP_DATA_DIR
# Clé de dev déterministe pour Fernet (évite l'avertissement / instabilité).
os.environ.setdefault("ARMONY_SECRET_KEY", "armony-test-secret-key-not-for-prod")
# Auth désactivée : pas de middleware bloquant, pas de création d'admin.
os.environ.pop("ARMONY_AUTH_ENABLED", None)
# Pas d'origine CORS particulière.
os.environ.setdefault("CORS_ORIGINS", "")


def _build_test_app():
    """Construit une app Flask de test minimale mais représentative.

    Identique à la prod pour la partie qui nous intéresse (DB + blueprints),
    mais sans les threads d'arrière-plan ni l'init réseau/WebSocket.
    """
    from flask import Flask, jsonify

    from armony import db
    from armony.api import register_blueprints

    app = Flask("armony_test")
    app.config.update(TESTING=True)

    # Base SQLite jetable dans le répertoire temporaire (crée les tables).
    db.init(os.environ["ARMONY_DATA_DIR"])

    # Mêmes blueprints qu'en production.
    register_blueprints(app)

    # Route de santé définie inline par la factory de prod — on la réplique
    # pour que ``/api/health`` réponde aussi en test.
    @app.route("/api/health")
    def _health():
        return jsonify({"status": "ok", "version": "0.1.0"})

    return app


@pytest.fixture(scope="session")
def app():
    """Application Flask de test, partagée sur toute la session."""
    return _build_test_app()


@pytest.fixture()
def client(app):
    """Client de test Flask (un par test)."""
    return app.test_client()
