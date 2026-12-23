"""Fan events out to the users who asked for them, and send the emails that are due.

- ``fan_out``: every new event × every enabled subscription to its topic whose filters match → one delivery per
  chosen channel, due now (instant) or at the user's digest time (daily / weekly).
- ``send_due_emails``: groups each user's due email deliveries into ONE message per run (a burst of changes is one
  email, a digest is one email) and records sent / failed. Without SMTP configured, email deliveries wait and
  expire after ``EMAIL_EXPIRY`` so turning email on later does not send a backlog of stale news.
"""
from __future__ import annotations

import html
import logging
from collections import defaultdict
from datetime import datetime, timedelta

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from tri.db.models import (NotificationCursor, NotificationDelivery, NotificationEvent, NotificationSettings,
                           NotificationSubscription, UserAccess, utcnow)
from tri.modules.notifications.schedule import as_utc, due_at
from tri.modules.notifications.topics import TOPIC_BY_ID, TOPICS

log = logging.getLogger(__name__)

EMAIL_EXPIRY = timedelta(days=3)
MAX_ATTEMPTS = 3
MAX_ITEMS_PER_EMAIL = 100
DEFAULT_WEB_URL = "https://javign13.github.io/tri/"


def matches(sub: NotificationSubscription, ev: NotificationEvent) -> bool:
    """Filters left empty mean "all". An event without a brand (offer not linked to a product) only passes when
    no brand filter is set; the same for retailer."""
    if sub.brands and ev.brand not in sub.brands:
        return False
    if sub.retailers and ev.retailer not in sub.retailers:
        return False
    topic = TOPIC_BY_ID.get(sub.topic)
    if topic and topic.price_threshold and sub.min_change_pct and ev.change_pct is not None:
        if abs(ev.change_pct) < float(sub.min_change_pct):
            return False
    return True


def _allowed_users(db: Session) -> set[str] | None:
    """Users who may read the notices (section Retail Intelligence, or administrators). None = no access control in
    this database (SQLite, tests). On Supabase the rows are the ones the web rules use (supabase/web_access.sql)."""
    if db.bind.dialect.name != "postgresql" and not db.scalar(select(UserAccess.user_id).limit(1)):
        return None
    return set(db.scalars(select(UserAccess.user_id).where(UserAccess.section.in_(("intelligence", "admin")))))


def fan_out(db: Session) -> dict:
    cur = db.get(NotificationCursor, "fan_out")
    if cur is None:
        # First run: events detected from now on. Events already in the table (e.g. a backfill) are included.
        cur = NotificationCursor(name="fan_out", last_id=0)
        db.add(cur)
    events = db.scalars(select(NotificationEvent).where(NotificationEvent.id > cur.last_id)
                        .order_by(NotificationEvent.id)).all()
    if not events:
        db.commit()
        return {"events": 0, "app": 0, "email": 0}
    allowed = _allowed_users(db)
    subs_by_topic: dict[str, list] = defaultdict(list)
    for sub, st in db.execute(select(NotificationSubscription, NotificationSettings)
                              .join(NotificationSettings, NotificationSettings.user_id == NotificationSubscription.user_id)
                              .where(NotificationSubscription.enabled.is_(True), NotificationSettings.paused.is_(False))):
        if allowed is None or sub.user_id in allowed:
            subs_by_topic[sub.topic].append((sub, st))
    counts = {"events": len(events), "app": 0, "email": 0}
    for ev in events:
        for sub, st in subs_by_topic.get(ev.topic, []):
            if not matches(sub, ev):
                continue
            when = due_at(sub.frequency, ev.detected_at, st.digest_hour, st.digest_weekday, st.timezone)
            for channel, wanted in (("app", sub.in_app), ("email", sub.email)):
                if not wanted:
                    continue
                exists = db.scalar(select(NotificationDelivery.id).where(
                    NotificationDelivery.user_id == sub.user_id, NotificationDelivery.event_id == ev.id,
                    NotificationDelivery.channel == channel))
                if exists:
                    continue
                db.add(NotificationDelivery(user_id=sub.user_id, event_id=ev.id, channel=channel,
                                            frequency=sub.frequency, due_at=when,
                                            status="ready" if channel == "app" else "pending"))
                counts[channel] += 1
    cur.last_id, cur.updated_at = events[-1].id, utcnow()
    db.commit()
    return counts


def _login_emails(db: Session) -> dict[str, str] | None:
    """On Supabase, send only to the address the user signs in with (auth.users), never to an address typed in a
    settings row. Elsewhere (SQLite, tests) None: the settings email is used."""
    if db.bind.dialect.name != "postgresql":
        return None
    try:
        return {str(uid): email for uid, email in db.execute(text("SELECT id, email FROM auth.users"))}
    except Exception:
        db.rollback()
        log.error("notifications: login emails not readable; no email is sent in this run")
        return {}


def _web_url() -> str:
    import os
    return (os.environ.get("TRI_WEB_URL") or DEFAULT_WEB_URL).rstrip("/") + "/"


