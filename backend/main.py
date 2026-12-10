#!/usr/bin/env python3
"""
Harmony — entry point.
"""

import os
import logging
from harmony.app import create_app

logging.basicConfig(
    level=os.environ.get('HARMONY_LOG_LEVEL', 'INFO'),
    format='%(asctime)s [%(levelname)s] %(name)s: %(message)s',
)

app = create_app()

if __name__ == '__main__':
    host = os.environ.get('HARMONY_HOST', '0.0.0.0')
    port = int(os.environ.get('HARMONY_PORT', '5000'))
    debug = os.environ.get('HARMONY_DEBUG', '').lower() in ('1', 'true')

    logging.getLogger('harmony').info(f'Harmony démarré sur {host}:{port}')
    app.run(host=host, port=port, debug=debug)
