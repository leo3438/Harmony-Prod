#!/usr/bin/env python3
"""
Harmony — entry point.
"""

import os
import logging
from harmony.app import create_app
from harmony.settings import is_dev

logging.basicConfig(
    level=os.environ.get('HARMONY_LOG_LEVEL', 'INFO'),
    format='%(asctime)s [%(levelname)s] %(name)s: %(message)s',
)

app = create_app()

if __name__ == '__main__':
    # Mode développement (secrets par défaut) : pas d'exposition réseau d'office
    host = os.environ.get('HARMONY_HOST', '127.0.0.1' if is_dev() else '0.0.0.0')
    port = int(os.environ.get('HARMONY_PORT', '5000'))
    debug = os.environ.get('HARMONY_DEBUG', '').lower() in ('1', 'true')

    logging.getLogger('harmony').info(f'Harmony démarré sur {host}:{port}')
    app.run(host=host, port=port, debug=debug)
