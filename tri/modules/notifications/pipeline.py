"""One notification run: detect → fan out → send due emails."""
from __future__ import annotations

import logging

from tri.db.session import get_session, init_db
from tri.modules.notifications.deliver import fan_out, send_due_emails
from tri.modules.notifications.detect import detect_events
from tri.modules.notifications.mailer import SmtpConfig, SmtpMailer

log = logging.getLogger(__name__)


def run_notifications(backfill_hours: float | None = None, send_email: bool = True) -> dict:
    init_db()
    db = get_session()
    try:
        created = detect_events(db, backfill_hours=backfill_hours)
        deliveries = fan_out(db)
        cfg = SmtpConfig.from_env() if send_email else None
        emails = send_due_emails(db, (lambda: SmtpMailer(cfg)) if cfg else None)
        return {"new_events": created, "deliveries": deliveries, "email": emails}
    finally:
        db.close()