def compose(events: list[NotificationEvent], frequency: str, web_url: str | None = None) -> tuple[str, str, str]:
    """Subject, plain text and HTML of one email with these events, grouped by topic."""
    web = web_url or _web_url()
    n = len(events)
    kind = {"daily": "Resumen diario", "weekly": "Resumen semanal"}.get(frequency)
    subject = f"TRI · {kind}: {n} aviso{'s' if n != 1 else ''}" if kind else \
        (f"TRI · {events[0].title}" if n == 1 else f"TRI · {n} avisos nuevos")
    shown = events[:MAX_ITEMS_PER_EMAIL]
    by_topic: dict[str, list] = defaultdict(list)
    for ev in shown:
        by_topic[ev.topic].append(ev)
    order = [t.id for t in TOPICS] + sorted(set(by_topic) - set(TOPIC_BY_ID))
    lines, parts = [], []
    for tid in order:
        evs = by_topic.get(tid)
        if not evs:
            continue
        label = TOPIC_BY_ID[tid].label if tid in TOPIC_BY_ID else tid
        lines.append(f"\n{label} ({len(evs)})")
        items = []
        for ev in evs:
            lines.append(f"  · {ev.title}" + (f" — {ev.body}" if ev.body else ""))
            link = f"{web}#/product?id={ev.product_id}" if ev.product_id else ev.url
            if link:
                lines.append(f"    {link}")
            items.append(
                "<li style='margin:0 0 8px'><strong>" + html.escape(ev.title) + "</strong>"
                + (f"<br><span style='color:#555'>{html.escape(ev.body)}</span>" if ev.body else "")
                + (f"<br><a href='{html.escape(link, quote=True)}'>Ver</a>" if link else "") + "</li>")
        parts.append(f"<h3 style='margin:18px 0 6px;font-size:15px'>{html.escape(label)} ({len(evs)})</h3>"
                     f"<ul style='padding-left:18px;margin:0'>{''.join(items)}</ul>")
    more = n - len(shown)
    tail = (f"\n…y {more} más en la plataforma." if more else "") + \
        f"\n\nVer todos los avisos: {web}#/alerts\nCambia qué recibes y cuándo en {web}#/alerts?tab=prefs\n"
    body_text = f"{subject}\n" + "\n".join(lines) + tail
    body_html = ("<div style='font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:640px'>"
                 f"<h2 style='font-size:18px;margin:0 0 4px'>{html.escape(subject)}</h2>{''.join(parts)}"
                 + (f"<p>…y {more} más en la plataforma.</p>" if more else "")
                 + f"<p style='margin-top:20px'><a href='{web}#/alerts'>Ver todos los avisos en TRI</a> · "
                   f"<a href='{web}#/alerts?tab=prefs'>Cambiar qué recibo y cuándo</a></p></div>")
    return subject, body_text, body_html


def send_due_emails(db: Session, mailer_factory=None, now: datetime | None = None) -> dict:
    """``mailer_factory()`` returns a context manager with ``send(to, subject, text, html)``; None = not configured."""
    now = as_utc(now or utcnow())
    stats = {"sent_emails": 0, "items": 0, "failed": 0, "expired": 0, "waiting": 0, "configured": mailer_factory is not None}
    due = db.scalars(select(NotificationDelivery).where(
        NotificationDelivery.channel == "email", NotificationDelivery.status == "pending",
        NotificationDelivery.due_at <= now).order_by(NotificationDelivery.user_id, NotificationDelivery.id)).all()
    if not due:
        return stats
    if mailer_factory is None:
        for d in due:
            if as_utc(d.due_at) < now - EMAIL_EXPIRY:
                d.status, d.error = "expired", "email no configurado (TRI_SMTP_HOST / TRI_MAIL_FROM)"
                stats["expired"] += 1
            else:
                stats["waiting"] += 1
        db.commit()
        log.warning("notifications: %d email(s) due but SMTP is not configured", stats["waiting"])
        return stats
    logins, allowed = _login_emails(db), _allowed_users(db)
    settings = {s.user_id: s for s in db.scalars(select(NotificationSettings))}
    groups: dict[tuple[str, str], list] = defaultdict(list)
    for d in due:
        if allowed is not None and d.user_id not in allowed:   # access removed after the notice was queued
            d.status, d.error = "expired", "el usuario ya no tiene acceso a esta sección"
            stats["expired"] += 1
            continue
        if as_utc(d.due_at) < now - EMAIL_EXPIRY:
            d.status, d.error = "expired", "demasiado antigua para enviarla"
            stats["expired"] += 1
            continue
        groups[(d.user_id, "instant" if d.frequency == "instant" else d.frequency)].append(d)
    with mailer_factory() as mailer:
        for (uid, freq), ds in groups.items():
            to = (logins.get(uid) if logins is not None else (settings.get(uid).email if settings.get(uid) else None))
            if not to and logins == {}:      # addresses unreadable: try again in the next run
                stats["waiting"] += len(ds)
                continue
            if not to:
                for d in ds:
                    d.status, d.error = "failed", "el usuario no tiene email"
                stats["failed"] += len(ds)
                continue
            events = sorted((d.event for d in ds), key=lambda e: e.id)
            subject, body_text, body_html = compose(events, freq)
            try:
                mailer.send(to, subject, body_text, body_html)
            except Exception as exc:   # one bad address or a hiccup must not stop the others
                for d in ds:
                    d.attempts += 1
                    d.error = f"{type(exc).__name__}: {str(exc)[:300]}"
                    if d.attempts >= MAX_ATTEMPTS:
                        d.status = "failed"
                stats["failed"] += len(ds)
                log.warning("notifications: email to user %s failed: %s", uid, type(exc).__name__)
                continue
            for d in ds:
                d.status, d.sent_at, d.attempts, d.error = "sent", now, d.attempts + 1, None
            stats["sent_emails"] += 1
            stats["items"] += len(ds)
            db.commit()
    db.commit()
    return stats
