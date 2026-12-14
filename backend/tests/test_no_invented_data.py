# -*- coding: utf-8 -*-
"""Sans réponse de Proxmox, Harmony affiche l'erreur ; avec une réponse, il affiche celle-ci."""

import json
from datetime import datetime

import pytest

from harmony import db
from harmony.proxmox import manager as mgr
from harmony.proxmox import ssh_exec as ssh

CID = 'c-test'
VM = {'type': 'qemu', 'vmid': 7, 'name': 'ma-vm', 'node': 'n1', 'status': 'running',
      'maxcpu': 2, 'maxmem': 4 * 1024 ** 3, 'maxdisk': 10 * 1024 ** 3}
CT = {'type': 'lxc', 'vmid': 8, 'name': 'mon-ct', 'node': 'n1', 'status': 'stopped',
      'maxcpu': 1, 'maxmem': 1024 ** 3, 'maxdisk': 5 * 1024 ** 3}
NODES = [{'type': 'node', 'node': 'n1', 'status': 'online'},
         {'type': 'node', 'node': 'n2', 'status': 'offline'}]


class Pve:
    """Proxmox de test : répond ce qu'on lui donne, échoue sinon."""
    host = '10.9.8.7'

    def __init__(self, **answers):
        self.answers = answers
        self.posts = []
        self.asked = []

    def get(self, path, params=None):
        self.asked.append(path)
        if path not in self.answers:
            raise RuntimeError(f'refusé : {path}')
        return self.answers[path]

    def post(self, path, data=None):
        self.posts.append(path)
        return 'UPID:x'

    def nodes(self):
        return NODES

    def node_status(self, node):
        return self.get(f'/nodes/{node}/status')

    def cluster_resources(self, kind=None):
        return [VM, CT] if kind == 'vm' else [VM, CT, *NODES]

    def vms(self):
        return [VM, CT]

    def cluster_status(self):
        return [{'type': 'node', 'name': 'n1', 'ip': '10.9.8.1'}, {'type': 'node', 'name': 'n2'}]


@pytest.fixture()
def pve():
    fake = Pve()
    mgr.register(CID, fake)
    yield fake
    mgr.unregister(CID)


@pytest.fixture()
def ssh_out(monkeypatch):
    """Règle ce que répondent les commandes SSH."""
    def set_output(out, err=''):
        from harmony.api import process_monitor, systemd_services
        calls = []

        def run(_cid, command, node=None, timeout=8):
            calls.append((command, node))
            if isinstance(out, Exception):
                raise out
            return out, err
        for module in (ssh, process_monitor, systemd_services):
            monkeypatch.setattr(module, 'ssh_exec', run)
        return calls
    return set_output


SSH_ROUTES = ['/api/ports/{c}/n1', '/api/processes/{c}/n1', '/api/systemd/{c}/n1',
              '/api/packages/{c}/n1', '/api/unix-users/{c}/n1', '/api/crons/{c}?node=n1']
PVE_ROUTES = ['/api/logs/aggregate?cluster_id={c}', '/api/hw-health?cluster_id={c}', '/api/patch/{c}',
              '/api/clusters/{c}/nodes/n1/health', '/api/clusters/{c}/nodes/n1/qemu/7/logs',
              '/api/clusters/{c}/costs', '/api/clusters/{c}/ipam',
              '/api/clusters/{c}/terraform/export', '/api/clusters/{c}/terraform/stats',
              '/api/clusters/{c}/vms/export-yaml', '/api/backup-calendar?cluster_id={c}',
              '/api/clusters/{c}/kubernetes/clusters/absent/nodes',
              '/api/clusters/{c}/kubernetes/clusters/absent/pods']


@pytest.mark.parametrize('route', SSH_ROUTES + PVE_ROUTES)
def test_absent_cluster_is_an_error(client, route):
    resp = client.get(route.format(c='absent'))
    assert resp.status_code == 404
    assert resp.get_json()['error']


