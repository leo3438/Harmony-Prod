# Harmony — règles de développement

## Tests
- Toute feature est livrée avec ses tests, dans le même changement.
- Backend : pytest, dans `backend/tests/`. Lancer : `cd backend && .venv/bin/python -m pytest` (dépendances : `requirements-dev.txt`).
- Frontend : Vitest, fichiers `*.test.ts(x)` à côté du code. Lancer : `cd frontend && npm test`.
- Ne jamais lancer de script qui agit sur un vrai serveur Proxmox sans accord.

## Git
- Claude ne fait jamais `git commit` ni `git push` : il donne les commandes à l'utilisateur.
- Messages de commit en anglais, au format Conventional Commits
  (`type(scope): subject`), vérifiés par commitlint via le hook Husky `commit-msg`.
- Le hook ne détecte pas la langue : l'anglais est à respecter à la rédaction.

## Suivi
- `TODO.md` est la liste de référence : suivre l'ordre, cocher une tâche une fois codée et testée,
  y ajouter ce qu'on découvre en route.
