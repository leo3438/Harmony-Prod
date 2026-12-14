# -*- coding: utf-8 -*-
"""
Tâches cron des nœuds, par SSH.

GET    /api/crons/<cluster>[?node=]                  crontabs des comptes + /etc/crontab
POST   /api/crons/<cluster>/<node>                   ajouter   {user, schedule, command}
PUT    /api/crons/<cluster>/<node>/<user>/<id>       modifier  {schedule, command}
DELETE /api/crons/<cluster>/<node>/<user>/<id>       supprimer

Seules les crontabs des comptes se modifient ; /etc/crontab reste en lecture.
Une écriture ne passe que si la crontab n'a pas changé depuis sa lecture.
"""
import hashlib
import re
import secrets
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.api.errors import report_errors
from harmony.proxmox.ssh_exec import ssh_exec, ssh_read
import logging

logger = logging.getLogger('harmony.api.cron_manager')
bp = Blueprint('cron_manager', __name__, url_prefix='/api/crons')
report_errors(bp)

def _cron_id(*parts) -> str:
    """Identifiant court et stable basé sur le contenu de la ligne cron."""
    return hashlib.sha1('|'.join(parts).encode('utf-8', 'replace')).hexdigest()[:8]


def _make_cron(node: str, user: str, schedule: str, command: str, editable: bool = True) -> dict:
    return {
        'id': _cron_id(node, user, schedule, command),
        'node': node,
        'user': user,
        'schedule': schedule,
        'command': command,
        'desc': '',
        'last_run': '—',
        'next_run': '—',
        'enabled': True,
        'editable': editable,  # False : ligne de /etc/crontab
    }


def _split_schedule(tokens: list):
    """(schedule, command) depuis les tokens cron. Gère @reboot/@daily (1 champ)."""
    if not tokens:
        return '', ''
    if tokens[0].startswith('@'):
        return tokens[0], ' '.join(tokens[1:])
    if len(tokens) < 5:
        return ' '.join(tokens), ''
    return ' '.join(tokens[:5]), ' '.join(tokens[5:])


def _parse_crons(out: str, node: str) -> list:
    """Parse les crontabs utilisateurs + /etc/crontab (---SPLIT---)."""
    user_part, _, system_part = (out or '').partition('---SPLIT---')
    crons = []

    # Section 1 : "user\t<5 champs cron> <command>"
    for line in user_part.splitlines():
        if '\t' not in line:
            continue
        user, rest = line.split('\t', 1)
        rest = rest.strip()
        if not rest:
            continue
        schedule, command = _split_schedule(rest.split())
        if command:
            crons.append(_make_cron(node, user.strip(), schedule, command))

    # Section 2 : /etc/crontab -> "<5 champs> user command" (ou "@daily user command")
    for line in system_part.splitlines():
        line = line.strip()
        if not line:
            continue
        tokens = line.split()
        if tokens[0].startswith('@'):
            # @daily user command...
            if len(tokens) < 3:
                continue
            schedule = tokens[0]
            user = tokens[1]
            command = ' '.join(tokens[2:])
        else:
            if len(tokens) < 7:
                continue
            schedule = ' '.join(tokens[:5])
            user = tokens[5]
            command = ' '.join(tokens[6:])
        crons.append(_make_cron(node, user, schedule, command, editable=False))
    return crons


@bp.route('/<cluster_id>', methods=['GET'])
def list_crons(cluster_id: str):
    node = request.args.get('node')
    client = mgr.require(cluster_id)
    nodes = [node] if node else [
        n['node'] for n in client.nodes() if n.get('status') == 'online']
    cmd = ("for u in $(cut -d: -f1 /etc/passwd); do "
           "crontab -l -u \"$u\" 2>/dev/null "
           "| grep -vE '^[[:space:]]*#' | grep -vE '^[[:space:]]*$' "
           "| sed \"s|^|$u\\t|\"; done"
           "; echo '---SPLIT---'; "
           "grep -vE '^[[:space:]]*#|^[[:space:]]*$' /etc/crontab 2>/dev/null")
    crons = []
    for n in nodes:
        crons += _parse_crons(ssh_read(cluster_id, cmd, n, timeout=12), n)
    return jsonify(crons)



# ── Modifier une crontab ────────────────────────────────────────────────────

USER = re.compile(r'[a-z_][a-z0-9_-]{0,31}')
SPECIAL = {'@reboot', '@yearly', '@annually', '@monthly', '@weekly', '@daily', '@midnight', '@hourly'}
FIELD = re.compile(r'[0-9A-Za-z*/,-]+')
ASSIGNMENT = re.compile(r'[A-Za-z_][A-Za-z0-9_]*\s*=')