@pytest.mark.parametrize('route', SSH_ROUTES)
def test_ssh_failure_is_reported(client, pve, ssh_out, route):
    ssh_out(RuntimeError('Authentication failed.'))
    resp = client.get(route.format(c=CID))
    assert resp.status_code == 502
    assert resp.get_json() == {'error': 'Authentication failed.'}


@pytest.mark.parametrize('route', SSH_ROUTES[:3] + SSH_ROUTES[3:5])
def test_command_error_is_not_an_empty_list(client, pve, ssh_out, route):
    ssh_out('', 'command not found')
    resp = client.get(route.format(c=CID))
    assert (resp.status_code, resp.get_json()) == (502, {'error': 'command not found'})


def test_silent_timeout_has_a_message(client, pve, ssh_out):
    ssh_out(TimeoutError())
    assert client.get(f'/api/ports/{CID}/n1').get_json()['error'] == 'Pas de réponse du serveur'


@pytest.mark.parametrize('route', [
    '/api/alert-rules', '/api/changes', '/api/cmdb', '/api/dr-plans', '/api/runbooks', '/api/sla',
    f'/api/config-drift/snapshots?cluster_id={CID}'])
def test_empty_base_gives_an_empty_list(client, route):
    assert client.get(route).get_json() == []


# ── SSH ─────────────────────────────────────────────────────────────────────

def test_command_never_runs_on_another_node(pve):
    assert ssh._node_ip(pve, 'n1') == '10.9.8.1'
    for node in ('n2', 'inconnu'):
        with pytest.raises(RuntimeError, match='inconnue'):
            ssh._node_ip(pve, node)


def test_kill_without_body_and_failure(client, pve, ssh_out):
    calls = ssh_out('EXIT:0\n')
    assert client.post(f'/api/processes/{CID}/n1/42/kill').status_code == 200
    assert calls == [('kill -TERM 42 2>&1; echo EXIT:$?', 'n1')]
    ssh_out('No such process\nEXIT:1\n')
    resp = client.post(f'/api/processes/{CID}/n1/42/kill')
    assert (resp.status_code, resp.get_json()['error']) == (502, 'No such process')


def test_service_action_failure(client, pve, ssh_out):
    ssh_out('Unit x not found.\nEXIT:5\n')
    resp = client.post(f'/api/systemd/{CID}/n1/x/action', json={'action': 'start'})
    assert (resp.status_code, resp.get_json()['error']) == (502, 'Unit x not found.')


@pytest.mark.parametrize('name', ['--now', 'a;reboot', 'a b', '$(id)'])
def test_service_name_cannot_inject(client, pve, ssh_out, name):
    calls = ssh_out('EXIT:0')
    assert client.post(f'/api/systemd/{CID}/n1/{name}/action', json={'action': 'stop'}).status_code == 400
    assert calls == []


def test_no_open_port_is_valid(client, pve, ssh_out):
    ssh_out('')
    assert client.get(f'/api/ports/{CID}/n1').get_json()['ports'] == []


def test_security_updates(client, pve, ssh_out):
    ssh_out('a\t1\tamd64\tnet\nb\t1\tamd64\tnet\n---SPLIT---\n'
            'a/stable-security 2 amd64 [upgradable from: 1]\nb/stable 2 amd64 [upgradable from: 1]\n')
    found = {p['name']: (p['upgrade'], p['security']) for p in client.get(f'/api/packages/{CID}/n1').get_json()}
    assert found == {'a': ('2', True), 'b': ('2', False)}


def test_locked_accounts(client, pve, ssh_out):
    ssh_out('root:x:0:0:root:/root:/bin/bash\nbob:x:1000:1000::/home/bob:/bin/bash\n'
            '---SPLIT---\nsudo:x:27:\n---SPLIT---\n---SPLIT---\nbob\n')
    users = {u['username']: u for u in client.get(f'/api/unix-users/{CID}/n1').get_json()}
    assert users['bob']['locked'] and not users['root']['locked']
    assert users['root']['sudo'] and not users['bob']['sudo']


