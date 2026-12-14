#!/usr/bin/env bash
# Lance Harmony en local (backend + frontend). Ctrl+C arrête tout.
#
# Utilise une base de développement à part (backend/data-dev) : la vraie base,
# backend/data, n'est jamais ouverte.
set -euo pipefail
cd "$(dirname "$0")/.."

# 5050 : sur macOS, le port 5000 est pris par AirPlay
BACKEND_PORT=${BACKEND_PORT:-5050}
FRONTEND_PORT=${FRONTEND_PORT:-3000}
DATA_DIR=${DEV_DATA_DIR:-$PWD/backend/data-dev}

die() { echo "[dev] $1" >&2; exit 1; }

for port in "$BACKEND_PORT" "$FRONTEND_PORT"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    die "le port $port est déjà utilisé (BACKEND_PORT et FRONTEND_PORT permettent d'en changer)"
  fi
done

# Installe les dépendances au premier lancement, puis quand leur liste change
stamp=backend/.venv/.installed
if [ ! -e "$stamp" ] || [ backend/requirements.txt -nt "$stamp" ] || [ backend/requirements-dev.txt -nt "$stamp" ]; then
  echo '[dev] Installation des dépendances du backend…'
  [ -x backend/.venv/bin/python ] || python3 -m venv backend/.venv
  backend/.venv/bin/python -m pip install -q -r backend/requirements-dev.txt
  touch "$stamp"
fi
if [ frontend/package-lock.json -nt frontend/node_modules/.package-lock.json ]; then
  echo '[dev] Installation des dépendances du frontend…'
  npm --prefix frontend ci
  touch frontend/node_modules/.package-lock.json
fi

# Une vraie clé exportée dans le terminal ne doit pas servir à la base de dev
unset HARMONY_SECRET_KEY HARMONY_OLD_SECRET_KEY HARMONY_AUTH_ENABLED CORS_ORIGINS
export HARMONY_DEV=true HARMONY_DATA_DIR="$DATA_DIR" HARMONY_ADMIN_PASSWORD=admin
export HARMONY_HOST=127.0.0.1 HARMONY_PORT=$BACKEND_PORT
export HARMONY_BACKEND_URL="http://127.0.0.1:$BACKEND_PORT"

back='' front=''
stop() {
  trap - EXIT
  [ -z "$back$front" ] || kill $back $front 2>/dev/null || true
  wait
}
trap stop EXIT
trap 'exit 0' INT TERM

(cd backend && exec .venv/bin/python run.py) & back=$!
for _ in $(seq 60); do
  kill -0 "$back" 2>/dev/null || die 'le backend ne démarre pas (voir ci-dessus)'
  if curl -sf -m 2 -o /dev/null "$HARMONY_BACKEND_URL/api/health"; then ready=1; break; fi
  sleep 0.5
done
[ -n "${ready:-}" ] || die 'le backend ne répond pas'

(cd frontend && exec node_modules/.bin/vite --host 127.0.0.1 --port "$FRONTEND_PORT" --strictPort) & front=$!

echo
echo "[dev] Harmony : http://127.0.0.1:$FRONTEND_PORT   (admin / admin au premier lancement)"
echo "[dev] Base    : $DATA_DIR"
echo

# Si l'un des deux s'arrête, on arrête l'autre
while kill -0 "$back" 2>/dev/null && kill -0 "$front" 2>/dev/null; do sleep 1; done
die 'un des deux serveurs s’est arrêté'
