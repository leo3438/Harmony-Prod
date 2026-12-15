"""
Configuration pytest partagée pour les smoke tests du backend Harmony.

Objectif : exercer les blueprints Flask SANS aucun
accès réseau réel vers un cluster Proxmox et SANS toucher la base de données
de production (``./data/harmony.db``).

Stratégie :
- On pointe ``HARMONY_DATA_DIR`` vers un répertoire temporaire AVANT tout import
  d'``harmony`` afin que ``store.init()`` crée une base SQLite jetable.
- On désactive l'auth pour que les endpoints répondent sans token ; le contrôle
  d'accès est testé à part, dans ``test_auth_guard.py``.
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

# --- Rendre le package ``harmony`` importable -------------------------------
# Ce fichier vit dans ``<backend>/tests/`` ; le package ``harmony`` est dans
# ``<backend>/harmony``. On ajoute ``<backend>`` au sys.path pour pouvoir lancer
# pytest depuis n'importe quel répertoire (racine du repo ou ``backend/``).
_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

# --- Variables d'environnement de test (définies avant import d'harmony) ----
# Répertoire DB temporaire : jamais la base de prod.
_TMP_DATA_DIR = tempfile.mkdtemp(prefix="harmony-test-data-")
os.environ["HARMONY_DATA_DIR"] = _TMP_DATA_DIR
# Clé de dev déterministe pour Fernet (évite l'avertissement / instabilité).
os.environ.setdefault("HARMONY_SECRET_KEY", "harmony-test-secret-key-not-for-prod")
os.environ["HARMONY_AUTH_ENABLED"] = "false"
# Pas d'origine CORS particulière.
os.environ.setdefault("CORS_ORIGINS", "")


def _build_test_app():
    """Construit une app Flask de test minimale mais représentative.

    Identique à la prod pour la partie qui nous intéresse (DB + blueprints),
    mais sans les threads d'arrière-plan ni l'init réseau/WebSocket.
    """
    from flask import Flask, jsonify

    from harmony import db
    from harmony.api import register_blueprints

    app = Flask("harmony_test")
    app.config.update(TESTING=True)

    # Base SQLite jetable dans le répertoire temporaire (crée les tables).
    db.init(os.environ["HARMONY_DATA_DIR"])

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


@pytest.fixture(autouse=True)
def _fresh_throttle():
    from harmony.auth.throttle import throttle
    throttle.reset()
    # Les faux serveurs SSH réutilisent des ports : oublier les clés du test précédent
    from harmony.trust import known_hosts_path
    Path(known_hosts_path()).unlink(missing_ok=True)


@pytest.fixture()
def client(app):
    """Client de test Flask (un par test)."""
    return app.test_client()


# --- Tests d'accès : application complète, authentification active ---------
PASSWORD = 'mot-de-passe-de-test'


def bearer(token):
    return {'Authorization': f'Bearer {token}'}


def session_token(response):
    """Jeton de session posé par une réponse (il n'est que dans le cookie)."""
    from harmony.auth.guard import SESSION_COOKIE
    for header in response.headers.getlist('Set-Cookie'):
        name, _, rest = header.partition('=')
        if name == SESSION_COOKIE:
            return rest.split(';', 1)[0]
    raise AssertionError('aucun cookie de session')


@pytest.fixture(scope='module')
def secured_app(tmp_path_factory):
    """Vraie factory de prod, sans ses threads d'arrière-plan."""
    from harmony import db
    from harmony import availability
    from harmony.alerts import evaluator
    from harmony.migration import executor
    from harmony.reports import scheduler as reports
    from harmony.scheduler import runner
    from harmony.app import create_app

    previous_db = db.store._db_path
    with pytest.MonkeyPatch.context() as mp:
        mp.delenv('HARMONY_AUTH_ENABLED', raising=False)
        mp.delenv('CORS_ORIGINS', raising=False)
        mp.delenv('HARMONY_DEV', raising=False)
        mp.setenv('HARMONY_DATA_DIR', str(tmp_path_factory.mktemp('data')))
        mp.setenv('HARMONY_ADMIN_PASSWORD', PASSWORD)
        for module in (availability, evaluator, executor, reports, runner):
            mp.setattr(module, 'start', lambda: None)
        yield create_app()
    db.store._db_path = previous_db


@pytest.fixture()
def anon(secured_app):
    return secured_app.test_client(use_cookies=False)


def close_websocket(ws):
    """Ferme un client WebSocket de test, même si le serveur l'a déjà fermé.

    Quand le serveur ferme, le fil de lecture de simple_websocket ferme le socket
    de son côté. S'il le fait entre le test « encore connecté ? » de close() et
    l'envoi de la trame de fermeture, close() écrit sur un socket fermé :
    OSError « Bad file descriptor ». S'il a déjà répondu à la fermeture du
    serveur, wsproto refuse une seconde trame (LocalProtocolError). La connexion
    est finie dans tous les cas.
    """
    from simple_websocket import ConnectionClosed
    from wsproto.utilities import LocalProtocolError
    try:
        ws.close()
    except (ConnectionClosed, OSError, LocalProtocolError):
        pass
