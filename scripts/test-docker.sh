#!/usr/bin/env bash
# Construit Harmony et vérifie le lancement complet, dans un projet Docker
# jetable (conteneurs et données à part, supprimés à la fin).
set -euo pipefail
cd "$(dirname "$0")/.."

export SECRET_KEY HARMONY_ADMIN_PASSWORD OLD_SECRET_KEY='' TRUSTED_PROXY='' FRONTEND_PORT="${TEST_PORT:-3055}"
SECRET_KEY=$(openssl rand -hex 32)
HARMONY_ADMIN_PASSWORD=$(openssl rand -hex 16)
URL="http://localhost:$FRONTEND_PORT"

dc() { docker compose -p harmony-test "$@"; }
trap 'docker rm -f harmony-test-ip >/dev/null 2>&1; dc down -v --remove-orphans >/dev/null 2>&1' EXIT

fail() { echo "ÉCHEC : $1"; dc logs --tail 30; exit 1; }
status() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$@" || true; }
expect() { # libellé, code attendu, arguments curl
  local label=$1 want=$2 got; shift 2
  got=$(status "$@")
  [ "$got" = "$want" ] || fail "$label (attendu $want, reçu $got)"
  echo "ok : $label"
}
login() { # le jeton n'est que dans le cookie de session
  curl -s -m 10 -o /dev/null -D - -X POST "$URL/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"admin\",\"password\":\"$HARMONY_ADMIN_PASSWORD\"}" |
    sed -n 's/^[Ss]et-[Cc]ookie: harmony_session=\([^;]*\).*/\1/p'
}

echo '--- Configuration'
if SECRET_KEY='' docker compose -p harmony-test config >/dev/null 2>&1; then
  fail 'une clé absente devrait être refusée'
fi
echo 'ok : clé absente refusée'

echo '--- Construction et démarrage'
dc up -d --build --wait --wait-timeout 180 || fail 'démarrage'

echo '--- Image'
leaks=$(dc exec -T backend sh -c \
  "find /app -path /app/data -prune -o \( -name '*.db*' -o -name '.env*' -o -name '*.log' -o -name .venv -o -name tests \) -print; ls -A /app/data | grep -v '^harmony.db' || true")
[ -z "$leaks" ] || fail "fichiers indésirables dans l'image : $leaks"
echo 'ok : ni base, ni secret, ni journal embarqué'
[ -z "$(dc port backend 5000 2>/dev/null | grep -v ':0$' || true)" ] || fail 'le backend est exposé'
echo 'ok : backend non exposé'

for service in backend frontend; do
  # Le processus 1 et ses enfants : tous sans droits root ni capacité système
  rights=$(dc exec -T "$service" sh -c 'cat /proc/[0-9]*/status' |
    awk '/^(Uid|CapEff|CapBnd):/ {print $1, $2}' | sort -u)
  echo "$rights" | grep -q '^Uid: 0$' && fail "$service tourne en root"
  [ "$(echo "$rights" | grep '^Cap' | grep -vc ' 0000000000000000$')" = 0 ] || fail "$service garde des privilèges : $rights"
  echo "ok : $service sans privilèges"
done
dc exec -T backend sh -c 'touch /app/run.py' 2>/dev/null && fail 'code modifiable' || echo 'ok : code non modifiable'
[ "$(dc exec -T backend sh -c 'cat /proc/[0-9]*/cmdline | tr "\0" " " | grep -o "gunicorn run:app" | wc -l')" -ge 1 ] || fail 'gunicorn absent'
dc logs backend | grep -q 'development server' && fail 'serveur de développement'
dc logs backend | grep -c 'Booting worker' | grep -qx 1 || fail 'plusieurs processus'
echo 'ok : serveur de production, un seul processus'

echo '--- Application'
expect 'page accueil' 200 "$URL/"
expect 'page interne (SPA)' 200 "$URL/vms"
for page in / /vms /sw.js; do
  curl -s -m 10 -o /dev/null -D - "$URL$page" | grep -qi '^cache-control: no-cache' || fail "page gardée en cache : $page"
done
ASSET=$(curl -s -m 10 "$URL/" | grep -o '/assets/[^"]*\.js' | head -1)
curl -s -m 10 -o /dev/null -D - "$URL$ASSET" | grep -qi '^cache-control:.*immutable' || fail 'cache des fichiers'
expect 'ancien fichier absent' 404 "$URL/assets/ancien.js"
echo 'ok : une mise à jour est vue tout de suite'
for page in / "$ASSET" /api/health; do
  HEADERS=$(curl -s -m 10 -o /dev/null -D - "$URL$page")
  for h in "content-security-policy: default-src 'self'" 'x-frame-options: deny' 'x-content-type-options: nosniff' 'referrer-policy: same-origin'; do
    echo "$HEADERS" | grep -qiF "$h" || fail "en-tête de sécurité absent sur $page : $h"
  done
  echo "$HEADERS" | grep -qi '^server: nginx/' && fail "version de nginx affichée sur $page"
