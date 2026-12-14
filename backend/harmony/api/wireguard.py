# -*- coding: utf-8 -*-
"""Blueprint wireguard — gestion WireGuard via SSH."""
import base64
import ipaddress
import re
import uuid
import logging
from datetime import datetime, timezone

from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.api.errors import message, report_errors
from harmony.api.fields import read_texts
from harmony.plugins.guard import require_plugin

bp = Blueprint('wireguard', __name__)
report_errors(bp)
logger = logging.getLogger('harmony.api.wireguard')
PLUGIN_ID = 'plugin-wireguard'


def _utcnow():
    return datetime.now(timezone.utc).isoformat()


def _generate_keys():
    """Paire de clés (privée, publique), comme `wg genkey` et `wg pubkey`."""
    key = X25519PrivateKey.generate()
    return (base64.b64encode(key.private_bytes_raw()).decode(),
            base64.b64encode(key.public_key().public_bytes_raw()).decode())


def _ssh_exec(host, user, password, port, command):
    """Exécute une commande SSH et rend (stdout, stderr) ; lève une erreur si elle échoue."""
    from harmony import trust
    with trust.ssh_client() as ssh:
        ssh.connect(hostname=host, port=port, username=user, password=password, timeout=30, allow_agent=False, look_for_keys=False)
        _, stdout, stderr = ssh.exec_command(command)
        out = stdout.read().decode()
        err = stderr.read().decode()
        code = stdout.channel.recv_exit_status()
    if code:
        raise RuntimeError(err.strip() or f'commande refusée par le serveur (code {code})')
    return out, err


def _on_server(server, command):
    return _ssh_exec(server['ssh_host'], server['ssh_user'], server['ssh_password'], 22, command)


def _valid_key(key) -> bool:
    return isinstance(key, str) and re.fullmatch(r'[A-Za-z0-9+/]{43}=', key) is not None


def _valid_networks(text) -> bool:
    """« 10.8.0.2/32, 10.9.0.0/24 » : ce texte finit dans une commande root."""
    try:
        return all(ipaddress.ip_network(part.strip(), strict=False) for part in text.split(','))
    except (ValueError, AttributeError):
        return False


def _inside(text: str, net) -> bool:
    """La première adresse de « 10.8.0.2/32, … » est-elle dans net ?"""
    first = ipaddress.ip_network(text.split(',')[0].strip(), strict=False)
    return first.version == net.version and first.subnet_of(net)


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


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/status', methods=['GET'])
@require_plugin(PLUGIN_ID)
def wg_status(cluster_id, node):
    server = db.get_wg_server(cluster_id, node)
    if not server:
        return jsonify({'installed': False})
    # Ni le mot de passe SSH ni la clé privée ne sortent du serveur
    public = {k: v for k, v in server.items() if k not in ('ssh_password', 'private_key')}
    try:
        out, _ = _on_server(server, 'wg show')
    except Exception as e:
        return jsonify({'installed': True, 'server': public, 'active_peers': None, 'error': message(e)})
    return jsonify({'installed': True, 'server': public,
                    'active_peers': _parse_wg_show(out)['active_peers']})


