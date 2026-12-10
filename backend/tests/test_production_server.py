# -*- coding: utf-8 -*-
"""Serveur de production (gunicorn)."""

import os
import runpy
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).parents[1]


def test_single_process():
    """Plusieurs processus lanceraient plusieurs fois chaque action planifiée."""
    config = runpy.run_path(str(BACKEND / 'gunicorn.conf.py'))
    assert config['workers'] == 1
    assert config['worker_class'] == 'gthread' and config['threads'] > 10


def test_bad_config_stops_gunicorn(tmp_path):
    """Un mauvais réglage arrête gunicorn au lieu de le relancer sans fin."""
    env = {**os.environ, 'HARMONY_SECRET_KEY': 'court', 'HARMONY_DATA_DIR': str(tmp_path),
           'HARMONY_HOST': '127.0.0.1', 'HARMONY_PORT': '0', 'PYTHONDONTWRITEBYTECODE': '1'}
    env.pop('HARMONY_DEV', None)
    result = subprocess.run([sys.executable, '-m', 'gunicorn', 'run:app'],
                            cwd=BACKEND, env=env, capture_output=True, text=True, timeout=30)
    assert result.returncode == 3
    assert result.stderr.count('Démarrage refusé') == 1
    assert 'Traceback' not in result.stderr.split('Démarrage refusé')[0]
