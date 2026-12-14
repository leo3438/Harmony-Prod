# -*- coding: utf-8 -*-
"""
Harmony — Plugin Marketplace registry.
Charge les manifestes depuis plugins/manifests/*.json
et gère l'état enabled/disabled depuis la DB.

Conserve aussi l'ancien registre hyperviseur (get_plugins / check_plugin)
pour compatibilité avec les routes existantes.
"""
import importlib
import json
import os
import glob
import logging
from typing import List, Dict, Optional

logger = logging.getLogger('harmony.marketplace')

MANIFESTS_DIR = os.path.join(os.path.dirname(__file__), 'manifests')

# ── Ancien registre hyperviseur (rétrocompatibilité) ──────────────────────────

PLUGIN_REGISTRY: List[Dict] = [
    {
        'id':          'vmware',
        'name':        'VMware vSphere/ESXi',
        'description': 'Connexion et gestion des hyperviseurs VMware vSphere, ESXi et vCenter.',
        'module':      'harmony.plugins.vmware',
        'package':     'requests',
        'status':      '?',
    },
    {
        'id':          'libvirt',
        'name':        'KVM/libvirt',
        'description': 'Gestion des VMs KVM via libvirt (connexion SSH ou locale).',
        'module':      'harmony.plugins.libvirt_plugin',
        'package':     'paramiko',
        'status':      '?',
    },
    {
        'id':          'xcpng',
        'name':        'XCP-ng/XenServer',
        'description': "Support XCP-ng et XenServer via l'API XAPI.",
        'module':      'harmony.plugins.xcpng',
        'package':     'requests',
        'status':      '?',
    },
    {
        'id':          'hyperv',
        'name':        'Hyper-V',
        'description': 'Gestion des VMs Hyper-V via WinRM/PowerShell.',
        'module':      'harmony.plugins.hyperv',
        'package':     'pywinrm',
        'status':      '?',
    },
    {
        'id':          'docker',
        'name':        'Docker',
        'description': "Gestion des conteneurs Docker via l'API Docker Engine.",
        'module':      'harmony.plugins.docker_plugin',
        'package':     'requests',
        'status':      '?',
    },
    {
        'id':          'aws',
        'name':        'AWS EC2',
        'description': "Gestion des instances Amazon EC2 via l'API AWS.",
        'module':      'harmony.plugins.aws_plugin',
        'package':     'boto3',
        'status':      '?',
    },
]


def get_plugins() -> List[Dict]:
    """
    Retourne la liste des plugins hyperviseur avec leur statut d'installation.
    Pour chaque plugin, tente d'importer le module et met à jour le status.
    """
    result = []
    for plugin in PLUGIN_REGISTRY:
        entry = dict(plugin)
        try:
            importlib.import_module(plugin['module'])
            entry['status'] = 'installed'
        except ImportError:
            entry['status'] = 'not_installed'
        except Exception as e:
            entry['status'] = 'error'
            entry['error'] = str(e)
        result.append(entry)
    return result


def check_plugin(plugin_id: str) -> Dict:
    """
    Vérifie en détail le statut d'un plugin hyperviseur :
    tente l'import et récupère les informations de version si disponibles.
    """
    plugin = get_plugin(plugin_id)
    if not plugin:
        return {'status': 'not_found', 'version_info': None}

    result = {
        'id':           plugin['id'],
        'name':         plugin['name'],
        'status':       plugin.get('status', '?'),
        'version_info': None,
    }

    if plugin.get('status') == 'installed':
        try:
            mod = importlib.import_module(plugin['module'])
            version = getattr(mod, '__version__', None) or getattr(mod, 'VERSION', None)
            result['version_info'] = str(version) if version else 'installed (version inconnue)'
        except Exception as e:
            result['status'] = 'error'
            result['error']  = str(e)
    else:
        result['version_info'] = f'Package requis: {plugin.get("package", "?")}'

    return result


# ── Nouveau système de plugins avec manifestes ────────────────────────────────

def _load_manifests() -> dict:
    """Charge tous les manifestes JSON depuis le dossier manifests/."""
    manifests = {}
    pattern = os.path.join(MANIFESTS_DIR, '*.json')
    for path in glob.glob(pattern):
        try:
            with open(path, 'r', encoding='utf-8') as f:
                m = json.load(f)
                if 'id' in m:
                    manifests[m['id']] = m
        except Exception as e:
            logger.warning(f'[marketplace] Erreur chargement {path}: {e}')
    return manifests


MASK = '***'


def masked_settings(manifest: dict, settings: dict) -> dict:
    """Réglages à envoyer au navigateur : un champ secret n'en sort jamais, seulement « *** »."""
    secret = {f['key'] for f in manifest.get('settings_schema', []) if f.get('type') == 'secret'}
    return {k: (MASK if k in secret and v else v) for k, v in settings.items()}


def list_plugins_with_state() -> list:
    """Retourne la liste des plugins avec leur état enabled/settings depuis DB."""
    manifests = _load_manifests()
    result = []
    for plugin_id, manifest in manifests.items():
        try:
            from harmony.db import get_plugin_state
            state = get_plugin_state(plugin_id)
        except Exception:
            state = {'enabled': False, 'settings': {}}

        # Vérifier si les dépendances Python sont présentes
        available = True
        missing_deps = []
        for dep in manifest.get('requires_python', []):
            pkg = dep.split('>=')[0].split('==')[0].strip()
            try:
                __import__(pkg.replace('-', '_'))
            except ImportError:
                available = False
                missing_deps.append(dep)

        result.append({
            **manifest,
            'enabled': bool(state.get('enabled', False)),
            'settings': masked_settings(manifest, state.get('settings', {})),
            'available': available,
            'missing_deps': missing_deps,
        })

    # Trier par catégorie puis nom
    result.sort(key=lambda x: (x.get('category', ''), x.get('name', '')))
    return result


def get_plugin(plugin_id: str) -> Optional[Dict]:
    """Retourne le manifest + état d'un plugin spécifique (cherche dans manifests et registre legacy)."""
    # Chercher dans les manifests JSON d'abord
    all_plugins = list_plugins_with_state()
    found = next((p for p in all_plugins if p['id'] == plugin_id), None)
    if found:
        return found
    # Fallback sur l'ancien registre hyperviseur
    for plugin in get_plugins():
        if plugin['id'] == plugin_id:
            return plugin
    return None