def test_crons_come_from_the_nodes(client, pve, ssh_out):
    calls = ssh_out('root\t0 3 * * * /bin/x\n---SPLIT---\n')
    crons = client.get(f'/api/crons/{CID}').get_json()
    assert [(c['node'], c['command']) for c in crons] == [('n1', '/bin/x')]
    assert [node for _, node in calls] == ['n1']  # n2 est éteint


# ── Proxmox ─────────────────────────────────────────────────────────────────

def test_patches_come_from_proxmox(client, pve):
    pve.answers['/nodes/n1/apt/update'] = [
        {'Package': 'zlib', 'OldVersion': '1', 'Version': '2', 'Origin': 'Debian'}]
    n1, n2 = client.get(f'/api/patch/{CID}').get_json()['nodes']
    assert n1['packages'] == [{'package': 'zlib', 'current': '1', 'available': '2', 'origin': 'Debian'}]
    assert n1['error'] is None and n2['error'] == 'Nœud hors ligne'
    assert client.post(f'/api/patch/{CID}/n1/scan').get_json()['upid'] == 'UPID:x'


def test_unreadable_node_is_not_up_to_date(client, pve):
    assert 'refusé' in client.get(f'/api/patch/{CID}').get_json()['nodes'][0]['error']


def test_logs_failure(client, pve, ssh_out):
    ssh_out(RuntimeError('ssh'))
    resp = client.get(f'/api/logs/aggregate?cluster_id={CID}')
    assert resp.status_code == 502 and 'n1' in resp.get_json()['error']
    pve.answers['/nodes/n1/syslog'] = [{'n': 1, 't': 'Jun 02 10:00:00 n1 cron: hello'}]
    logs = client.get(f'/api/logs/aggregate?cluster_id={CID}').get_json()
    assert [entry['message'] for entry in logs] == ['cron: hello']


def test_vm_without_task_has_no_log(client, pve):
    pve.answers['/nodes/n1/tasks'] = []
    assert client.get(f'/api/clusters/{CID}/nodes/n1/qemu/7/logs').get_json()['logs'] == []


def test_hardware_unreadable(client, pve, ssh_out):
    ssh_out(RuntimeError('ssh refusé'))
    errors = [n['error'] for n in client.get(f'/api/hw-health?cluster_id={CID}').get_json()]
    assert errors == ['ssh refusé', 'Nœud hors ligne']


def test_node_health_says_what_is_missing(client, pve):
    pve.answers['/nodes/n1/status'] = {'cpu': 0.5}
    body = client.get(f'/api/clusters/{CID}/nodes/n1/health').get_json()
    assert body['status']['cpu'] == 0.5 and body['disks'] == [] and len(body['errors']) == 2
    assert client.get(f'/api/clusters/{CID}/nodes/n2/health').status_code == 502


def test_costs(client, pve):
    vm = client.get(f'/api/clusters/{CID}/costs').get_json()['vms'][0]
    assert vm['name'] == 'ma-vm'
    # 2 cœurs, 4 Go, 10 Go aux tarifs par défaut
    assert vm['cost'] == {'cpu_monthly': 7.2, 'ram_monthly': 5.76, 'disk_monthly': 0.5, 'total_monthly': 13.46}


def test_unreachable_cluster_is_listed_in_costs_and_search(client, monkeypatch):
    monkeypatch.setattr(db, 'load_all_clusters', lambda: [{'id': 'x', 'name': 'Éteint'}])
    for url in ('/api/costs/summary', '/api/search?q=vm'):
        assert client.get(url).get_json()['errors'] == ['Éteint : Cluster x non connecté']


def test_search(client, pve, monkeypatch):
    monkeypatch.setattr(db, 'load_all_clusters', lambda: [{'id': CID, 'name': 'A'}])
    results = client.get('/api/search?q=n').get_json()['results']
    assert [(r['type'], r['name']) for r in results] == [('vm', 'mon-ct'), ('node', 'n1'), ('node', 'n2')]


