"""Access by section: every table is assigned to its sections, and notices only reach people who may read them.
The rules themselves are PostgreSQL row level security (supabase/web_access.sql)."""
import re

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tri.config import ROOT
from tri.db.models import (Base, NotificationDelivery, NotificationEvent, NotificationSettings, NotificationSubscription,
                           UserAccess)
from tri.modules.notifications.deliver import fan_out

SQL = (ROOT / "supabase" / "web_access.sql").read_text(encoding="utf-8")
OWN_ROWS = {"notification_settings", "notification_subscriptions", "notification_deliveries"}
ROWS = {t: (set(readers.split(",")), writer) for t, readers, writer in
        re.findall(r"\('(\w+)', '\{([\w,]+)\}'(?:::text\[\])?, (null|'\w+')", SQL)}


def test_every_table_is_assigned_to_a_section():
    assert set(ROWS) == set(Base.metadata.tables) - OWN_ROWS


def test_sensitive_tables_stay_in_their_section():
    assert ROWS["amazon_vendor_metrics"][0] == ROWS["amazon_report_requests"][0] == {"amazon"}
    assert ROWS["user_access"] == ({"admin"}, "null")
    marketing = [v for t, v in ROWS.items() if t.startswith("marketing_")]
    assert len(marketing) == 6 and all(v == ({"marketing"}, "'marketing'") for v in marketing)


def test_no_rule_opens_a_table_to_every_signed_in_user():
    assert "using (true)" not in SQL and "with check (true)" not in SQL


@pytest.fixture
def db():
    eng = create_engine("sqlite://")
    Base.metadata.create_all(eng)
    with Session(eng) as session:
        yield session


def test_unknown_section_or_level_is_refused(db):
    db.add(UserAccess(user_id="u", section="ventas", level="view"))
    with pytest.raises(IntegrityError):
        db.commit()


def test_notices_only_for_users_with_the_section(db):
    for uid, section in (("boss", "marketing"), ("analyst", "intelligence"), ("owner", "admin")):
        db.add(UserAccess(user_id=uid, section=section, level="edit"))
        db.add(NotificationSettings(user_id=uid))
        db.flush()
        db.add(NotificationSubscription(user_id=uid, topic="price_drop"))
    db.add(NotificationEvent(topic="price_drop", dedup_key="k", title="t"))
    db.commit()
    fan_out(db)
    assert set(db.scalars(select(NotificationDelivery.user_id))) == {"analyst", "owner"}
