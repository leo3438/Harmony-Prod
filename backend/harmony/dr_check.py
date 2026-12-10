# -*- coding: utf-8 -*-
"""
Harmony — contrôle d'un plan de reprise.

Vérifie que chaque machine du plan existe et qu'elle a une sauvegarde assez
récente pour son RPO. Ne restaure rien : seul un vrai essai prouve que la reprise
marche, et en combien de temps.
"""

import time
from datetime import datetime

from harmony import db
from harmony.api.backup_verify import list_backups
from harmony.proxmox import manager as mgr


def machine_names(plan: dict) -> list:
    return list(dict.fromkeys(n.strip() for n in plan['vm_names'].split(',') if n.strip()))


def _duration(minutes: float) -> str:
    minutes = int(minutes)
    if minutes < 60:
        return f'{minutes} min'
    if minutes < 48 * 60:
        return f'{minutes // 60} h' + (f' {minutes % 60:02d}' if minutes % 60 else '')
    return f'{minutes // 1440} jours'


class _Checker:
    def __init__(self):
        self.vms, self.unreachable, self._backups = [], [], {}
        names = {c['id']: c['name'] for c in db.load_all_clusters()}
        clients = mgr.all_clients()
        self.unreachable += [name for cid, name in names.items() if cid not in clients]
        for cid, client in clients.items():
            if not hasattr(client, 'cluster_resources'):
                continue
            try:
                resources = client.cluster_resources('vm')
            except Exception:
                self.unreachable.append(names.get(cid, cid))
                continue
            self.vms += [(cid, client, r) for r in resources]

    def _cluster_backups(self, cid, client):
        if cid not in self._backups:
            try:
                backups, errors = list_backups(client)
            except Exception as e:
                backups, errors = [], [str(e)]
            checked = db.load_backup_verifications(cid)
            for b in backups:
                if b['volid'] in checked:
                    b['status'] = checked[b['volid']]['status']
            self._backups[cid] = backups, errors
        return self._backups[cid]

    def check(self, name: str, rpo_minutes: int):
        """(ok, message)"""
        found = [v for v in self.vms
                 if name.lower() == (v[2].get('name') or '').lower() or name == str(v[2].get('vmid'))]
        if not found:
            note = f" (injoignable : {', '.join(self.unreachable)})" if self.unreachable else ''
            return False, f'Machine introuvable{note}'
        if len(found) > 1:
            return False, 'Plusieurs machines portent ce nom'
        cid, client, vm = found[0]
        backups, errors = self._cluster_backups(cid, client)
        mine = sorted((b for b in backups if b['vmid'] == vm['vmid'] and b['vm_type'] in (vm.get('type'), None)),
                      key=lambda b: b['created_at'], reverse=True)
        usable = [b for b in mine if b['status'] != 'corrupt']
        notes = ''
        if mine and mine[0]['status'] == 'corrupt':
            notes += ' ; la plus récente est corrompue'
        if errors:
            notes += f' ; stockage illisible ({errors[0]})'
        if not usable:
            return False, f'Aucune sauvegarde utilisable{notes}'
        age = (time.time() - datetime.fromisoformat(usable[0]['created_at']).timestamp()) / 60
        if age > rpo_minutes:
            return False, (f'Dernière sauvegarde il y a {_duration(age)}, '
                           f'pour un RPO de {_duration(rpo_minutes)}{notes}')
        return True, f'Sauvegarde il y a {_duration(max(age, 0))}{notes}'


def check(plan: dict) -> list:
    checker = _Checker()
    results = []
    for name in machine_names(plan):
        ok, message = checker.check(name, plan['rpo_minutes'])
        results.append({'vm': name, 'ok': ok, 'message': message})
    return results