def test_ipam_matches_address_to_the_right_card(client, pve):
    pve.answers.update({
        '/nodes/n1/qemu/7/config': {'net0': 'virtio=AA:00,bridge=vmbr0', 'net1': 'virtio=AA:01,bridge=vmbr1'},
        '/nodes/n1/lxc/8/config': {'net0': 'name=eth0,bridge=vmbr0,hwaddr=BB:00,ip=10.0.0.8/24'},
        '/nodes/n1/qemu/7/agent/network-get-interfaces': {'result': [
            {'hardware-address': '00:00', 'ip-addresses': [{'ip-address-type': 'ipv4', 'ip-address': '127.0.0.1'}]},
            {'hardware-address': 'aa:01', 'ip-addresses': [{'ip-address-type': 'ipv4', 'ip-address': '10.0.0.7'}]}]},
    })
    body = client.get(f'/api/clusters/{CID}/ipam').get_json()
    assert [(i['iface'], i['mac'], i['ip']) for i in body['ips']] == [
        ('net0', 'AA:00', ''), ('net1', 'AA:01', '10.0.0.7'), ('net0', 'BB:00', '10.0.0.8')]


def test_exports_list_the_real_machines(client, pve):
    pve.vm_config = lambda node, kind, vmid: {'memory': 512}
    hcl = client.get(f'/api/clusters/{CID}/terraform/export').get_data(as_text=True)
    assert 'proxmox_vm_qemu" "ma_vm_7"' in hcl and 'proxmox_lxc" "mon_ct_8"' in hcl and pve.host in hcl
    fleet = client.get(f'/api/clusters/{CID}/vms/export-yaml').get_data(as_text=True)
    assert 'ma-vm' in fleet and 'mon-ct' in fleet
    stats = client.get(f'/api/clusters/{CID}/terraform/stats').get_json()
    assert (stats['vm_count'], stats['lxc_count'], stats['nodes']) == (1, 1, ['n1', 'n2'])


def test_yaml_import_creates_nothing_without_cluster(client):
    resp = client.post('/api/clusters/absent/vms/import-yaml', json={'yaml_content': 'vms: [{name: a}]'})
    assert resp.status_code == 404


def test_backup_calendar(client, pve):
    ts = int(datetime(2026, 5, 10, 12).timestamp())
    pve.answers['/nodes/n1/tasks'] = [
        {'starttime': ts, 'id': '7', 'status': 'OK'},
        {'starttime': ts, 'id': '8', 'status': 'job errors'},
        {'starttime': ts, 'id': '8', 'status': ''}]
    pve.answers['/cluster/backup'] = [
        {'id': 'b1', 'vmid': '7', 'next-run': ts}, {'id': 'b2', 'next-run': ts, 'enabled': 0}]
    body = client.get(f'/api/backup-calendar?cluster_id={CID}&month=2026-05').get_json()
    assert [(e['vm_name'], e['status'], e['date']) for e in body['executed']] == [
        ('ma-vm', 'success', '2026-05-10'), ('mon-ct', 'error', '2026-05-10')]
    assert [(e['vm_name'], e['policy_name']) for e in body['scheduled']] == [('ma-vm', 'b1')]
    assert client.get(f'/api/backup-calendar?cluster_id={CID}&month=2026-06').get_json()['scheduled'] == []
    assert client.get('/api/backup-calendar?month=xx').status_code == 400


