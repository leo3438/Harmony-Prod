# -*- coding: utf-8 -*-
"""
Harmony — NotificationSender.

Envoie des notifications via Email (SMTP), Telegram, ou Slack.
"""

import logging
import smtplib
import json
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

from harmony import trust

try:
    import requests as _requests
    HAS_REQUESTS = True
except ImportError:
    HAS_REQUESTS = False

logger = logging.getLogger('harmony.notification.sender')


class NotificationSender:

    def send_email(self, to: str, subject: str, body: str, smtp_cfg: dict) -> bool:
        """Envoie un email via SMTP."""
        try:
            host = smtp_cfg.get('host', 'localhost')
            port = int(smtp_cfg.get('port', 587))
            username = smtp_cfg.get('username', '')
            password = smtp_cfg.get('password', '')
            from_addr = smtp_cfg.get('from', username)
            use_tls = smtp_cfg.get('tls', True)

            msg = MIMEMultipart()
            msg['From'] = from_addr
            msg['To'] = to
            msg['Subject'] = subject
            msg.attach(MIMEText(body, 'plain', 'utf-8'))

            with smtplib.SMTP(host, port, timeout=10) as server:
                if use_tls:
                    server.starttls(context=trust.verified_context())
                if username and password:
                    server.login(username, password)
                server.sendmail(from_addr, [to], msg.as_string())

            logger.info(f'[notifications] Email envoyé à {to}')
            return True
        except Exception as e:
            logger.warning(f'[notifications] Échec email: {e}')
            return False

    def send_telegram(self, bot_token: str, chat_id: str, message: str) -> bool:
        """Envoie un message Telegram via Bot API."""
        if not HAS_REQUESTS:
            logger.warning('[notifications] requests non installé — impossible d\'envoyer Telegram')
            return False
        try:
            url = f'https://api.telegram.org/bot{bot_token}/sendMessage'
            resp = _requests.post(url, json={'chat_id': chat_id, 'text': message}, timeout=10)
            resp.raise_for_status()
            logger.info(f'[notifications] Telegram envoyé à {chat_id}')
            return True
        except Exception as e:
            logger.warning(f'[notifications] Échec Telegram: {e}')
            return False

    def send_slack(self, webhook_url: str, message: str) -> bool:
        """Envoie un message Slack via Incoming Webhook."""
        if not HAS_REQUESTS:
            logger.warning('[notifications] requests non installé — impossible d\'envoyer Slack')
            return False
        try:
            resp = _requests.post(webhook_url, json={'text': message}, timeout=10)
            resp.raise_for_status()
            logger.info('[notifications] Slack message envoyé')
            return True
        except Exception as e:
            logger.warning(f'[notifications] Échec Slack: {e}')
            return False

    def dispatch(self, channel: dict, subject: str, body: str) -> bool:
        """Dispatch vers le bon canal selon le type."""
        ch_type = channel.get('type', '')
        config = channel.get('config', {})
        if not channel.get('enabled', True):
            return False

        if ch_type == 'email':
            to = config.get('to', '')
            return self.send_email(to, subject, body, config)
        elif ch_type == 'telegram':
            bot_token = config.get('bot_token', '')
            chat_id = config.get('chat_id', '')
            return self.send_telegram(bot_token, chat_id, f'*{subject}*\n{body}')
        elif ch_type == 'slack':
            webhook_url = config.get('webhook_url', '')
            return self.send_slack(webhook_url, f'*{subject}*\n{body}')
        else:
            logger.warning(f'[notifications] Type inconnu: {ch_type}')
            return False


sender = NotificationSender()
