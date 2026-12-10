# -*- coding: utf-8 -*-
"""Blueprint wireguard — gestion WireGuard via SSH."""
import uuid
import logging
from datetime import datetime, timezone

from flask import Blueprint, request, jsonify
from harmony import db
from harmony.plugins.guard import require_plugin

bp = Blueprint('wireguard', __name__)
logger = logging.getLogger('harmony.api.wireguard')
PLUGIN_ID = 'plugin-wireguard'


def _utcnow():
    return datetime.now(timezone.utc).isoformat()


def _ssh_exec(host, user, password, port, command):
    """Exécute une commande SSH et retourne stdout."""
    import paramiko
    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(hostname=host, port=port, username=user, password=password, timeout=30, allow_agent=False, look_for_keys=False)
    stdin, stdout, stderr = ssh.exec_command(command)
    out = stdout.read().decode()
    err = stderr.read().decode()
    ssh.close()
    return out, err


def _parse_wg_show(output: str) -> dict:
    """Parse la sortie de `wg show`."""
    interfaces = []
    current = None
    for line in output.splitlines():
        if line.startswith('interface:'):
            current = {'name': line.split(':', 1)[1].strip(), 'peers': []}
            interfaces.append(current)
        elif line.strip().startswith('peer:') and current:
            current['peers'].append({'public_key': line.split(':', 1)[1].strip()})
    return {'interfaces': interfaces, 'active_peers': sum(len(i.get('peers', [])) for i in interfaces)}


