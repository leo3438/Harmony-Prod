#!/usr/bin/env bash
# Vérifie scripts/dev.sh sur d'autres ports, avec une base jetable.
set -euo pipefail
cd "$(dirname "$0")/.."

export BACKEND_PORT=5061 FRONTEND_PORT=3061 DEV_DATA_DIR
DEV_DATA_DIR=$(mktemp -d)
URL="http://127.0.0.1:$FRONTEND_PORT"
pid=''
trap '[ -z "$pid" ] || kill "$pid" 2>/dev/null || true; rm -rf "$DEV_DATA_DIR"' EXIT

fail() { echo "ÉCHEC : $1"; cat "$DEV_DATA_DIR/log" 2>/dev/null; exit 1; }
start() { scripts/dev.sh >"$DEV_DATA_DIR/log" 2>&1 & pid=$!; }
up() { curl -sf -m 5 -o /dev/null --retry 40 --retry-delay 1 --retry-all-errors "$URL/api/health" || fail 'démarrage'; }
login() {
  curl -sf -m 5 -o /dev/null -X POST "$URL/api/auth/login" -H 'Content-Type: application/json' \
    -d '{"username":"admin","password":"admin"}'
}
free() { ! lsof -nP -iTCP:$BACKEND_PORT -iTCP:$FRONTEND_PORT -sTCP:LISTEN >/dev/null 2>&1; }
gone() { for _ in $(seq 20); do free && return; sleep 0.5; done; fail "$1"; }
real_db() { find backend/data -type f -exec shasum {} + 2>/dev/null || true; }

before=$(real_db)

# Une clé de production exportée dans le terminal ne doit rien changer
HARMONY_SECRET_KEY=$(openssl rand -hex 32) HARMONY_AUTH_ENABLED=false start; up
login || fail 'connexion admin'
echo 'ok : démarrage et connexion'
[ "$(curl -s -o /dev/null -w '%{http_code}' "$URL/api/clusters")" = 401 ] || fail 'API ouverte'
echo 'ok : authentification active'

if scripts/dev.sh >/dev/null 2>&1; then fail 'un second lancement devrait être refusé'; fi
curl -sf -m 5 -o /dev/null "$URL/api/health" || fail 'le second lancement a coupé le premier'
echo 'ok : port occupé refusé'

kill -TERM "$pid"; wait "$pid" || fail 'code de sortie'
gone 'des serveurs restent actifs après l’arrêt'
echo 'ok : arrêt complet'

start; up; login || fail 'base conservée'
echo 'ok : base conservée au redémarrage'

kill "$(lsof -tnP -iTCP:$BACKEND_PORT -sTCP:LISTEN)"
if wait "$pid"; then fail 'la panne du backend devrait être signalée'; fi
gone 'le frontend survit au backend'
echo 'ok : panne d’un serveur arrête l’autre'

[ "$before" = "$(real_db)" ] || fail 'la vraie base a été modifiée'
echo 'ok : vraie base intacte'
pid=''
echo 'Tout est bon.'
