# -*- coding: utf-8 -*-
"""
Harmony — limite des tentatives de connexion.

Les échecs sont comptés en mémoire (un seul processus, voir gunicorn.conf.py),
sur une fenêtre glissante. La limite par compte, toutes adresses confondues, est
haute : plus basse, n'importe qui pourrait bloquer l'admin en se trompant exprès.
"""

import ipaddress
import math
import os
import threading
import time
from collections import deque

from flask import request

WINDOW = 15 * 60
PER_ADDRESS_AND_ACCOUNT = 5
PER_ADDRESS = 20
PER_ACCOUNT = 50


def client_ip() -> str:
    """
    Adresse du visiteur. Derrière nginx (HARMONY_TRUST_PROXY), c'est l'en-tête qui
    la donne ; ailleurs on l'ignore, car n'importe qui peut l'écrire.
    """
    if os.environ.get('HARMONY_TRUST_PROXY', '').strip().lower() in ('1', 'true'):
        return request.headers.get('X-Real-IP') or request.remote_addr or ''
    return request.remote_addr or ''


def _network(ip: str) -> str:
    """En IPv6, un seul visiteur dispose de tout un /64."""
    try:
        if ipaddress.ip_address(ip).version == 6:
            return str(ipaddress.ip_network(f'{ip}/64', strict=False))
    except ValueError:
        pass
    return ip


class Throttle:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = threading.Lock()
        self._failures = {}

    @staticmethod
    def _limits(ip: str, account: str) -> dict:
        # Un annuaire ignore les majuscules : « Admin » et « admin » sont le même compte
        net, account = _network(ip), account.lower()
        return {('both', net, account): PER_ADDRESS_AND_ACCOUNT,
                ('ip', net): PER_ADDRESS,
                ('account', account): PER_ACCOUNT}

    def _clean(self, now: float):
        for key, times in list(self._failures.items()):
            while times and times[0] <= now - WINDOW:
                times.popleft()
            if not times:
                del self._failures[key]

    def start(self, ip: str, account: str) -> int:
        """
        Réserve une tentative, comptée comme un échec jusqu'à `forgive` ou `succeed` :
        des essais lancés en parallèle ne passent donc pas tous. Retourne 0, ou les
        secondes à attendre si c'est bloqué.
        """
        with self._lock:
            now = self._clock()
            self._clean(now)
            limits = self._limits(ip, account)
            wait = max((self._failures[k][-n] + WINDOW - now for k, n in limits.items()
                        if len(self._failures.get(k, ())) >= n), default=0)
            if wait > 0:
                return math.ceil(wait)
            for key in limits:
                self._failures.setdefault(key, deque()).append(now)
            return 0

    def forgive(self, ip: str, account: str):
        """La tentative réservée n'était pas un échec."""
        with self._lock:
            for key in self._limits(ip, account):
                if self._failures.get(key):
                    self._failures[key].pop()

    def succeed(self, ip: str, account: str):
        """Connexion réussie : cette adresse repart de zéro sur ce compte."""
        self.forgive(ip, account)
        with self._lock:
            self._failures.pop(('both', _network(ip), account.lower()), None)

    def reset(self):
        with self._lock:
            self._failures.clear()


throttle = Throttle()
