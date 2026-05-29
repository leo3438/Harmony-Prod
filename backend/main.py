#!/usr/bin/env python3
"""
ArmonyProx — entry point.
"""

import os
import logging
from armony.app import create_app

logging.basicConfig(
    level=os.environ.get('ARMONY_LOG_LEVEL', 'INFO'),
    format='%(asctime)s [%(levelname)s] %(name)s: %(message)s',
)

app = create_app()

if __name__ == '__main__':
    host = os.environ.get('ARMONY_HOST', '0.0.0.0')
    port = int(os.environ.get('ARMONY_PORT', '5000'))
    debug = os.environ.get('ARMONY_DEBUG', '').lower() in ('1', 'true')

    logging.getLogger('armony').info(f'ArmonyProx démarré sur {host}:{port}')
    app.run(host=host, port=port, debug=debug)