done
echo 'ok : en-têtes de sécurité sur les pages, les fichiers et l API'
expect 'santé de l API' 200 "$URL/api/health"
expect 'métriques fermées sans connexion' 401 "$URL/metrics"
expect 'API fermée sans connexion' 401 "$URL/api/clusters"
expect 'mauvais mot de passe refusé' 401 -X POST "$URL/api/auth/login" \
  -H 'Content-Type: application/json' -d '{"username":"admin","password":"harmony"}'
TOKEN=$(login); [ -n "$TOKEN" ] || fail 'connexion admin'
echo 'ok : connexion admin'
expect 'API ouverte une fois connecté' 200 -H "Authorization: Bearer $TOKEN" "$URL/api/clusters"
expect 'cookie accepté en lecture' 200 -b "harmony_session=$TOKEN" "$URL/api/clusters"
expect 'cookie seul refusé pour modifier (CSRF)' 403 -b "harmony_session=$TOKEN" \
  -H 'Content-Type: application/json' -d '{"name":"csrf"}' "$URL/api/clients"
expect "cookie accepté avec l'en-tête d'Harmony" 201 -b "harmony_session=$TOKEN" -H 'X-Harmony-Request: 1' \
  -H 'Content-Type: application/json' -d '{"name":"csrf"}' "$URL/api/clients"

try_login() { curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "$URL/api/auth/login" -H 'Content-Type: application/json' -H 'X-Real-IP: 203.0.113.9' -d '{"username":"inconnu","password":"faux"}'; }
for _ in 1 2 3 4 5; do try_login >/dev/null; done
[ "$(try_login)" = 429 ] || fail 'tentatives illimitées'
[ -n "$(login)" ] || fail 'un autre compte est bloqué'
dc logs backend | grep -q 'Trop de tentatives.*203.0.113.9' && fail 'adresse falsifiable'
echo 'ok : tentatives de connexion limitées'
expect 'état du SSO hors connexion' 200 "$URL/api/auth/oidc/status"
expect 'SSO non configuré' 302 "$URL/api/auth/oidc/authorize"

KEY=$(curl -s -m 10 -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"name":"essai","role":"admin"}' "$URL/api/auth/api-keys" |
  sed -n 's/.*"key_secret": *"\([^"]*\)".*/\1/p')
[ -n "$KEY" ] || fail 'création de la clé API'
expect 'clé API acceptée' 200 -H "Authorization: Bearer $KEY" "$URL/api/clusters"
expect 'métriques avec une clé API' 200 -H "Authorization: Bearer $KEY" "$URL/metrics"
expect 'clé API sans pouvoir sur les comptes' 403 -H "Authorization: Bearer $KEY" "$URL/api/auth/users"

