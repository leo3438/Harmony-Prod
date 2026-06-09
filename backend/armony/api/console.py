# -*- coding: utf-8 -*-
"""
ArmonyProx — API console VM/LXC.

POST /api/clusters/<id>/vms/<type>/<vmid>/console
     body: { node }
     Crée un ticket VNC et renvoie les URLs.

GET  /api/clusters/<id>/vms/<type>/<vmid>/novnc?node=
     Sert une page noVNC autonome (ne nécessite pas de PVEAuthCookie dans le browser).

WS   /api/clusters/<id>/vms/<type>/<vmid>/vncws?node=&ticket=&port=
     Proxy WebSocket bidirectionnel browser ↔ PVE vncwebsocket (init via init_vnc_proxy).

POST /api/clusters/<id>/vms/<type>/<vmid>/termproxy
     body: { node }
     Crée un ticket xterm pour le terminal série (QEMU) ou shell (LXC).
"""

import ssl as _ssl
import json
import logging
import threading
from urllib.parse import quote
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.console')
bp = Blueprint('console', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


def _validate_vm_type(vm_type):
    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400
    return None


# ── Page noVNC autonome ───────────────────────────────────────────────────────

def _build_novnc_html(cluster_id: str, vm_type: str, vmid: int,
                      node: str, ticket: str, port: int, base_url: str) -> str:
    """
    Génère une page HTML noVNC complète.
    Le noVNC se connecte au proxy WS de ce backend (/.../<vmid>/vncws).
    base_url : URL racine du backend, ex. http://localhost:5000
    """
    ws_url = (
        f'ws://{base_url.split("://", 1)[-1].rstrip("/")}/'
        f'api/clusters/{cluster_id}/vms/{vm_type}/{vmid}/vncws'
        f'?node={quote(node, safe="")}'
        f'&ticket={quote(ticket, safe="")}'
        f'&port={port}'
    )
    title = f'Console {vm_type}/{vmid} @ {node}'
    return f'''<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>{title}</title>
  <style>
    *{{margin:0;padding:0;box-sizing:border-box}}
    body{{background:#0f0f1a;overflow:hidden;font-family:sans-serif}}
    #screen{{width:100vw;height:100vh}}
    #status{{
      position:fixed;top:8px;left:50%;transform:translateX(-50%);
      background:rgba(15,15,26,.85);color:#a78bfa;padding:5px 16px;
      border-radius:14px;font-size:12px;z-index:100;pointer-events:none;
      border:1px solid rgba(167,139,250,.3);backdrop-filter:blur(4px)
    }}
    #status.err{{color:#f87171;border-color:rgba(248,113,113,.3)}}
    #toolbar{{
      position:fixed;top:8px;right:8px;z-index:110;display:flex;gap:6px;
      background:rgba(15,15,26,.85);padding:5px;border-radius:12px;
      border:1px solid rgba(167,139,250,.25);backdrop-filter:blur(4px);
      opacity:.35;transition:opacity .2s
    }}
    #toolbar:hover{{opacity:1}}
    #toolbar button{{
      background:rgba(99,102,241,.15);color:#c7d2fe;border:1px solid rgba(99,102,241,.3);
      border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;
      display:flex;align-items:center;gap:5px;transition:background .15s
    }}
    #toolbar button:hover{{background:rgba(99,102,241,.35);color:#fff}}
    #toast{{
      position:fixed;bottom:16px;left:50%;transform:translateX(-50%);
      background:rgba(15,15,26,.95);color:#e5e7eb;padding:8px 18px;
      border-radius:12px;font-size:12px;z-index:120;opacity:0;
      transition:opacity .25s;border:1px solid rgba(99,102,241,.3);pointer-events:none
    }}
    #toast.show{{opacity:1}}
    #toast.err{{color:#f87171;border-color:rgba(248,113,113,.4)}}
  </style>
</head>
<body>
  <div id="status">Connexion à la console…</div>
  <div id="toolbar">
    <button id="btnPaste" title="Coller le presse-papier local dans la VM (Ctrl+Shift+V)">📋 Coller</button>
    <button id="btnCad"   title="Envoyer Ctrl+Alt+Suppr">⎈ Ctrl+Alt+Del</button>
    <button id="btnFs"    title="Plein écran">⛶ Plein écran</button>
  </div>
  <div id="toast"></div>
  <div id="screen"></div>
  <script type="module">
    import RFB from 'https://cdn.jsdelivr.net/npm/@novnc/novnc@1.4.0/core/rfb.js';
    const status   = document.getElementById('status');
    const toastEl  = document.getElementById('toast');
    const wsUrl    = {json.dumps(ws_url)};
    const vncPassword = {json.dumps(ticket)};
    let rfb = null;
    let toastTimer = null;

    function toast(msg, isErr) {{
      toastEl.textContent = msg;
      toastEl.className = 'show' + (isErr ? ' err' : '');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {{ toastEl.className = ''; }}, 2600);
    }}

    // Coller : presse-papier LOCAL → VM (puis l'utilisateur fait Ctrl+V dans la VM)
    async function pasteToVM() {{
      if (!rfb) return;
      try {{
        const text = await navigator.clipboard.readText();
        if (!text) {{ toast('Presse-papier local vide'); return; }}
        rfb.clipboardPasteFrom(text);
        toast('Presse-papier envoyé à la VM — faites Ctrl+V dans la VM');
      }} catch(e) {{
        toast("Presse-papier inaccessible — autorisez l'accès (cadenas du navigateur)", true);
      }}
    }}

    console.log('[noVNC] wsUrl =', wsUrl);
    try {{
      rfb = new RFB(document.getElementById('screen'), wsUrl, {{ wsProtocols: [] }});
      rfb.scaleViewport    = true;
      rfb.resizeSession    = true;
      rfb.qualityLevel     = 8;
      rfb.compressionLevel = 2;
      rfb.focusOnClick     = true;
      rfb.addEventListener('connect', () => {{
        console.log('[noVNC] Connected!');
        status.style.display = 'none';
      }});
      rfb.addEventListener('disconnect', (e) => {{
        const reason = e.detail?.reason || '';
        console.warn('[noVNC] Disconnected — reason:', reason);
        status.style.display = '';
        status.className     = 'err';
        status.textContent   = 'Déconnecté' + (reason ? ' : ' + reason : '');
      }});
      rfb.addEventListener('credentialsrequired', () => {{
        rfb.sendCredentials({{ password: vncPassword }});
      }});
      // Copier : presse-papier de la VM → presse-papier LOCAL
      rfb.addEventListener('clipboard', (e) => {{
        const text = e.detail?.text || '';
        if (!text) return;
        navigator.clipboard.writeText(text)
          .then(() => toast('Presse-papier de la VM copié localement'))
          .catch(() => {{}});
      }});

      // Boutons
      document.getElementById('btnPaste').addEventListener('click', pasteToVM);
      document.getElementById('btnCad').addEventListener('click', () => {{ rfb.sendCtrlAltDel(); toast('Ctrl+Alt+Del envoyé'); }});
      document.getElementById('btnFs').addEventListener('click', () => {{
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(()=>{{}});
        else document.exitFullscreen().catch(()=>{{}});
      }});
      // Raccourci Ctrl+Shift+V → coller dans la VM
      window.addEventListener('keydown', (e) => {{
        if (e.ctrlKey && e.shiftKey && (e.key === 'V' || e.key === 'v')) {{ e.preventDefault(); pasteToVM(); }}
      }});
    }} catch(err) {{
      console.error('[noVNC] Init error:', err);
      status.className   = 'err';
      status.textContent = 'Erreur noVNC : ' + err.message;
    }}
  </script>
</body>
</html>'''


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/novnc', methods=['GET'])
def novnc_page(cluster_id, vm_type, vmid):
    """Sert la page noVNC — génère un ticket VNC frais à chaque appel."""
    client, err = _client(cluster_id)
    if err:
        return ('<html><body style="color:#f87171;background:#0f0f1a;'
                'font-family:sans-serif;padding:2rem">Cluster non connecté</body></html>', 404,
                {'Content-Type': 'text/html; charset=utf-8'})

    if vm_type not in ('qemu', 'lxc'):
        return 'vm_type invalide', 400

    node = request.args.get('node', '').strip()
    if not node:
        return 'Paramètre "node" requis', 400

    try:
        proxy  = client.vm_vncproxy(node, vm_type, vmid, websocket=True)
        ticket = proxy.get('ticket', '')
        port   = proxy.get('port', 5900)

        # base_url = racine du backend (ex. http://localhost:5000)
        base_url = request.host_url.rstrip('/')
        html = _build_novnc_html(cluster_id, vm_type, vmid, node, ticket, port, base_url)
        return html, 200, {'Content-Type': 'text/html; charset=utf-8'}
    except Exception as e:
        logger.warning(f'[console] novnc_page {cluster_id}/{vm_type}/{vmid}: {e}')
        return (f'<html><body style="color:#f87171;background:#0f0f1a;'
                f'font-family:sans-serif;padding:2rem">Erreur : {e}</body></html>',
                500, {'Content-Type': 'text/html; charset=utf-8'})


# ── Endpoints JSON existants ──────────────────────────────────────────────────

@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/console', methods=['POST'])
def create_console(cluster_id, vm_type, vmid):
    """Crée un ticket noVNC et renvoie les URLs."""
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    body = request.get_json(silent=True) or {}
    node = body.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    try:
        proxy  = client.vm_vncproxy(node, vm_type, vmid, websocket=True)
        ticket = proxy.get('ticket', '')
        port   = proxy.get('port', 5900)
        cert   = proxy.get('cert', '')

        # URL PVE native (nécessite PVEAuthCookie dans le browser)
        console_type = 'kvm' if vm_type == 'qemu' else 'lxc'
        base = f'https://{client.host}:{client.port}'
        pve_url = (
            f'{base}/?console={console_type}'
            f'&vmid={vmid}'
            f'&node={node}'
            f'&ticket={quote(ticket, safe="")}'
            f'&novnc=1'
            f'&resize=scale'
        )

        # URL noVNC autonome via notre backend (pas de PVEAuthCookie nécessaire)
        base_url = request.host_url.rstrip('/')
        novnc_url = (
            f'{base_url}/api/clusters/{cluster_id}/vms/{vm_type}/{vmid}/novnc'
            f'?node={quote(node, safe="")}'
        )

        return jsonify({
            'ticket':      ticket,
            'port':        port,
            'cert':        cert,
            'console_url': pve_url,
            'novnc_url':   novnc_url,
            'host':        client.host,
            'pve_port':    client.port,
            'node':        node,
            'vmid':        vmid,
            'vm_type':     vm_type,
        })
    except Exception as e:
        logger.warning(f'[console] create_console {cluster_id}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/nodes/<node>/qemu/<int:vmid>/screenshot', methods=['GET'])
def vm_screenshot(cluster_id, node, vmid):
    """Capture l'écran de la VM et retourne une data URL base64."""
    import base64
    client, err = _client(cluster_id)
    if err:
        placeholder = (
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        )
        return jsonify({'screenshot': f'data:image/png;base64,{placeholder}', 'demo': True})

    try:
        png_bytes = client.get_raw(f'/nodes/{node}/qemu/{vmid}/screenshot')
        if isinstance(png_bytes, bytes):
            b64 = base64.b64encode(png_bytes).decode()
            return jsonify({'screenshot': f'data:image/png;base64,{b64}', 'demo': False})
        else:
            raise ValueError('Réponse inattendue depuis PVE')
    except Exception as e:
        logger.warning(f'[console] vm_screenshot {cluster_id}/{node}/{vmid}: {e}')
        placeholder = (
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        )
        return jsonify({'screenshot': f'data:image/png;base64,{placeholder}', 'demo': True})


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/termproxy', methods=['POST'])
def create_termproxy(cluster_id, vm_type, vmid):
    """Crée un ticket terminal xterm."""
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    body = request.get_json(silent=True) or {}
    node = body.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    try:
        proxy  = client.vm_termproxy(node, vm_type, vmid)
        ticket = proxy.get('ticket', '')
        port   = proxy.get('port', 5900)

        base = f'https://{client.host}:{client.port}'
        url  = (
            f'{base}/?console=shell'
            f'&vmid={vmid}'
            f'&node={node}'
            f'&ticket={quote(ticket, safe="")}'
        )

        return jsonify({
            'ticket':      ticket,
            'port':        port,
            'console_url': url,
            'host':        client.host,
            'pve_port':    client.port,
        })
    except Exception as e:
        logger.warning(f'[console] create_termproxy {cluster_id}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Proxy WebSocket VNC (initialisé via init_vnc_proxy) ──────────────────────

def _proxy_vnc(ws_browser, pve_ws_url: str, pve_headers: list):
    """
    Proxy bidirectionnel entre le WebSocket browser (flask-sock) et
    le vncwebsocket PVE (websocket-client).
    """
    try:
        import websocket as wsc
    except ImportError:
        logger.error('[console] websocket-client manquant — pip install websocket-client')
        ws_browser.close()
        return

    stop = threading.Event()

    try:
        pve_sock = wsc.WebSocket(
            sslopt={'cert_reqs': _ssl.CERT_NONE},
            enable_multithread=True,
        )
        pve_sock.connect(
            pve_ws_url,
            header=pve_headers,
            subprotocols=['binary'],
        )
        logger.debug(f'[console] Connecté au vncwebsocket PVE: {pve_ws_url[:80]}…')
    except Exception as e:
        logger.warning(f'[console] Connexion PVE WS échouée ({type(e).__name__}): {e}')
        try:
            ws_browser.close()
        except Exception:
            pass
        return

    def _pve_to_browser():
        try:
            while not stop.is_set():
                opcode, data = pve_sock.recv_data()
                if not data:
                    break
                if isinstance(data, (bytearray, memoryview)):
                    data = bytes(data)
                ws_browser.send(data)
        except Exception as e:
            logger.debug(f'[console] PVE→browser ended: {e}')
        finally:
            stop.set()

    reader = threading.Thread(target=_pve_to_browser, daemon=True)
    reader.start()

    try:
        while not stop.is_set():
            data = ws_browser.receive()
            if data is None:
                break
            if isinstance(data, str):
                pve_sock.send(data)
            else:
                pve_sock.send_binary(data)
    except Exception as e:
        logger.debug(f'[console] browser→PVE ended: {e}')
    finally:
        stop.set()
        try:
            pve_sock.close()
        except Exception:
            pass


def init_vnc_proxy(app):
    """
    Attache le proxy WebSocket VNC à l'application Flask.
    Doit être appelé dans app.py après register_blueprints().
    """
    try:
        from flask_sock import Sock
    except ImportError:
        logger.warning('[console] flask-sock absent — proxy VNC WebSocket non enregistré')
        return

    try:
        import websocket  # noqa: F401 — vérifie que websocket-client est installé
    except ImportError:
        logger.warning('[console] websocket-client absent — proxy VNC WebSocket non enregistré (pip install websocket-client)')
        return

    sock = Sock(app)

    @sock.route('/api/clusters/<cluster_id>/vms/<vm_type>/<int:vmid>/vncws')
    def vnc_ws_proxy(ws, cluster_id, vm_type, vmid):
        """Proxy WebSocket bidirectionnel browser ↔ PVE vncwebsocket."""
        client = mgr.get(cluster_id)
        if not client:
            ws.close()
            return

        node   = request.args.get('node',   '').strip()
        ticket = request.args.get('ticket', '').strip()
        port   = request.args.get('port',   '5900').strip()

        if not node or not ticket:
            ws.close()
            return

        pve_ws_url = (
            f'wss://{client.host}:{client.port}'
            f'/api2/json/nodes/{node}/{vm_type}/{vmid}/vncwebsocket'
            f'?port={port}&vncticket={quote(ticket, safe="")}'
        )

        # Convertir les headers dict en liste pour websocket-client
        pve_headers = [f'{k}: {v}' for k, v in client._headers().items()]

        logger.debug(f'[console] vnc_ws_proxy {cluster_id}/{vm_type}/{vmid}@{node} port={port}')
        _proxy_vnc(ws, pve_ws_url, pve_headers)

    logger.info('[console] Proxy WebSocket VNC enregistré')