def _setup_script(address: str, port: int, peers: list) -> str:
    """Installe WireGuard et écrit wg0.conf. Garde la clé du serveur si elle existe déjà,
    pour que les clients configurés continuent de marcher, et réécrit leurs [Peer]."""
    peer_blocks = ''.join(f'\n[Peer]\nPublicKey = {p["public_key"]}\nAllowedIPs = {p["allowed_ips"]}\n'
                          for p in peers)
    return f"""set -e
command -v wg >/dev/null 2>&1 || apt-get install -y wireguard
umask 077
mkdir -p /etc/wireguard
[ -s /etc/wireguard/private.key ] || wg genkey > /etc/wireguard/private.key
wg pubkey < /etc/wireguard/private.key > /etc/wireguard/public.key
# Arrêté avant d'écrire : avec SaveConfig, l'arrêt réécrit wg0.conf
systemctl stop wg-quick@wg0 2>/dev/null || true
OUT=$(ip route show default | awk '{{print $5; exit}}')
PRIVATE=$(cat /etc/wireguard/private.key)
cat > /etc/wireguard/wg0.conf << EOF
[Interface]
Address = {address}
SaveConfig = true
ListenPort = {port}
PrivateKey = $PRIVATE
PostUp = iptables -A FORWARD -i wg0 -j ACCEPT; iptables -t nat -A POSTROUTING -o $OUT -j MASQUERADE
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT; iptables -t nat -D POSTROUTING -o $OUT -j MASQUERADE
{peer_blocks}EOF
sysctl -w net.ipv4.ip_forward=1 >/dev/null
systemctl enable wg-quick@wg0 >/dev/null 2>&1
systemctl restart wg-quick@wg0
cat /etc/wireguard/public.key
"""