class Conflict(Exception):
    pass


@bp.errorhandler(Conflict)
def _conflict(e):
    return jsonify({'error': str(e)}), 409


def _user(user: str) -> str:
    if not isinstance(user, str) or not USER.fullmatch(user):
        raise ValueError(f'Compte invalide : {user}')
    return user


def _line(body: dict) -> str:
    """« horaire commande », vérifiée. ValueError sinon."""
    schedule, command = body.get('schedule'), body.get('command')
    if not isinstance(schedule, str) or not isinstance(command, str):
        raise ValueError('Horaire et commande requis')
    schedule, command = ' '.join(schedule.split()), command.strip()
    fields = schedule.split(' ')
    if schedule not in SPECIAL and not (len(fields) == 5 and all(FIELD.fullmatch(f) for f in fields)):
        raise ValueError(f'Horaire invalide : « {schedule} » (5 champs, ou @daily, @reboot…)')
    if not command or '\n' in command or '\r' in command or len(command) > 2000:
        raise ValueError('Commande invalide : une seule ligne, 2000 caractères au plus')
    return f'{schedule} {command}'


def _find(lines: list, node: str, user: str, cron_id: str) -> int:
    """Indice de la ligne de cette tâche. Conflict si elle n'y est plus."""
    for i, line in enumerate(lines):
        text = line.strip()
        if not text or text.startswith('#') or ASSIGNMENT.match(text):
            continue
        schedule, command = _split_schedule(text.split())
        if command and _cron_id(node, user, schedule, command) == cron_id:
            return i
    raise Conflict('Tâche introuvable : la crontab a changé depuis son affichage, recharger la page')


def _rewrite(cluster_id: str, node: str, user: str, change):
    """Lit la crontab, la change avec change(lignes), et l'écrit si personne n'y a touché entre-temps."""
    user = _user(user)
    current, _ = ssh_exec(cluster_id, f'crontab -l -u {user} 2>/dev/null', node, timeout=12)
    lines = current.splitlines()
    change(lines)
    new = '\n'.join(lines) + '\n'
    seen = hashlib.sha256(current.encode('utf-8', 'replace')).hexdigest()
    end = f'HARMONY_CRON_{secrets.token_hex(8)}'
    script = (f'[ "$(crontab -l -u {user} 2>/dev/null | sha256sum | cut -d" " -f1)" = "{seen}" ] '
              f'|| {{ echo HARMONY-CHANGED; exit 3; }}; '
              f"crontab -u {user} - <<'{end}' && echo HARMONY-OK\n{new}{end}\n")
    out, err = ssh_exec(cluster_id, script, node, timeout=12)
    if 'HARMONY-CHANGED' in out:
        raise Conflict('La crontab a changé entre-temps : recharger la page et recommencer')
    if 'HARMONY-OK' not in out:
        raise RuntimeError(err.strip() or out.strip() or 'crontab non écrite')
    logger.info(f'[cron] crontab de {user} changée sur {node} ({cluster_id})')


@bp.route('/<cluster_id>/<node>', methods=['POST'])
def add_cron(cluster_id: str, node: str):
    body = request.get_json(silent=True) or {}
    try:
        user, line = _user(body.get('user') or 'root'), _line(body)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    _rewrite(cluster_id, node, user, lambda lines: lines.append(line))
    schedule, command = _split_schedule(line.split())
    return jsonify(_make_cron(node, user, schedule, command)), 201


@bp.route('/<cluster_id>/<node>/<user>/<cron_id>', methods=['PUT'])
def update_cron(cluster_id: str, node: str, user: str, cron_id: str):
    try:
        _user(user)
        line = _line(request.get_json(silent=True) or {})
    except ValueError as e:
        return jsonify({'error': str(e)}), 400

    def change(lines):
        lines[_find(lines, node, user, cron_id)] = line
    _rewrite(cluster_id, node, user, change)
    schedule, command = _split_schedule(line.split())
    return jsonify(_make_cron(node, user, schedule, command))


@bp.route('/<cluster_id>/<node>/<user>/<cron_id>', methods=['DELETE'])
def delete_cron(cluster_id: str, node: str, user: str, cron_id: str):
    try:
        _user(user)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    _rewrite(cluster_id, node, user, lambda lines: lines.pop(_find(lines, node, user, cron_id)))
    return jsonify({'ok': True})
