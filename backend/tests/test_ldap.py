# -*- coding: utf-8 -*-
"""Connexion par l'annuaire, avec un vrai petit serveur LDAP chiffré."""

import socket
import ssl
import threading

import pytest
from ldap3.protocol import rfc4511 as ldap
from pyasn1.codec.ber import decoder, encoder

from conftest import PASSWORD, bearer
from harmony import db
from harmony.auth import ldap_provider, manager
from test_trust import certificate

BASE = 'dc=exemple,dc=fr'
SERVICE = ('cn=service', 'secret-service')


class Directory:
    """Annuaire : connexion, recherche par égalité, StartTLS."""

    def __init__(self, cert, secure):
        self.people = {'alix': ['uid=alix,' + BASE, 'mdp-alix', b'\x01\x02']}
        self.binds, self.clear, self.cert, self.secure, self.starttls = [], [], cert, secure, True
        self.listener = socket.create_server(('127.0.0.1', 0))
        self.port = self.listener.getsockname()[1]
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while True:
            try:
                sock, _ = self.listener.accept()
            except OSError:
                return
            threading.Thread(target=self._serve, args=(sock,), daemon=True).start()

    def _tls(self, sock):
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(self.cert)
        return context.wrap_socket(sock, server_side=True)

    def _serve(self, sock):
        try:
            encrypted = self.secure
            if self.secure:
                sock = self._tls(sock)
            while data := sock.recv(65536):
                msg, _ = decoder.decode(data, asn1Spec=ldap.LDAPMessage())
                kind = msg['protocolOp'].getName()
                op = msg['protocolOp'].getComponent()
                if not encrypted:
                    self.clear.append(kind)
                if kind == 'bindRequest':
                    dn, pw = str(op['name']), bytes(op['authentication'].getComponent()).decode()
                    self.binds.append((dn, pw))
                    good = not pw or (dn, pw) == SERVICE or any((dn, pw) == (p[0], p[1]) for p in self.people.values())
                    self._reply(sock, msg, 'bindResponse', ldap.BindResponse(), 0 if good else 49)
                elif kind == 'searchRequest':
                    f = op['filter']
                    wanted = str(f['equalityMatch']['assertionValue']) if f.getName() == 'equalityMatch' else None
                    for name, (dn, _, uuid) in self.people.items():
                        if wanted is None or name.lower() == wanted.lower():
                            self._entry(sock, msg, dn, uuid)
                    self._reply(sock, msg, 'searchResDone', ldap.SearchResultDone(), 0)
                elif kind == 'extendedReq':
                    self._reply(sock, msg, 'extendedResp', ldap.ExtendedResponse(), 0 if self.starttls else 2)
                    if self.starttls:
                        sock, encrypted = self._tls(sock), True
                else:
                    return
        except Exception:
            pass
        finally:
            sock.close()

    @staticmethod
    def _send(sock, request, name, op):
        msg = ldap.LDAPMessage()
        msg['messageID'] = request['messageID']
        choice = ldap.ProtocolOp()
        choice[name] = op
        msg['protocolOp'] = choice
        sock.sendall(encoder.encode(msg))

    def _reply(self, sock, request, name, op, code):
        op['resultCode'] = ldap.ResultCode(code)
        op['matchedDN'] = ldap.LDAPDN('')
        op['diagnosticMessage'] = ldap.LDAPString('')
        self._send(sock, request, name, op)

    def _entry(self, sock, request, dn, uuid):
        entry = ldap.SearchResultEntry()
        entry['object'] = ldap.LDAPDN(dn)
        attributes = ldap.PartialAttributeList()
        if uuid:
            attribute = ldap.PartialAttribute()
            attribute['type'] = ldap.AttributeDescription('objectGUID')
            values = ldap.Vals()
            values[0] = ldap.AttributeValue(uuid)
            attribute['vals'] = values
            attributes[0] = attribute
        entry['attributes'] = attributes
        self._send(sock, request, 'searchResEntry', entry)


@pytest.fixture(params=['ldaps', 'ldap'])
def directory(secured_app, tmp_path, request):
    d = Directory(certificate(tmp_path, 'un'), request.param == 'ldaps')
    d.other = certificate(tmp_path, 'deux')
    settings(url=f'{request.param}://localhost:{d.port}', base_dn=BASE, bind_dn=SERVICE[0],
             bind_password=SERVICE[1], user_filter='(uid={username})')
    db.set_plugin_enabled('plugin-ldap', True)
    yield d
    d.listener.close()
    db.set_plugin_enabled('plugin-ldap', False)
    for u in db.load_harmony_users():
        if u['username'] != 'admin':
            db.delete_harmony_user(u['id'])


def settings(**values):
    db.save_plugin_settings('plugin-ldap', {**db.get_plugin_settings('plugin-ldap'), **values})


def login(anon, name='alix', password='mdp-alix'):
    return anon.post('/api/auth/login', json={'username': name, 'password': password})


def names():
    return [u['username'] for u in db.load_harmony_users()]