def _read_setup(data: dict, existing):
    """Réglages vérifiés, ou ValueError. Un mot de passe vide garde l'ancien, pour le même compte."""
    texts = read_texts(data, ('ssh_host', 'ssh_user', 'ssh_password', 'subnet', 'dns'))
    host, user = texts['ssh_host'], texts['ssh_user'] or 'root'
    if not host:
        raise ValueError('Hôte SSH requis')
    password = texts['ssh_password']
    if not password and existing and (existing['ssh_host'], existing['ssh_user']) == (host, user):
        password = existing['ssh_password']
    port = data.get('port', 51820)
    if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
        raise ValueError('Port invalide (1 à 65535)')
    try:
        net = ipaddress.ip_network(texts['subnet'] or '10.8.0.0/24', strict=False)
    except ValueError:
        net = None
    if not net or net.version != 4 or net.prefixlen > 30:
        raise ValueError(f'Réseau invalide : {texts["subnet"]} (IPv4, /30 au plus petit)')
    dns = texts['dns'] or '1.1.1.1'
    try:
        dns = ', '.join(str(ipaddress.ip_address(part.strip())) for part in dns.split(','))
    except ValueError:
        raise ValueError(f'DNS invalide : {dns}')
    return {'ssh_host': host, 'ssh_user': user, 'ssh_password': password,
            'port': port, 'subnet': str(net), 'dns': dns}, net


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/setup', methods=['POST'])
@require_plugin(PLUGIN_ID)
def wg_setup(cluster_id, node):
    """Installe WireGuard, ou change la configuration du serveur déjà installé sur ce nœud."""
    existing = db.get_wg_server(cluster_id, node)
    try:
        settings, net = _read_setup(request.get_json(silent=True) or {}, existing)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    peers = db.list_wg_peers(existing['id']) if existing else []
    outside = [p['name'] for p in peers
               if not _inside(p['allowed_ips'], net)]
    if outside:
        return jsonify({'error': f'Clients hors du réseau {net} : {", ".join(outside)}. '
                                 'Les supprimer avant de changer de réseau'}), 400
    address = f'{next(net.hosts())}/{net.prefixlen}'
    try:
        out, err = _ssh_exec(settings['ssh_host'], settings['ssh_user'], settings['ssh_password'], 22,
                             _setup_script(address, settings['port'], peers))
        public_key = out.strip().splitlines()[-1] if out.strip() else ''
        if not _valid_key(public_key):
            raise RuntimeError(err.strip() or 'clé publique absente')
    except Exception as e:
        logger.warning(f'[wireguard] installation échouée : {e}')
        return jsonify({'error': f'Installation de WireGuard impossible : {message(e)}'}), 502

    server = {
        **(existing or {'id': str(uuid.uuid4()), 'created_at': _utcnow()}),
        **settings,
        'cluster_id': cluster_id, 'node': node,
        'public_key': public_key,
        'private_key': '',  # elle reste sur le serveur
        'status': 'active',
    }
    db.save_wg_server(server)
    public = {k: v for k, v in server.items() if k not in ('ssh_password', 'private_key')}
    return jsonify(public), 200 if existing else 201


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/peers', methods=['GET'])
@require_plugin(PLUGIN_ID)
def list_peers(cluster_id, node):
    server = db.get_wg_server(cluster_id, node)
    if not server:
        return jsonify([])
    peers = db.list_wg_peers(server['id'])
    for p in peers:
        p.pop('private_key', None)
    return jsonify(peers)


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/peers', methods=['POST'])
@require_plugin(PLUGIN_ID)
def add_peer(cluster_id, node):
    data = request.get_json() or {}
    server = db.get_wg_server(cluster_id, node)
    if not server:
        return jsonify({'error': 'Serveur WireGuard non configuré'}), 400

    allowed_ips = data.get('allowed_ips', '10.8.0.2/32')
    public_key, private_key = (data.get('public_key') or '').strip(), ''
    if not public_key:
        private_key, public_key = _generate_keys()
    elif not _valid_key(public_key):
        return jsonify({'error': 'Clé publique invalide'}), 400
    if not _valid_networks(allowed_ips):
        return jsonify({'error': f'Adresses invalides : {allowed_ips}'}), 400
    allowed_ips = allowed_ips.replace(' ', '')
    net = ipaddress.ip_network(server['subnet'], strict=False)
    if not _inside(allowed_ips, net):
        return jsonify({'error': f'La première adresse du client doit être dans le réseau {net}'}), 400

    # Le serveur d'abord : un client qu'il n'a pas accepté n'est pas enregistré
    _on_server(server, f'wg set wg0 peer {public_key} allowed-ips {allowed_ips} && wg-quick save wg0'
                       f' || {{ wg set wg0 peer {public_key} remove; exit 1; }}')
    db.save_wg_peer({
        'id': str(uuid.uuid4()),
        'server_id': server['id'],
        'name': data.get('name', 'peer'),
        'public_key': public_key,
        'private_key': private_key,
        'allowed_ips': allowed_ips,
        'created_at': _utcnow(),
    })

    # Générer config client
    server_ip = server.get('ssh_host', 'SERVER_IP')
    client_ip = allowed_ips.split('/')[0]
    wg_conf = f"""[Interface]
PrivateKey = {private_key if private_key else 'YOUR_PRIVATE_KEY'}
Address = {client_ip}/{net.prefixlen}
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


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/peers/<peer_id>', methods=['DELETE'])
@require_plugin(PLUGIN_ID)
def remove_peer(cluster_id, node, peer_id):
    server = db.get_wg_server(cluster_id, node)
    peers = db.list_wg_peers(server['id']) if server else []
    peer = next((p for p in peers if p['id'] == peer_id), None)
    if not peer:
        return jsonify({'error': 'Client WireGuard introuvable'}), 404
    # Le serveur d'abord : oublié ici mais pas là-bas, il garderait son accès au VPN
    _on_server(server, f"wg set wg0 peer {peer['public_key']} remove && wg-quick save wg0")
    db.delete_wg_peer(peer_id)
    return jsonify({'ok': True})


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/wireguard/toggle', methods=['POST'])
@require_plugin(PLUGIN_ID)
def toggle_wg(cluster_id, node):
    action = (request.get_json() or {}).get('action', 'start')
    if action not in ('start', 'stop'):
        return jsonify({'error': f'Action invalide : {action}'}), 400
    server = db.get_wg_server(cluster_id, node)
    if not server:
        return jsonify({'error': 'Serveur non configuré'}), 400
    _on_server(server, f'systemctl {action} wg-quick@wg0')
    db.save_wg_server({**server, 'status': 'active' if action == 'start' else 'inactive'})
    return jsonify({'ok': True})
