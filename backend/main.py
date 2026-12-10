#!/usr/bin/env python3
"""
Harmony — serveur de développement. En production : `gunicorn run:app`.
"""

import logging
import os

from harmony.settings import is_dev
from run import app

if __name__ == '__main__':
    # Mode développement (secrets par défaut) : pas d'exposition réseau d'office
    host = os.environ.get('HARMONY_HOST', '127.0.0.1' if is_dev() else '0.0.0.0')
    port = int(os.environ.get('HARMONY_PORT', '5000'))
    debug = os.environ.get('HARMONY_DEBUG', '').lower() in ('1', 'true')

    logging.getLogger('harmony').info(f'Harmony démarré sur {host}:{port}')
    app.run(host=host, port=port, debug=debug)
