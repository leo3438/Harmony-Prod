# -*- coding: utf-8 -*-
"""Disponibilité : ce qui est mesuré, et ce qu'on ne sait pas."""

import pytest

from harmony import availability, db
from harmony.proxmox import manager as mgr

CID = 'c-sla'
MIN, DAY = 60, 86400
T0 = 1_800_000_000.0


class Pve:
    def __init__(self):
        self.status, self.node, self.error = 'running', 'online', None

    def cluster_resources(self, kind=None):
        if self.error:
            raise self.error
        return [{'type': 'node', 'node': 'n1', 'status': self.node},
                {'type': 'qemu', 'vmid': 7, 'name': 'web', 'node': 'n1', 'status': self.status},
                {'type': 'qemu', 'vmid': 9, 'name': 'modele', 'node': 'n1', 'status': 'stopped', 'template': 1},
                {'type': 'storage', 'storage': 'local'}]


@pytest.fixture()
def pve(client):
    pve = Pve()
    pve.now = T0
    mgr.register(CID, pve)

    def run(minutes, **state):
        """Laisse passer du temps dans cet état."""
        vars(pve).update(state)
        for _ in range(minutes):
            availability.measure_once(pve.now)
            pve.now += MIN
    pve.run = run
    pve.summary = lambda days=30: next(iter(availability.summary(CID, days, pve.now)), None)
    yield pve
    mgr.unregister(CID)
    db.purge_availability(float('inf'))


def rows():
    return db.load_availability(CID, 0)


def test_always_running(pve):
    pve.run(61)
    s = pve.summary()
    assert (s['vm_name'], s['vmid'], s['uptime_pct'], s['downtime_min'], s['incidents']) == ('web', 7, 100, 0, 0)
    assert s['measured_min'] == 60 and not s['always_down'] and s['last_down'] is None
    assert len(rows()) == 1  # une ligne par période, pas par minute ; modèle ignoré


def test_outage_is_measured(pve):
    pve.run(60)
    pve.run(30, status='stopped')
    pve.run(31, status='running')
    s = pve.summary()
    assert (s['uptime_pct'], s['downtime_min'], s['incidents'], s['measured_min']) == (75, 30, 1, 120)
    assert s['last_down'] == '2027-01-15T09:00:00+00:00'


def test_ongoing_outage_counts(pve):
    pve.run(60)
    pve.run(61, status='stopped')
    assert pve.summary()['uptime_pct'] == 50 and pve.summary()['incidents'] == 1


def test_short_outage_is_not_rounded_to_100(pve):
    db.record_availability(CID, [(7, 'web', True)], T0, 10 * DAY)
    db.record_availability(CID, [(7, 'web', False)], T0 + 5 * DAY, 10 * DAY)
    db.record_availability(CID, [(7, 'web', True)], T0 + 5 * DAY + 1, 10 * DAY)
    pve.now = T0 + 5 * DAY + 1
    assert pve.summary()['uptime_pct'] == 99.99 and pve.summary()['downtime_min'] == 1


@pytest.mark.parametrize('blackout', ['harmony', 'cluster'])
def test_unknown_time_is_not_counted(pve, blackout):
    pve.run(31)
    if blackout == 'harmony':
        pve.now += 600 * MIN
    else:
        pve.run(600, error=RuntimeError('injoignable'))
    pve.run(31, error=None)
    s = pve.summary()
    assert (s['uptime_pct'], s['measured_min'], s['incidents']) == (100, 60, 0)


def test_one_missed_answer_does_not_interrupt(pve):
    pve.run(10)
    pve.run(1, error=RuntimeError('x'))
    pve.run(10, error=None)
    assert len(rows()) == 1


def test_stopped_before_and_after_a_gap_is_one_incident(pve):
    pve.run(5)
    pve.run(5, status='stopped')
    pve.now += DAY
    pve.run(5)
    assert pve.summary()['incidents'] == 1


def test_offline_node_is_an_outage_but_unknown_state_is_not(pve):
    pve.run(11)
    pve.run(10, status='unknown')
    assert pve.summary()['downtime_min'] == 0
    pve.run(10, node='offline')
    assert pve.summary()['downtime_min'] > 0


def test_never_started(pve):
    pve.run(10, status='stopped')
    s = pve.summary()
    assert s['always_down'] and s['incidents'] == 0 and s['uptime_pct'] == 0


def test_only_the_period_asked(pve):
    pve.run(10, status='stopped')
    pve.now += 10 * DAY
    pve.run(11, status='running')
    assert pve.summary(7)['uptime_pct'] == 100 and not pve.summary(7)['always_down']
    assert pve.summary(30)['uptime_pct'] < 100


def test_clock_going_back_does_not_subtract(pve):
    pve.run(10)
    pve.now -= 2 * MIN
    pve.run(10)
    assert all(r['ended'] >= r['started'] for r in rows()) and len(rows()) == 1


def test_one_cluster_does_not_stop_the_others(pve):
    class Broken:
        def cluster_resources(self, kind=None):
            raise RuntimeError('x')
    mgr.register('a-casse', Broken())
    mgr.register('docker', object())
    try:
        pve.run(2)
        assert pve.summary()
    finally:
        mgr.unregister('a-casse')
        mgr.unregister('docker')


def test_purge(pve):
    pve.run(5)
    db.purge_availability(T0 - 1)
    assert rows()
    db.purge_availability(T0 + DAY)
    assert rows() == []


@pytest.mark.parametrize('days,code', [('7', 200), ('0', 400), ('91', 400), ('x', 400)])
def test_api(client, days, code):
    assert client.get(f'/api/sla?days={days}').status_code == code


def test_availability_cannot_be_declared(client):
    assert client.post('/api/sla/events', json={'cluster_id': 'c', 'vmid': 1, 'event': 'up'}).status_code in (404, 405)