# Le conteneur du backend joue un visiteur, ou un proxy placé devant Harmony
audit_has() { curl -s -m 10 -H "Authorization: Bearer $TOKEN" "$URL/api/audit/" | grep -q "\"ip\": *\"$1\""; }
as_proxy() { dc exec -T backend curl -s -m 10 -o /dev/null -X POST -H 'X-Forwarded-For: 198.51.100.7, 198.51.100.8' http://frontend:8080/api/auth/logout; }
as_proxy
! audit_has '198.51.100.[78]' && ! audit_has 203.0.113.9 || fail 'adresse du visiteur falsifiable'
audit_has "$(dc exec -T backend hostname -i | tr -d '[:space:]')" || fail "adresse du visiteur absente du journal"
echo 'ok : vraie adresse du visiteur'

echo '--- Outils'
post() { curl -s -m 20 -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "$2" "$URL/api$1"; }
post /ipam/ping '{"ip":"127.0.0.1"}' | grep -q '"alive": *true' || fail 'ping'
echo 'ok : ping'
post /plugins/plugin-ansible/enable '{}' >/dev/null
PLAYBOOK=$(post /ansible/playbooks '{"name":"test","content":"- hosts: \"{{ hosts }}\"\n  connection: local\n  tasks:\n    - ping:\n    - debug: msg=cle[{{ lookup(\"env\", \"HARMONY_SECRET_KEY\") }}]\n    - debug: msg=mdp[{{ ansible_password }}]\n"}' |
  sed -n 's/.*"id": *"\([^"]*\)".*/\1/p')
CRED=$(post /credentials '{"name":"test","type":"ssh_password","username":"root","secret":"inutile-en-local"}' |
  sed -n 's/.*"id": *"\([^"]*\)".*/\1/p')
JOB=$(post /ansible/run "{\"playbook_id\":\"$PLAYBOOK\",\"hosts\":\"localhost\",\"credential_id\":\"$CRED\"}" |
  sed -n 's/.*"job_id": *"\([^"]*\)".*/\1/p')
[ -n "$JOB" ] || fail 'lancement Ansible'
for _ in $(seq 40); do
  RESULT=$(curl -s -m 10 -H "Authorization: Bearer $TOKEN" "$URL/api/ansible/jobs/$JOB")
  echo "$RESULT" | grep -q '"status": *"running"' || break
  sleep 1
done
echo "$RESULT" | grep -q '"status": *"success"' || fail "Ansible : $RESULT"
echo "$RESULT" | grep -qF 'cle[]' || fail 'Ansible voit la clé de chiffrement'
echo "$RESULT" | grep -qF 'mdp[***]' || fail 'Ansible affiche le mot de passe du compte'
echo 'ok : Ansible, sans accès à la clé, mot de passe masqué'

echo '--- WebSockets'
ws() { # libellé, code attendu, chemin, origine, cookie
  expect "$1" "$2" --http1.1 -m 3 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
    -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: aGFybW9ueS10ZXN0LWtleQ==' \
    -H "Origin: $4" -H "Cookie: harmony_session=$5" "$URL$3"
}
VNC='/api/clusters/aucun/vms/qemu/100/vncws'
ws 'métriques' 101 /ws/metrics "$URL" "$TOKEN"
ws 'terminal' 101 /api/terminal/ssh "$URL" "$TOKEN"
ws 'console VNC' 101 "$VNC" "$URL" "$TOKEN"
# La connexion ne suffit pas : des données doivent arriver, même avec 20 clients
dc exec -T -e TOKEN="$TOKEN" backend python - <<'PY' || fail 'données temps réel'
import json, os, websocket
clients = [websocket.create_connection('ws://frontend:8080/ws/metrics', timeout=10,
                                       cookie='harmony_session=' + os.environ['TOKEN'])
           for _ in range(20)]
for ws in clients:
    assert json.loads(ws.recv())['type'] == 'metrics'
assert json.loads(clients[0].recv())['type'] == 'metrics'  # envoi suivant, 5 s après
PY
echo 'ok : données temps réel reçues'
for path in /ws/metrics /api/terminal/ssh "$VNC"; do
  ws "refusé sans connexion : $path" 401 "$path" "$URL" ''
  ws "refusé depuis un autre site : $path" 403 "$path" http://evil.example "$TOKEN"
done

echo '--- Redémarrage'
dc exec -T backend python manage.py generate-key >/dev/null || fail 'manage.py'
dc exec -T backend python manage.py disable-2fa admin | grep -q 'pas active' || fail 'manage.py disable-2fa'
PASSWORD=$HARMONY_ADMIN_PASSWORD
TRUSTED_PROXY=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' harmony-test_harmony-net)
HARMONY_ADMIN_PASSWORD='' dc up -d --force-recreate --wait --wait-timeout 120 || fail 'redémarrage'
HARMONY_ADMIN_PASSWORD=$PASSWORD
[ -n "$(login)" ] || fail 'les données ne survivent pas au redémarrage'
echo 'ok : données conservées'
as_proxy
audit_has 198.51.100.8 || fail 'adresse du visiteur derrière un proxy'
audit_has 198.51.100.7 && fail 'adresse falsifiable derrière un proxy'
echo 'ok : adresse du visiteur derrière un autre proxy'

echo '--- Arrêt et mauvais réglage'
start=$SECONDS
dc stop backend >/dev/null 2>&1
[ $((SECONDS - start)) -lt 9 ] || fail 'arrêt trop lent'
[ "$(dc ps -a --format '{{.ExitCode}}' backend)" = 0 ] || fail 'arrêt forcé'
echo 'ok : arrêt propre'
out=$(SECRET_KEY=court dc run --rm --no-deps -T backend 2>&1) && fail 'clé trop courte acceptée'
echo "$out" | grep -q 'Démarrage refusé' || fail "message absent : $out"
echo 'ok : clé trop courte expliquée'
for bad in 0.0.0.0/0 'nom;deny'; do
  out=$(TRUSTED_PROXY=$bad dc run --rm --no-deps -T frontend 2>&1) && fail "proxy accepté : $bad"
  echo "$out" | grep -q 'Démarrage refusé' || fail "message absent : $out"
done
echo 'ok : mauvais proxy expliqué'
# Le DNS de nginx est celui du conteneur (127.0.0.11 sous Docker, la passerelle sous Podman)
dns=$(dc exec -T frontend awk '$1 == "nameserver" { print $2; exit }' /etc/resolv.conf)
dc exec -T frontend cat /etc/nginx/conf.d/resolver.conf | grep -qF "resolver $dns " ||
  fail "nginx n'interroge pas le DNS du conteneur ($dns)"
echo 'ok : DNS du conteneur'

echo '--- Mise à jour du backend seul'
# Un conteneur prend l'ancienne adresse du backend, qui en reçoit donc une autre
dc rm -sf backend >/dev/null 2>&1
docker run -d --rm --name harmony-test-ip --network harmony-test_harmony-net nginx:alpine >/dev/null
dc up -d --no-deps --wait backend || fail 'redémarrage du backend'
curl -sf -o /dev/null --retry 15 --retry-delay 1 --retry-all-errors "$URL/api/health" || {
  dc exec -T frontend sh -c 'cat /etc/nginx/conf.d/resolver.conf; time nslookup backend' 2>&1 || true
  fail 'nginx ne retrouve pas le backend'
}
echo 'ok : nginx suit le backend'

echo 'Tout est bon.'
