"""
Envoi des notifications : e-mail (SMTP), Telegram, Slack.

Chaque envoi lève NotificationError avec une raison lisible en cas d'échec. La raison
ne contient jamais le jeton Telegram ni l'adresse du webhook Slack : ce sont des secrets.
"""

import logging
import smtplib
from email.mime.text import MIMEText

import requests

from harmony import trust

logger = logging.getLogger('harmony.notification.sender')
TIMEOUT = 10


class NotificationError(Exception):
    pass


def _post(service: str, url: str, payload: dict):
    try:
        resp = requests.post(url, json=payload, timeout=TIMEOUT)
    except requests.Timeout:
        raise NotificationError(f'{service} : pas de réponse en {TIMEOUT} s') from None
    except requests.RequestException:
        raise NotificationError(f'{service} : service injoignable') from None
    if not resp.ok:
        raise NotificationError(f'{service} : HTTP {resp.status_code}')


def send_email(config: dict, subject: str, body: str):
    to = (config.get('to') or '').strip()
    if not to:
        raise NotificationError('E-mail : destinataire manquant')
    username, password = config.get('username', ''), config.get('password', '')
    sender = config.get('from') or username
    msg = MIMEText(body, 'plain', 'utf-8')
    msg['From'], msg['To'], msg['Subject'] = sender, to, subject
    try:
        with smtplib.SMTP(config.get('host') or 'localhost', int(config.get('port') or 587),
                          timeout=TIMEOUT) as server:
            if config.get('tls', True):
                server.starttls(context=trust.verified_context())
            if username and password:
                server.login(username, password)
            server.sendmail(sender, [to], msg.as_string())
    except smtplib.SMTPAuthenticationError:
        raise NotificationError('E-mail : identifiant ou mot de passe SMTP refusé') from None
    except (smtplib.SMTPException, OSError) as e:
        raise NotificationError(f'E-mail : {e}') from None


def send_telegram(config: dict, subject: str, body: str):
    token, chat_id = config.get('bot_token', ''), config.get('chat_id', '')
    if not token or not chat_id:
        raise NotificationError('Telegram : jeton du bot ou chat ID manquant')
    _post('Telegram', f'https://api.telegram.org/bot{token}/sendMessage',
          {'chat_id': chat_id, 'text': f'{subject}\n\n{body}'})


def send_slack(config: dict, subject: str, body: str):
    url = config.get('webhook_url', '')
    if not url.startswith('https://'):
        raise NotificationError('Slack : adresse du webhook manquante ou invalide')
    _post('Slack', url, {'text': f'*{subject}*\n{body}'})


SENDERS = {'email': send_email, 'telegram': send_telegram, 'slack': send_slack}


def dispatch(channel: dict, subject: str, body: str):
    """Envoie sur un canal ; lève NotificationError si le message n'est pas parti."""
    send = SENDERS.get(channel.get('type', ''))
    if not send:
        raise NotificationError(f"Type de canal inconnu : {channel.get('type')}")
    send(channel.get('config') or {}, subject, body)
    logger.info('[notifications] message envoyé (%s)', channel['type'])
