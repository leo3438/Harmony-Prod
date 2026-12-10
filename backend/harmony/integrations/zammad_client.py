# -*- coding: utf-8 -*-
"""Client REST pour Zammad."""
import requests
import logging

logger = logging.getLogger('harmony.zammad')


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
        """Crée un ticket et retourne {id, number, url}."""
        payload = {
            'title': title,
            'group': group,
            'customer': customer_email,
            'article': {'subject': title, 'body': body, 'type': 'note', 'internal': False},
        }
        try:
            r = requests.post(f'{self.base}/api/v1/tickets', json=payload, headers=self.headers, verify=self.verify, timeout=10)
            r.raise_for_status()
            ticket = r.json()
            if tags:
                try:
                    for tag in tags:
                        requests.post(f'{self.base}/api/v1/tags/add',
                            json={'object': 'Ticket', 'o_id': ticket['id'], 'item': tag},
                            headers=self.headers, verify=self.verify, timeout=5)
                except Exception:
                    pass
            return {'id': ticket['id'], 'number': ticket.get('number', ''), 'url': f"{self.base}/#ticket/zoom/{ticket['id']}"}
        except Exception as e:
            logger.warning(f'[zammad] create_ticket failed: {e}')
            return {'id': 0, 'number': '0', 'url': ''}

    def list_tickets(self, query: str = 'tag:harmony state.name:open', limit: int = 20) -> list:
        """Liste les tickets ouverts Harmony."""
        try:
            r = requests.get(f'{self.base}/api/v1/tickets/search',
                params={'query': query, 'limit': limit},
                headers=self.headers, verify=self.verify, timeout=10)
            if r.status_code != 200:
                return []
            data = r.json()
            tickets = data.get('tickets_full', data.get('tickets', []))
            if isinstance(tickets, list) and tickets and isinstance(tickets[0], int):
                return []
            return tickets
        except Exception:
            return []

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
        """Cherche les tickets par tag."""
        return self.list_tickets(query=f'tag:{tag}', limit=limit)

    # Les lectures ci-dessous remontent leurs erreurs

    def _get(self, path: str, **params):
        r = requests.get(f'{self.base}/api/v1/{path}', params=params,
                         headers=self.headers, verify=self.verify, timeout=10)
        r.raise_for_status()
        return r.json()

    def closed_tickets(self, limit: int = 100) -> list:
        return self._get('tickets/search', query='state.name:closed', limit=limit, expand='true')

    def get_ticket(self, ticket_id) -> dict:
        return self._get(f'tickets/{int(ticket_id)}')

    def get_ticket_articles(self, ticket_id) -> list:
        return self._get(f'ticket_articles/by_ticket/{int(ticket_id)}')
