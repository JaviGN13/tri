"""One notification run: detect → fan out → send due emails."""
from __future__ import annotations

import logging

from sqlalchemy import text

from tri.db.session import get_session, init_db
from tri.modules.notifications.deliver import fan_out, send_due_emails
from tri.modules.notifications.detect import detect_events
from tri.modules.notifications.mailer import SmtpConfig, SmtpMailer

log = logging.getLogger(__name__)


_LOCK_ID = 7271001      # any fixed number, only used by this job


def _lock(eng):
    """The PC and the cloud run this job on the same database: only one at a time. Returns the function that
    releases the lock, or None when another run holds it. PostgreSQL also releases it if the job dies."""
    if eng.dialect.name != "postgresql":
        return lambda: None
    conn = eng.connect().execution_options(isolation_level="AUTOCOMMIT")
    if not conn.scalar(text("SELECT pg_try_advisory_lock(:id)"), {"id": _LOCK_ID}):
        conn.close()
        return None

    def release():
        try:
            conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": _LOCK_ID})
        except Exception:      # connection lost: the server has already released it
            conn.invalidate()
        conn.close()
    return release


def run_notifications(backfill_hours: float | None = None, send_email: bool = True) -> dict:
    init_db()
    db = get_session()
    lock = _lock(db.get_bind())
    if lock is None:
        db.close()
        log.info("notifications: another run is working on this database; skipped")
        return {"skipped": "another run in progress"}
    try:
        created = detect_events(db, backfill_hours=backfill_hours)
        deliveries = fan_out(db)
        cfg = SmtpConfig.from_env() if send_email else None
        emails = send_due_emails(db, (lambda: SmtpMailer(cfg)) if cfg else None)
        return {"new_events": created, "deliveries": deliveries, "email": emails}
    finally:
        db.close()
        lock()
