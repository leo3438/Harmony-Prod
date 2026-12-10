"""Harmony — gestionnaire multi-cluster Proxmox VE"""
__version__ = '0.1.0'

import os as _os

# Compatibilité : accepte encore les variables ARMONY_* (ancien nom du projet)
for _k, _v in list(_os.environ.items()):
    if _k.startswith('ARMONY_'):
        _os.environ.setdefault('H' + _k, _v)
