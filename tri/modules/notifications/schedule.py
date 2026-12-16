"""When a delivery is due: instantly, or at the user's daily / weekly digest time in their time zone."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

DEFAULT_TZ = "Europe/Madrid"


def _tz(name: str | None):
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(name or DEFAULT_TZ)
    except Exception:   # tz database missing (some Windows Pythons) or unknown name: fall back to UTC
        return timezone.utc


def as_utc(t: datetime) -> datetime:
    """SQLite returns naive datetimes; TRI stores UTC everywhere."""
    return t.replace(tzinfo=timezone.utc) if t.tzinfo is None else t.astimezone(timezone.utc)


def due_at(frequency: str, detected_at: datetime, hour: int = 8, weekday: int = 0, tz: str | None = None) -> datetime:
    t = as_utc(detected_at)
    if frequency not in ("daily", "weekly"):
        return t
    zone = _tz(tz)
    local = t.astimezone(zone)
    hour = min(max(int(hour), 0), 23)
    if frequency == "daily":
        cand = local.replace(hour=hour, minute=0, second=0, microsecond=0)
        if cand <= local:
            cand = (cand + timedelta(days=1)).replace(hour=hour)
    else:
        days = (int(weekday) % 7 - local.weekday()) % 7
        cand = (local + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)
        if cand <= local:
            cand = cand + timedelta(days=7)
    # zoneinfo works on wall-clock time, so the digest hour stays right across a DST change.
    return cand.astimezone(timezone.utc)
