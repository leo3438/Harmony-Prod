"""Chaque accès à la base ferme sa connexion : sinon les fichiers ouverts s'accumulent."""

import os

from harmony import db


def open_files():
    return len(os.listdir('/dev/fd'))


def test_database_calls_leave_no_file_open(app):
    db.load_harmony_users()
    before = open_files()
    for _ in range(50):
        db.load_harmony_users()
    assert open_files() - before < 5
