"""Harmony — application WSGI, pour gunicorn (voir gunicorn.conf.py)."""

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
