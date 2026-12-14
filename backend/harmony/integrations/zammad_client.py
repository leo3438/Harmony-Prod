# -*- coding: utf-8 -*-
"""Client REST pour Zammad."""
import requests
import logging

logger = logging.getLogger('harmony.zammad')

# Tickets Harmony pas encore réglés (nouveaux, ouverts, en attente)
OPEN_HARMONY = 'tags:harmony AND NOT state.name:(closed OR merged OR removed)'


def _raise_for(r):
    """Erreur lisible, avec ce que Zammad reproche."""
    if r.status_code < 400:
        return
    try:
        why = r.json().get('error_human') or r.json().get('error')
    except ValueError:
        why = None
    raise RuntimeError(f'Zammad : HTTP {r.status_code}' + (f' : {why}' if why else ''))


class ZammadClient:
    def __init__(self, url: str, token: str, verify_ssl: bool = True):
        self.base = url.rstrip('/')
        self.headers = {'Authorization': f'Token token={token}', 'Content-Type': 'application/json'}
        self.verify = verify_ssl

    def test_connection(self) -> tuple:
        try:
            r = requests.get(f'{self.base}/api/v1/users/me', headers=self.headers, verify=self.verify, timeout=5)
            if r.status_code == 200:
                u = r.json()
                return True, f"Connecté en tant que {u.get('login', '?')}"
            return False, f"HTTP {r.status_code}"
        except Exception as e:
            return False, str(e)

    def create_ticket(self, title: str, body: str, group: str = 'Users',
                      customer_email: str = 'harmony@local', tags: list = None) -> dict:
        """Crée un ticket et retourne {id, number, url}. Lève une erreur si Zammad refuse."""
        payload = {
            'title': title,
            'group': group,
            # « guess: » : Zammad crée le client s'il n'existe pas encore
            'customer_id': f'guess:{customer_email}',
            'article': {'subject': title, 'body': body, 'type': 'note', 'internal': False},
        }
        if tags:
            payload['tags'] = ','.join(tags)
        r = requests.post(f'{self.base}/api/v1/tickets', json=payload, headers=self.headers,
                          verify=self.verify, timeout=10)
        _raise_for(r)
        ticket = r.json()
        return {'id': ticket['id'], 'number': str(ticket.get('number', '')),
                'url': self.ticket_url(ticket['id'])}

    def ticket_url(self, ticket_id) -> str:
        return f'{self.base}/#ticket/zoom/{ticket_id}'

    def list_tickets(self, query: str = OPEN_HARMONY, limit: int = 20) -> list:
        """Tickets trouvés, en entier. Lève une erreur si Zammad ne répond pas."""
        found = self._get('tickets/search', query=query, limit=limit, expand='true')
        # Sans expand, Zammad ne donne que des identifiants : on ne s'en contente pas
        if isinstance(found, dict):
            found = found.get('tickets_full') or found.get('tickets') or []
        if not isinstance(found, list) or any(not isinstance(t, dict) for t in found):
            raise RuntimeError('Réponse de Zammad illisible')
        return found

    def add_note(self, ticket_id: int, body: str, internal: bool = True) -> bool:
        try:
            r = requests.post(f'{self.base}/api/v1/ticket_articles',
                json={'ticket_id': ticket_id, 'body': body, 'type': 'note', 'internal': internal},
                headers=self.headers, verify=self.verify, timeout=10)
            return r.status_code in (200, 201)
        except Exception:
            return False

    def close_ticket(self, ticket_id: int) -> bool:
        try:
            r = requests.put(f'{self.base}/api/v1/tickets/{ticket_id}',
                json={'state': 'closed'}, headers=self.headers, verify=self.verify, timeout=10)
            return r.status_code == 200
        except Exception:
            return False

    def search_tickets_by_tag(self, tag: str, limit: int = 50) -> list:
        """Tickets portant ce tag, ouverts ou fermés."""
        return self.list_tickets(query=f'tags:{tag}', limit=limit)

    # Les lectures ci-dessous remontent leurs erreurs

    def _get(self, path: str, **params):
        r = requests.get(f'{self.base}/api/v1/{path}', params=params,
                         headers=self.headers, verify=self.verify, timeout=10)
        _raise_for(r)
        return r.json()

    def closed_tickets(self, limit: int = 100) -> list:
        return self._get('tickets/search', query='state.name:closed', limit=limit, expand='true')

    def get_ticket(self, ticket_id) -> dict:
        return self._get(f'tickets/{int(ticket_id)}')

    def get_ticket_articles(self, ticket_id) -> list:
        return self._get(f'ticket_articles/by_ticket/{int(ticket_id)}')
