"""Une route de plugin coupé répond par une phrase lisible, pas par un code."""

from harmony import db
from harmony.plugins.guard import _name


def test_disabled_plugin_says_which_one_and_where_to_turn_it_on(client, monkeypatch):
    monkeypatch.setattr(db, 'is_plugin_enabled', lambda _: False)
    r = client.get('/api/zammad/tickets')
    assert r.status_code == 503
    assert r.get_json() == {
        'error': 'Le plugin Zammad est désactivé. Activez-le dans la page Plugins.',
        'code': 'plugin_disabled', 'plugin': 'plugin-zammad',
    }


def test_unknown_plugin_keeps_its_id():
    assert _name('plugin-inconnu') == 'plugin-inconnu'
