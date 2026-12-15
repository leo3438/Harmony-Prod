# Fonctions communes aux hooks Husky.
step() { printf '\n--- %s\n' "$1"; }
stop() {
  printf '\nVérification échouée : corriger, puis recommencer.\n'
  printf 'En cas de besoin, --no-verify passe les vérifications (la CI les refera).\n'
  exit 1
}
need_venv() {
  [ -x .venv/bin/python ] && [ -x .venv/bin/ruff ] && return 0
  printf "Environnement Python absent. Le créer avec :\n"
  printf "  cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt\n"
  return 1
}
