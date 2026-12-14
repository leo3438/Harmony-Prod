"""Application Harmony. Production : `gunicorn run:app`. Développement : `python run.py`."""

import logging
import os
import sys

from harmony.app import create_app
from harmony.settings import ConfigError

logging.basicConfig(
    level=os.environ.get('HARMONY_LOG_LEVEL', 'INFO'),
    format='%(asctime)s [%(levelname)s] %(name)s: %(message)s',
)

# Code par lequel un processus gunicorn annonce qu'il ne pourra jamais démarrer.
# Avec un autre, gunicorn le relancerait en boucle.
BOOT_ERROR = 3

try:
    app = create_app()
except ConfigError as e:
    print(e, file=sys.stderr, flush=True)
    sys.exit(BOOT_ERROR)


if __name__ == '__main__':
    from harmony.settings import is_dev
    # Secrets par défaut en développement : pas d'exposition réseau d'office
    host = os.environ.get('HARMONY_HOST', '127.0.0.1' if is_dev() else '0.0.0.0')
    port = int(os.environ.get('HARMONY_PORT', '5000'))
    debug = os.environ.get('HARMONY_DEBUG', '').lower() in ('1', 'true')
    logging.getLogger('harmony').info(f'Harmony démarré sur {host}:{port}')
    app.run(host=host, port=port, debug=debug)
