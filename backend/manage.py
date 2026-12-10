#!/usr/bin/env python3
"""
Harmony — outils en ligne de commande.

  python manage.py generate-key             génère une clé pour HARMONY_SECRET_KEY
  python manage.py set-password <compte>    change un mot de passe (mêmes variables
                                            d'environnement que l'application)
  python manage.py disable-2fa <compte>     coupe la double authentification
                                            (téléphone perdu)
"""

import getpass
import secrets
import sys


def find_account(username: str) -> dict:
    from harmony import db

    db.init()
    user = db.get_harmony_user_by_username(username)
    if not user:
        sys.exit(f'Compte introuvable : {username}')
    return user


def disable_2fa(username: str):
    from harmony import db

    user = find_account(username)
    if not user['totp_secret']:
        print("La 2FA n'est pas active sur ce compte.")
        return
    db.save_totp_secret(user['id'], None)
    db.close_sessions(user['id'])
    print('2FA coupée, sessions fermées. La réactiver après connexion, dans Paramètres.')


def set_password(username: str):
    from werkzeug.security import generate_password_hash
    from harmony import db
    from harmony.settings import password_problem

    user = find_account(username)
    password = getpass.getpass('Nouveau mot de passe : ')
    problem = password_problem(password)
    if problem:
        sys.exit(f'Mot de passe refusé : {problem}')
    if password != getpass.getpass('Confirmer : '):
        sys.exit('Les deux saisies diffèrent')
    db.set_user_password(user['id'], generate_password_hash(password))
    print('Mot de passe changé, sessions fermées.')


def main(args):
    if args == ['generate-key']:
        print(secrets.token_hex(32))
    elif len(args) == 2 and args[0] == 'set-password':
        set_password(args[1])
    elif len(args) == 2 and args[0] == 'disable-2fa':
        disable_2fa(args[1])
    else:
        sys.exit(__doc__.strip())


if __name__ == '__main__':
    main(sys.argv[1:])
