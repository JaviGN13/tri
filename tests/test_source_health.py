"""Source health: age of the last data per source, and one "Fuente parada" notice per stop."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, text

from tri.core.source_health import SOURCES, age_hours
from tri.db.models import NotificationEvent, PriceObservation, Retailer
from tri.db.session import get_session, init_db
from tri.modules.notifications.detect import detect_events

UTC = timezone.utc


def test_weekend_does_not_count_for_the_pc():
    fri, mon = datetime(2026, 12, 18, 20, tzinfo=UTC), datetime(2026, 12, 21, 8, tzinfo=UTC)
    assert round(age_hours(fri, mon, True)) == 12
    assert age_hours(fri, mon, False) == 60


def test_view_has_every_source_and_a_stop_is_told_once(tmp_path):
    init_db(f"sqlite:///{tmp_path / 'h.db'}")
    db = get_session()
    mm = Retailer(name="MediaMarkt", domain="mediamarkt.es")
    pcc = Retailer(name="PcComponentes", domain="pccomponentes.com")
    db.add_all([mm, pcc])
    db.flush()
    last = datetime(2026, 12, 21, 10, tzinfo=UTC)      # Monday
    row = PriceObservation(retailer_id=mm.id, offer_key="1", source="pc_browser", price=10, first_seen_at=last, last_seen_at=last)
    db.add_all([row, PriceObservation(retailer_id=pcc.id, offer_key="1", source="pc_browser", price=10,
                                      first_seen_at=last, last_seen_at=last + timedelta(days=5))])
    db.commit()
    seen = dict(db.execute(text("SELECT source_id, last_data_at FROM web_source_health")).all())
    assert list(seen) == [s.id for s in SOURCES]
    assert str(seen["mediamarkt_pc"]).startswith("2026-12-21 10:00") and seen["tapo_store"] is None

    def stops(now):
        return detect_events(db, now=now).get("source_stopped", 0)
    assert stops(last + timedelta(hours=20)) == 0
    assert stops(last + timedelta(hours=30)) == 1      # never-read sources stay quiet
    assert stops(last + timedelta(hours=40)) == 0      # same stop
    ev = db.scalars(select(NotificationEvent).where(NotificationEvent.topic == "source_stopped")).one()
    assert ev.retailer == "MediaMarkt" and "21/12 a las 11:00" in ev.body and "PC" in ev.body
    row.last_seen_at = last + timedelta(hours=41)      # back, and stopped again
    db.commit()
    assert stops(last + timedelta(hours=42)) == 0
    assert stops(last + timedelta(hours=70)) == 1
