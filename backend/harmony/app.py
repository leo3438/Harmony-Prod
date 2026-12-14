# -*- coding: utf-8 -*-
"""
Harmony — Flask app factory.
"""

import os
import logging
from flask import Flask, jsonify
from flask_cors import CORS

from harmony import db, settings
from harmony.api import register_blueprints
from harmony.proxmox import ProxmoxClient
from harmony.proxmox import manager as mgr


def create_app() -> Flask:
    # Avant tout accès aux données : refuser une clé par défaut
    settings.secret_key()

    app = Flask(__name__)

    # CORS — autoriser le frontend Vite en dev, nginx en prod
    # Cookies partagés seulement avec des origines explicitement autorisées
    from harmony.auth.guard import auth_enabled, cors_origins, init_guard
    origins = cors_origins()
    CORS(app, origins=origins or '*', supports_credentials=bool(origins))

    # Initialiser la base de données
    db.init(os.environ.get('HARMONY_DATA_DIR', './data'))
    # Les scripts post-install en cours à l'arrêt : résultat inconnu (pas dans db.init, que manage.py appelle aussi)
    db.forget_running_postinstall_jobs()

    # Charger et connecter les clusters persistés
    _load_saved_clusters()

    # Enregistrer les blueprints API
    register_blueprints(app)

    # Détecter les navigateurs partis sans fermer leur WebSocket
    app.config['SOCK_SERVER_OPTIONS'] = {'ping_interval': 25}

    # Initialiser le terminal WebSocket SSH (flask-sock, doit être après register_blueprints)
    from harmony.api.terminal import init_terminal
    init_terminal(app)

    # Initialiser le proxy WebSocket VNC (noVNC console)
    from harmony.api.console import init_vnc_proxy
    init_vnc_proxy(app)

    # Initialiser le WebSocket de métriques temps réel
    from harmony.api.ws_metrics import init_ws_metrics
    init_ws_metrics(app)

    # Démarrer l'évaluateur d'alertes en arrière-plan
    from harmony.alerts import evaluator
    evaluator.start()

    # Démarrer le planificateur d'actions VM
    from harmony.scheduler import runner as sched
    sched.start()

    # Démarrer le scheduler de rapports clients
    from harmony.reports import scheduler as report_sched
    report_sched.start()

    # Mesurer la disponibilité des VM
    from harmony import availability
    availability.start()

    # Démarrer l'exécuteur de migrations inter-hyperviseur
    from harmony.migration import executor as migration_exec
    migration_exec.start()

    # Activer le middleware d'audit des requêtes (avant le contrôle d'accès,
    # pour journaliser aussi les tentatives refusées)
    from harmony.auth.middleware import init_audit
    init_audit(app)

    # Exiger une session sur toutes les routes non publiques
    init_guard(app)

    # Gel des changements
    from harmony.freeze import init_freeze
    init_freeze(app)

    # Créer un user admin par défaut si l'auth est activée et qu'aucun user n'existe
    if auth_enabled():
        from harmony.auth import manager as auth_mgr
        users = db.load_harmony_users()
        if not users:
            auth_mgr.create_user('admin', settings.initial_admin_password())
            logging.getLogger('harmony').info('[auth] Compte admin créé')
        settings.check_admin_passwords(users)

    # Health check
    @app.route('/api/health')
    def health():
        return jsonify({'status': 'ok', 'version': '0.1.0'})

    # Export Prometheus — scrape cible : http://<host>:<port>/metrics
    @app.route('/metrics')
    def prometheus_metrics():
        from flask import Response
        from harmony import metrics_exporter
        body = metrics_exporter.generate()
        return Response(body, mimetype='text/plain; version=0.0.4; charset=utf-8')

    return app


def _load_saved_clusters():
    """Recharge les clusters depuis la DB et initialise leurs clients."""
    from harmony.api.clusters import _make_client
    for conf in db.load_all_clusters():
        try:
            client = _make_client(conf)
            ok, msg = client.ping()
            if ok:
                mgr.register(conf['id'], client)
                logging.getLogger('harmony').info(f"Cluster chargé: {conf['name']} ({msg})")
            else:
                logging.getLogger('harmony').warning(f"Cluster {conf['name']}: {msg}")
        except Exception as e:
            logging.getLogger('harmony').warning(f"Cluster {conf['id']} non disponible: {e}")