def test_config_drift(client, pve):
    pve.answers['/nodes/n1/qemu/7/config'] = {'cores': 2, 'digest': 'a'}
    pve.answers['/nodes/n1/lxc/8/config'] = {'cores': 1, 'digest': 'a'}
    take = lambda: client.post('/api/config-drift/snapshots', json={'cluster_id': CID})
    assert take().get_json() == {'saved': 2, 'errors': []}
    # La base date les relevés à la seconde : on vieillit la référence
    with db.store._conn() as c:
        c.execute("UPDATE config_snapshots SET snapped_at='2020-01-01 00:00:00' WHERE cluster_id=?", (CID,))
        c.commit()
    pve.answers['/nodes/n1/qemu/7/config'] = {'cores': 4, 'digest': 'b'}
    pve.answers['/nodes/n1/lxc/8/config'] = {'cores': 1, 'digest': 'b'}
    assert client.get(f'/api/config-drift/{CID}/vms/7/diff').get_json()['drifted'] is True
    take()
    drift = {s['vm_name']: (s['has_drift'], json.loads(s['diff']))
             for s in client.get(f'/api/config-drift/snapshots?cluster_id={CID}').get_json()}
    assert drift == {'ma-vm': (True, {'cores': {'old': '2', 'new': '4'}}), 'mon-ct': (False, {})}
    for s in db.list_config_snapshots(CID, 7) + db.list_config_snapshots(CID, 8):
        db.delete_config_snapshot(s['id'])


# ── Maintenance ─────────────────────────────────────────────────────────────

def test_maintenance_needs_a_cluster_and_a_target(client, pve):
    url = '/api/clusters/{}/nodes/n1/maintenance/start'
    assert client.post(url.format('absent'), json={'target_nodes': ['n2']}).status_code == 404
    assert client.post(url.format(CID), json={'target_nodes': ['n1']}).status_code == 400


def test_maintenance_waits_for_the_real_result(client, pve):
    from harmony.api import maintenance
    asked = []
    pve.qemu_migrate = lambda *a: asked.append(a) or 'UPID:vm'
    pve.lxc_migrate = lambda *a: asked.append(a) or 'UPID:ct'
    pve.task_status = lambda _node, upid: {
        'status': 'stopped', 'exitstatus': 'OK' if upid == 'UPID:vm' else 'disque local'}
    db.save_maintenance_session({
        'id': 'm1', 'cluster_id': CID, 'node': 'n1', 'status': 'planned', 'target_nodes': '["n2"]',
        'vm_migrations': '[]', 'reason': '', 'created_at': '2026-01-01'})
    maintenance._do_migrations('m1', CID, 'n1', [VM, CT], ['n2'])
    # En marche : à chaud. Arrêté : sans redémarrage.
    assert asked == [('n1', 7, 'n2', True), ('n1', 8, 'n2', False)]
    body = client.get(f'/api/clusters/{CID}/nodes/n1/maintenance/m1/status').get_json()
    assert [m['status'] for m in body['vm_migrations']] == ['migrated', 'error']


# ── Intégrations ────────────────────────────────────────────────────────────

@pytest.fixture()
def plugins(monkeypatch):
    monkeypatch.setattr(db, 'is_plugin_enabled', lambda _: True)


def test_pfsense_not_configured(client, plugins):
    base = '/api/clusters/c/vms/qemu/1/pfsense'
    for path in ('status', 'interfaces', 'rules', 'dhcp', 'routes'):
        assert client.get(f'{base}/{path}').status_code == 502
    assert client.post(f'{base}/rules', json={}).status_code == 502
    assert client.delete(f'{base}/rules/1').status_code == 502


def test_pfsense_bad_password_is_not_kept(client, monkeypatch):
    from harmony.integrations.pfsense_client import PfSenseClient
    monkeypatch.setattr(PfSenseClient, 'test_connection', lambda _: (False, 'refusé'))
    resp = client.post('/api/clusters/c/vms/qemu/1/pfsense/connect', json={'host': 'h', 'password': 'p'})
    assert resp.get_json() == {'success': False, 'message': 'refusé', 'system_info': None}
    assert db.get_pfsense_connection('c-1') is None


def test_knowledge_base_without_zammad(client, plugins):
    assert client.post('/api/kb/sync').status_code == 503
    assert client.post('/api/kb/articles/generate/1').status_code == 503