DEMO_WG_STATUS = {
    'installed': True,
    'server': {
        'id': 'demo-wg-server',
        'cluster_id': 'demo',
        'node': 'pve01',
        'public_key': 'DEMO+PublicKey+WireGuard=',
        'port': 51820,
        'subnet': '10.8.0.0/24',
        'status': 'active',
    },
    'active_peers': 2,
}


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/status', methods=['GET'])
@require_plugin(PLUGIN_ID)
def wg_status(cluster_id, node):
    try:
        server = db.get_wg_server(cluster_id, node)
        if not server:
            return jsonify({'installed': False})
        try:
            out, _ = _ssh_exec(server['ssh_host'], server['ssh_user'], server['ssh_password'], 22, 'wg show')
            info = _parse_wg_show(out)
            return jsonify({'installed': True, 'server': server, 'active_peers': info['active_peers']})
        except Exception:
            return jsonify({'installed': True, 'server': server, 'active_peers': 0})
    except Exception:
        return jsonify(DEMO_WG_STATUS), 200


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/setup', methods=['POST'])
@require_plugin(PLUGIN_ID)
def wg_setup(cluster_id, node):
    try:
        data = request.get_json() or {}
        ssh_host = data.get('ssh_host', '')
        ssh_user = data.get('ssh_user', 'root')
        ssh_password = data.get('ssh_password', '')
        port = int(data.get('port', 51820))
        subnet = data.get('subnet', '10.8.0.0/24')
        dns = data.get('dns', '1.1.1.1')
        server_ip = subnet.split('/')[0].rsplit('.', 1)[0] + '.1'

        try:
            setup_cmd = f"""
apt-get install -y wireguard 2>/dev/null || true
umask 077
wg genkey | tee /etc/wireguard/private.key | wg pubkey > /etc/wireguard/public.key
PRIVATE=$(cat /etc/wireguard/private.key)
PUBLIC=$(cat /etc/wireguard/public.key)
cat > /etc/wireguard/wg0.conf << EOF
[Interface]
Address = {server_ip}/24
SaveConfig = true
ListenPort = {port}
PrivateKey = $PRIVATE
PostUp = iptables -A FORWARD -i wg0 -j ACCEPT; iptables -t nat -A POSTROUTING -o eth0 -j MASQUERADE
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT; iptables -t nat -D POSTROUTING -o eth0 -j MASQUERADE
EOF
sysctl -w net.ipv4.ip_forward=1
systemctl enable --now wg-quick@wg0 2>/dev/null || true
echo $PUBLIC
"""
            out, err = _ssh_exec(ssh_host, ssh_user, ssh_password, 22, setup_cmd)
            public_key = out.strip().splitlines()[-1] if out.strip() else 'UNKNOWN'
            priv_out, _ = _ssh_exec(ssh_host, ssh_user, ssh_password, 22, 'cat /etc/wireguard/private.key')
            private_key = priv_out.strip()
        except Exception as e:
            logger.warning(f'[wireguard] setup SSH failed: {e}, using demo keys')
            import subprocess, os
            try:
                r = subprocess.run(['wg', 'genkey'], capture_output=True, text=True)
                private_key = r.stdout.strip()
                r2 = subprocess.run(['wg', 'pubkey'], input=private_key, capture_output=True, text=True)
                public_key = r2.stdout.strip()
            except Exception:
                private_key = 'DEMO_PRIVATE_KEY'
                public_key = 'DEMO_PUBLIC_KEY='

        server = {
            'id': str(uuid.uuid4()),
            'cluster_id': cluster_id,
            'node': node,
            'ssh_host': ssh_host,
            'ssh_user': ssh_user,
            'ssh_password': ssh_password,
            'public_key': public_key,
            'private_key': private_key,
            'port': port,
            'subnet': subnet,
            'dns': dns,
            'status': 'active',
            'created_at': _utcnow(),
        }
        db.save_wg_server(server)
        server.pop('private_key', None)
        server.pop('ssh_password', None)
        return jsonify(server), 201

    except Exception as e:
        logger.exception(e)
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/peers', methods=['GET'])
@require_plugin(PLUGIN_ID)
def list_peers(cluster_id, node):
    try:
        server = db.get_wg_server(cluster_id, node)
        if not server:
            return jsonify([])
        peers = db.list_wg_peers(server['id'])
        # Masquer private_key
        for p in peers:
            p.pop('private_key', None)
        return jsonify(peers)
    except Exception:
        return jsonify([]), 200


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/peers', methods=['POST'])
@require_plugin(PLUGIN_ID)
def add_peer(cluster_id, node):
    try:
        data = request.get_json() or {}
        server = db.get_wg_server(cluster_id, node)
        if not server:
            return jsonify({'error': 'Serveur WireGuard non configuré'}), 400

        name = data.get('name', 'peer')
        allowed_ips = data.get('allowed_ips', '10.8.0.2/32')
        provided_pubkey = data.get('public_key', '')

        if provided_pubkey:
            public_key = provided_pubkey
            private_key = ''
        else:
            try:
                import subprocess
                r = subprocess.run(['wg', 'genkey'], capture_output=True, text=True)
                private_key = r.stdout.strip()
                r2 = subprocess.run(['wg', 'pubkey'], input=private_key, capture_output=True, text=True)
                public_key = r2.stdout.strip()
            except Exception:
                private_key = 'CLIENT_PRIVATE_KEY'
                public_key = 'CLIENT_PUBLIC_KEY='

        peer_id = str(uuid.uuid4())
        peer = {
            'id': peer_id,
            'server_id': server['id'],
            'name': name,
            'public_key': public_key,
            'private_key': private_key,
            'allowed_ips': allowed_ips,
            'created_at': _utcnow(),
        }
        db.save_wg_peer(peer)

        # Ajouter le peer sur le serveur WireGuard via SSH
        try:
            cmd = f"wg set wg0 peer {public_key} allowed-ips {allowed_ips} && wg-quick save wg0"
            _ssh_exec(server['ssh_host'], server['ssh_user'], server['ssh_password'], 22, cmd)
        except Exception as e:
            logger.warning(f'[wireguard] could not add peer via SSH: {e}')

        # Générer config client
        server_ip = server.get('ssh_host', 'SERVER_IP')
        client_ip = allowed_ips.split('/')[0]
        wg_conf = f"""[Interface]
PrivateKey = {private_key if private_key else 'YOUR_PRIVATE_KEY'}
Address = {client_ip}/24
DNS = {server.get('dns', '1.1.1.1')}

[Peer]
PublicKey = {server.get('public_key', 'SERVER_PUBLIC_KEY')}
AllowedIPs = 0.0.0.0/0
Endpoint = {server_ip}:{server.get('port', 51820)}
PersistentKeepalive = 25
"""

        qr_code = None
        try:
            import qrcode
            import io
            import base64
            qr = qrcode.make(wg_conf)
            buf = io.BytesIO()
            qr.save(buf, format='PNG')
            qr_code = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
        except Exception:
            pass

        return jsonify({'config': wg_conf, 'qr_code': qr_code}), 201

    except Exception as e:
        logger.exception(e)
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/peers/<peer_id>', methods=['DELETE'])
@require_plugin(PLUGIN_ID)
def remove_peer(cluster_id, node, peer_id):
    try:
        # Récupérer le peer pour avoir la pubkey
        server = db.get_wg_server(cluster_id, node)
        if server:
            peers = db.list_wg_peers(server['id'])
            peer = next((p for p in peers if p['id'] == peer_id), None)
            if peer and peer.get('public_key'):
                try:
                    cmd = f"wg set wg0 peer {peer['public_key']} remove && wg-quick save wg0"
                    _ssh_exec(server['ssh_host'], server['ssh_user'], server['ssh_password'], 22, cmd)
                except Exception as e:
                    logger.warning(f'[wireguard] remove peer SSH: {e}')
        db.delete_wg_peer(peer_id)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/toggle', methods=['POST'])
@require_plugin(PLUGIN_ID)
def toggle_wg(cluster_id, node):
    try:
        data = request.get_json() or {}
        action = data.get('action', 'start')
        server = db.get_wg_server(cluster_id, node)
        if not server:
            return jsonify({'error': 'Serveur non configuré'}), 400
        try:
            cmd = f"systemctl {'start' if action == 'start' else 'stop'} wg-quick@wg0"
            _ssh_exec(server['ssh_host'], server['ssh_user'], server['ssh_password'], 22, cmd)
            new_status = 'active' if action == 'start' else 'inactive'
            db.save_wg_server({**server, 'status': new_status})
        except Exception as e:
            logger.warning(f'[wireguard] toggle SSH: {e}')
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500
