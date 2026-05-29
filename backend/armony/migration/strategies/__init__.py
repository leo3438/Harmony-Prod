# -*- coding: utf-8 -*-
"""
ArmonyProx — registre des stratégies de migration inter-hyperviseur.
"""

import logging

log = logging.getLogger('armony.migration')

# Import conditionnel pour ne pas bloquer si un module tiers est absent
try:
    from .vmware_to_proxmox import run as vmware_proxmox
except Exception as e:
    log.warning(f'[migration] Stratégie vmware_to_proxmox non disponible: {e}')
    vmware_proxmox = None

try:
    from .kvm_to_proxmox import run as kvm_proxmox
except Exception as e:
    log.warning(f'[migration] Stratégie kvm_to_proxmox non disponible: {e}')
    kvm_proxmox = None

try:
    from .proxmox_to_kvm import run as proxmox_kvm
except Exception as e:
    log.warning(f'[migration] Stratégie proxmox_to_kvm non disponible: {e}')
    proxmox_kvm = None

try:
    from .xcpng_to_proxmox import run as xcpng_proxmox
except Exception as e:
    log.warning(f'[migration] Stratégie xcpng_to_proxmox non disponible: {e}')
    xcpng_proxmox = None

_REGISTRY = {}
for _name, _fn in [
    ('vmware_to_proxmox', vmware_proxmox),
    ('kvm_to_proxmox', kvm_proxmox),
    ('proxmox_to_kvm', proxmox_kvm),
    ('xcpng_to_proxmox', xcpng_proxmox),
]:
    if _fn is not None:
        _REGISTRY[_name] = _fn


def get_strategy(name: str):
    """Retourne la fonction de stratégie par son nom. Lève ValueError si inconnue."""
    if name not in _REGISTRY:
        raise ValueError(f'Stratégie inconnue ou non disponible: {name}. '
                         f'Disponibles: {list(_REGISTRY.keys())}')
    return _REGISTRY[name]


def available_strategies() -> list[str]:
    """Liste les stratégies disponibles."""
    return list(_REGISTRY.keys())
