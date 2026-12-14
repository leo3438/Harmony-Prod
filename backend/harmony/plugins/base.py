# -*- coding: utf-8 -*-
"""
Harmony — interface commune à tous les hyperviseurs/providers.
"""

from abc import ABC, abstractmethod
from urllib.parse import quote
from typing import Any



def path_part(value) -> str:
    """Un identifiant placé dans une adresse d'API : « / », « ? » ou « .. » n'en sortent pas."""
    text = str(value)
    if text in ('', '.', '..'):
        raise ValueError(f'Identifiant invalide : {text!r}')
    return quote(text, safe='')


class BaseHypervisorClient(ABC):
    """Interface commune à tous les hyperviseurs/providers."""

    @abstractmethod
    def ping(self) -> tuple[bool, str]:
        """Vérifie la connectivité. Retourne (ok, message)."""

    @abstractmethod
    def nodes(self) -> list[dict]:
        """Liste les nœuds/hosts. Chaque dict doit avoir: id, name, status, cpu, maxcpu, mem, maxmem."""

    @abstractmethod
    def vms(self) -> list[dict]:
        """Liste toutes les VMs. Chaque dict doit avoir: vmid, name, status, cpu, mem, maxmem, node, type."""

    @abstractmethod
    def vm_action(self, node: str, vm_type: str, vmid: Any, action: str) -> dict:
        """Exécute une action sur une VM: start, stop, reboot, shutdown."""

    @abstractmethod
    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut actuel d'une VM: {status, cpu, mem, maxmem, uptime}."""

    # Méthodes optionnelles avec implémentation par défaut
    def get_type(self) -> str:
        return 'generic'

    def get_metrics(self) -> dict:
        """Retourne des métriques agrégées pour Prometheus. Peut être surchargé."""
        return {}
