"""La chronologie raconte les actions du journal d'audit en français, sans requête brute."""

import pytest

from harmony import db

CID = 'c1'


def entry(method, path, status=200, body='', username='admin', ts='2026-12-15 10:00:00'):
    return {'id': 1, 'ts': ts, 'method': method, 'path': path, 'status': status,
            'body_summary': body, 'username': username}


@pytest.fixture
def journal(monkeypatch):
    lines = []
    monkeypatch.setattr(db, 'load_audit_log', lambda **_: lines)
    monkeypatch.setattr(db, 'load_all_clusters', lambda: [{'id': CID, 'name': 'Montpellier'}])
    return lines


def events(client, query=''):
    return client.get(f'/api/timeline/{query}').get_json()


@pytest.mark.parametrize('method,path,body,kind,title', [
    ('POST', f'/api/clusters/{CID}/vms/qemu/101/action', '{"action": "start", "node": "pve1"}',
     'vm_action', 'Démarrage de la machine 101'),
    ('POST', f'/api/clusters/{CID}/vms/lxc/105/action', '{"action": "shutdown"}', 'vm_action', 'Arrêt de la machine 105'),
    ('POST', f'/api/clusters/{CID}/vms/bulk-action', '{"action": "reboot"}', 'vm_action', 'Redémarrage de plusieurs machines'),
    ('POST', f'/api/clusters/{CID}/provision', '', 'vm_action', "Création d'une machine"),
    ('PUT', f'/api/clusters/{CID}/vms/qemu/101/disks/scsi0/resize', '', 'vm_action',
     'Agrandissement du disque scsi0 de la machine 101'),
    ('POST', f'/api/clusters/{CID}/vms/qemu/101/migrate', '', 'migration', 'Migration de la machine 101'),
    ('POST', '/api/cross-migrations', '', 'migration', 'Migration entre hyperviseurs'),
    ('POST', f'/api/clusters/{CID}/vms/qemu/101/snapshots', '', 'snapshot', 'Snapshot de la machine 101'),
    ('POST', f'/api/clusters/{CID}/vms/qemu/101/snapshots/avant-maj/rollback', '', 'snapshot',
     'Retour au snapshot avant-maj de la machine 101'),
    ('DELETE', f'/api/clusters/{CID}/vms/qemu/101/snapshots/avant-maj', '', 'snapshot',
     'Suppression du snapshot avant-maj de la machine 101'),
    ('POST', f'/api/clusters/{CID}/vms/qemu/101/backups', '', 'backup', 'Sauvegarde de la machine 101'),
    ('POST', f'/api/clusters/{CID}/nodes/pve2/maintenance/start', '', 'maintenance', 'Début de maintenance de pve2'),
    ('POST', f'/api/clusters/{CID}/nodes/pve2/maintenance/s1/end', '', 'maintenance', 'Fin de maintenance de pve2'),
])
def test_each_action_is_told_in_french(client, journal, method, path, body, kind, title):
    journal.append(entry(method, path, body=body))
    event, = events(client)
    assert (event['type'], event['title'], event['severity']) == (kind, title, 'success')
    assert event['description'] == 'par admin'


def test_the_event_names_the_cluster_node_and_machine(client, journal):
    journal.append(entry('POST', f'/api/clusters/{CID}/vms/qemu/101/action', body='{"action": "start", "node": "pve1"}'))
    event, = events(client)
    assert (event['cluster_id'], event['cluster_name'], event['node'], event['vmid']) == (CID, 'Montpellier', 'pve1', '101')
    assert event['ts'] == '2026-12-15T10:00:00Z'


def test_a_failure_says_so(client, journal):
    journal.append(entry('POST', f'/api/clusters/{CID}/vms/qemu/101/backups', status=502))
    event, = events(client)
    assert event['severity'] == 'error' and event['description'] == 'par admin, échec (code 502)'


def test_requests_that_are_not_events_stay_in_the_audit_log(client, journal):
    journal.extend([
        entry('POST', '/api/auth/login'),
        entry('POST', '/api/auth/logout'),
        entry('PUT', '/api/settings/theme'),
        entry('SSH', 'pve1'),
    ])
    assert events(client) == []


def test_an_unknown_action_is_not_shown_raw(client, journal):
    journal.append(entry('POST', f'/api/clusters/{CID}/vms/qemu/101/action', body='{"action": "***"}'))
    event, = events(client)
    assert event['title'] == 'Action de la machine 101'


def test_filters_by_cluster_and_date(client, journal):
    journal.extend([
        entry('POST', f'/api/clusters/{CID}/vms/qemu/1/backups', ts='2026-12-15 10:00:00'),
        entry('POST', '/api/clusters/autre/vms/qemu/2/backups', ts='2026-12-15 10:00:00'),
        entry('POST', f'/api/clusters/{CID}/vms/qemu/3/backups', ts='2026-12-01 10:00:00'),
    ])
    assert [e['vmid'] for e in events(client, f'?cluster_id={CID}')] == ['1', '3']
    assert [e['vmid'] for e in events(client, '?since=2026-12-10T00:00:00.000Z')] == ['1', '2']
