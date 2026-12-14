"""docker-compose.coolify.yml doit rester aligné sur docker-compose.yml."""

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def _load(name):
    return yaml.safe_load((ROOT / name).read_text(encoding='utf-8'))['services']


def _env_names(service):
    return {line.split('=', 1)[0] for line in service.get('environment', [])}


def test_coolify_publishes_no_port():
    # Un port publié contournerait Traefik, et l'adresse des visiteurs serait falsifiable
    for service in _load('docker-compose.coolify.yml').values():
        assert 'ports' not in service


def test_same_services_and_settings():
    local, coolify = _load('docker-compose.yml'), _load('docker-compose.coolify.yml')
    assert set(local) == set(coolify)
    # CORS_ORIGINS ne sert qu'en local (autre port que nginx)
    assert _env_names(local['backend']) - {'CORS_ORIGINS'} == _env_names(coolify['backend'])
    assert _env_names(local['frontend']) == _env_names(coolify['frontend'])
    for name in local:
        for key in ('cap_drop', 'security_opt', 'build'):
            assert local[name][key] == coolify[name][key], (name, key)
    assert local['backend']['volumes'] == coolify['backend']['volumes']


def test_secret_key_is_required():
    # Coolify bloque le déploiement tant qu'une variable en :? est vide
    env = _load('docker-compose.coolify.yml')['backend']['environment']
    assert 'HARMONY_SECRET_KEY=${SECRET_KEY:?}' in env