def test_first_login_creates_a_read_only_account(anon, directory):
    r = login(anon)
    assert r.status_code == 200
    assert (r.get_json()['user']['username'], r.get_json()['user']['role']) == ('alix', 'viewer')
    headers = bearer(r.get_json()['token'])
    assert anon.get('/api/clusters', headers=headers).status_code == 200
    assert anon.post('/api/clusters', headers=headers, json={}).status_code == 403


def test_nothing_secret_travels_in_clear(anon, directory):
    assert login(anon).status_code == 200
    assert set(directory.clear) <= {'extendedReq'}


def test_server_without_encryption_is_refused(anon, directory):
    directory.starttls = False
    if directory.secure:
        pytest.skip('déjà chiffré')
    assert login(anon).status_code == 503
    assert directory.binds == []


def test_impostor_gets_no_password(anon, directory):
    assert login(anon).status_code == 200
    directory.cert, directory.binds[:] = directory.other, []
    assert login(anon).status_code == 503
    assert directory.binds == []


def test_wrong_password(anon, directory):
    assert login(anon, password='faux').status_code == 401
    assert names() == ['admin']


def test_unknown_person(anon, directory):
    assert login(anon, name='personne').status_code == 401


@pytest.mark.parametrize('name', ['*', 'a*', 'alix)(uid=*', '\\2a'])
def test_filter_cannot_be_hijacked(anon, directory, name):
    assert login(anon, name=name).status_code == 401
    assert names() == ['admin']


def test_empty_password_is_not_an_anonymous_login(anon, directory):
    assert login(anon, password='').status_code == 400
    assert ldap_provider.authenticate('alix', '') is None
    assert directory.binds == []


def test_ambiguous_filter_lets_nobody_in(anon, directory):
    directory.people['sam'] = ['uid=sam,' + BASE, 'mdp-sam', b'\x03']
    settings(user_filter='(objectClass=*)')
    assert login(anon).status_code == 401


@pytest.mark.parametrize('uuid', [b'\x01\x02', None])
def test_same_person_same_account(anon, directory, uuid):
    directory.people['alix'][2] = uuid
    first = login(anon).get_json()['user']['id']
    assert login(anon, name='ALIX').get_json()['user']['id'] == first
    if uuid:  # changement de nom dans l'annuaire
        directory.people['alix'][0] = 'uid=alix,ou=autre,' + BASE
        assert login(anon).get_json()['user']['id'] == first


def test_recycled_name_does_not_inherit_the_account(anon, directory):
    uid = login(anon).get_json()['user']['id']
    db.set_user_role(uid, 'admin')
    directory.people['alix'][2] = b'\x09'
    assert login(anon).status_code == 401


@pytest.mark.parametrize('typed', ['admin', 'Admin'])
def test_local_admin_cannot_be_impersonated(anon, directory, typed):
    directory.people['admin'] = ['uid=admin,' + BASE, 'mdp-annuaire', b'\x05']
    assert login(anon, name=typed, password='mdp-annuaire').status_code == 401
    assert names() == ['admin']


def test_local_accounts_survive_a_dead_directory(anon, directory):
    directory.listener.close()
    assert login(anon, 'admin', PASSWORD).status_code == 200
    r = login(anon)
    assert r.status_code == 503 and 'annuaire' in r.get_json()['error']
    assert [login(anon).status_code for _ in range(8)] == [503] * 8  # pas la faute de la personne


@pytest.mark.parametrize('broken', [{'bind_password': 'faux'}, {'url': ''}, {'url': 'http://x'}, {'base_dn': ''},
                                    {'user_filter': '(((('}])
def test_broken_settings_are_reported(anon, directory, broken):
    settings(**broken)
    assert login(anon).status_code == 503


def test_switched_off(anon, directory):
    assert login(anon).status_code == 200
    db.set_plugin_enabled('plugin-ldap', False)
    assert login(anon).status_code == 401


def test_attempts_are_limited_whatever_the_case(anon, directory):
    codes = [login(anon, name=n, password='faux').status_code for n in ('alix', 'Alix', 'ALIX', 'aLix', 'alIx', 'aliX')]
    assert codes == [401] * 5 + [429]


def test_two_factor(anon, directory):
    import pyotp
    secret = pyotp.random_base32()
    token = login(anon).get_json()['token']

    def confirm(password):
        return anon.post('/api/auth/totp/confirm', headers=bearer(token), json={
            'secret': secret, 'code': pyotp.TOTP(secret).now(), 'password': password}).status_code
    assert confirm('faux') == 400
    assert confirm('mdp-alix') == 200
    assert login(anon).get_json()['totp_required']


def test_password_is_not_managed_here(anon, directory):
    body = login(anon).get_json()
    r = anon.post('/api/auth/change-password', headers=bearer(body['token']),
                  json={'current_password': 'mdp-alix', 'new_password': 'un-nouveau-mot-de-passe'})
    assert r.status_code == 400 and 'mot de passe' in r.get_json()['error']
    admin = bearer(manager.authenticate('admin', PASSWORD))
    account = next(u for u in anon.get('/api/auth/users', headers=admin).get_json() if u['username'] == 'alix')
    assert account['ldap'] and account['sso']