def test_assistant(client, monkeypatch, pve):
    from harmony.integrations import kb_engine
    ask = lambda: client.post('/api/assistant/chat', json={'message': 'cpu ?'})
    assert ask().status_code == 503
    monkeypatch.setattr(db, 'get_kb_config', lambda: {'llm_provider': 'claude', 'claude_api_key': 'k'})
    prompts = []
    monkeypatch.setattr(kb_engine, '_generate_claude', lambda p, k: prompts.append(p) or 'Réponse')
    assert ask().get_json()['answer'] == 'Réponse'
    assert 'cpu ?' in prompts[0] and '1 clusters, 2 nœuds, 2 VMs' in prompts[0]
    monkeypatch.setattr(kb_engine, '_generate_claude', lambda p, k: '[Erreur Claude API: 401]')
    assert (ask().status_code, ask().get_json()['error']) == (502, 'Erreur Claude API: 401')


def test_kubernetes_and_wireguard_hide_their_secrets(client, plugins, monkeypatch):
    monkeypatch.setattr(db, 'load_k8s_clusters', lambda _: [{'id': 'k', 'token': 'SECRET', 'kubeconfig': 'SECRET'}])
    assert 'SECRET' not in client.get('/api/clusters/c/kubernetes/clusters').get_data(as_text=True)

    from harmony.api import wireguard
    monkeypatch.setattr(db, 'get_wg_server', lambda *_: {
        'id': 's', 'ssh_host': 'h', 'ssh_user': 'u', 'ssh_password': 'SECRET', 'private_key': 'SECRET'})

    def down(*_):
        raise RuntimeError('injoignable')
    monkeypatch.setattr(wireguard, '_ssh_exec', down)
    resp = client.get('/api/clusters/c/nodes/n/wireguard/status')
    assert 'SECRET' not in resp.get_data(as_text=True)
    assert resp.get_json()['active_peers'] is None and resp.get_json()['error'] == 'injoignable'


def test_screenshot_and_plugin_test_do_not_pretend(client):
    assert client.get('/api/clusters/c/nodes/n/qemu/1/screenshot').status_code == 501
    assert client.post('/api/plugins/inconnu/test').get_json()['success'] is False


def test_timeline_only_lists_the_audit_log(client, monkeypatch):
    monkeypatch.setattr(db, 'load_audit_log', lambda **_: [])
    assert client.get('/api/timeline/').get_json() == []
    monkeypatch.setattr(db, 'load_audit_log', lambda **_: [
        {'id': 1, 'ts': '2026-01-01', 'method': 'POST', 'path': '/x', 'status': 500}])
    event, = client.get('/api/timeline/?cluster_id=c').get_json()
    assert (event['severity'], event['cluster_id']) == ('error', None)


def test_addresses_of_one_machine(client, pve):
    pve.answers.update({
        '/nodes/n1/qemu/7/config': {'net0': 'virtio=AA:01,bridge=vmbr0'},
        '/nodes/n1/qemu/7/status/current': {'status': 'running'},
        '/nodes/n1/qemu/7/agent/network-get-interfaces': {'result': [
            {'hardware-address': 'aa:01', 'ip-addresses': [{'ip-address-type': 'ipv4', 'ip-address': '10.0.0.7'}]}]},
    })
    body = client.get(f'/api/clusters/{CID}/vms/qemu/7/addresses?node=n1').get_json()
    assert body == {'cards': [{'iface': 'net0', 'mac': 'AA:01', 'bridge': 'vmbr0', 'ip': '10.0.0.7'}]}
    assert client.get(f'/api/clusters/{CID}/vms/qemu/7/addresses').status_code == 400


def test_addresses_skip_the_agent_of_a_stopped_vm(client, pve):
    pve.answers.update({
        '/nodes/n1/qemu/7/config': {'net0': 'virtio=AA:01,bridge=vmbr0'},
        '/nodes/n1/qemu/7/status/current': {'status': 'stopped'},
    })
    body = client.get(f'/api/clusters/{CID}/vms/qemu/7/addresses?node=n1').get_json()
    assert body['cards'][0]['ip'] == ''
    assert '/nodes/n1/qemu/7/agent/network-get-interfaces' not in pve.asked
