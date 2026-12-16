"""Email sending through any SMTP server (company mail, Gmail/Outlook with an app password, a transactional
provider...). Python standard library only. Configuration comes from environment variables / secrets:

    TRI_SMTP_HOST, TRI_SMTP_PORT (587 = STARTTLS, 465 = SSL), TRI_SMTP_USER, TRI_SMTP_PASSWORD, TRI_MAIL_FROM

Nothing here logs the password or the message body.
"""
from __future__ import annotations

import os
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr, make_msgid


@dataclass
class SmtpConfig:
    host: str
    port: int
    user: str | None
    password: str | None
    sender: str

    @classmethod
    def from_env(cls) -> "SmtpConfig | None":
        host = os.environ.get("TRI_SMTP_HOST", "").strip()
        sender = (os.environ.get("TRI_MAIL_FROM") or os.environ.get("TRI_SMTP_USER") or "").strip()
        if not host or not sender:
            return None
        return cls(host=host, port=int(os.environ.get("TRI_SMTP_PORT") or 587),
                   user=os.environ.get("TRI_SMTP_USER") or None, password=os.environ.get("TRI_SMTP_PASSWORD") or None,
                   sender=sender)


class SmtpMailer:
    def __init__(self, cfg: SmtpConfig):
        self.cfg = cfg
        self._conn = None

    def __enter__(self):
        ctx = ssl.create_default_context()
        if self.cfg.port == 465:
            self._conn = smtplib.SMTP_SSL(self.cfg.host, self.cfg.port, timeout=30, context=ctx)
        else:
            self._conn = smtplib.SMTP(self.cfg.host, self.cfg.port, timeout=30)
            self._conn.starttls(context=ctx)
        if self.cfg.user and self.cfg.password:
            self._conn.login(self.cfg.user, self.cfg.password)
        return self

    def __exit__(self, *exc):
        try:
            self._conn.quit()
        except Exception:
            pass

    def send(self, to: str, subject: str, text: str, html: str | None = None) -> None:
        msg = EmailMessage()
        msg["From"] = formataddr(("TRI · TP-Link Retail Intelligence", self.cfg.sender))
        msg["To"] = to
        msg["Subject"] = subject
        msg["Message-ID"] = make_msgid(domain=self.cfg.sender.split("@")[-1])
        msg.set_content(text)
        if html:
            msg.add_alternative(html, subtype="html")
        self._conn.send_message(msg)
