"""Réglages de gunicorn, lus automatiquement au lancement de `gunicorn run:app`."""

import os

bind = f"{os.environ.get('HARMONY_HOST', '0.0.0.0')}:{os.environ.get('HARMONY_PORT', '5000')}"

# Un seul processus, obligatoirement : les tâches planifiées tournent dedans et
# des états y sont en mémoire. À deux, chaque action planifiée partirait deux fois.
workers = 1

# Chaque WebSocket ouvert (terminal, console, métriques) occupe un fil
worker_class = 'gthread'
threads = 100

# Sans quoi un terminal ouvert retarderait l'arrêt
graceful_timeout = 5
