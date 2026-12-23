"""Retail Marketing tables: uniqueness among the rows in use, and access rules for every table."""
import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tri.config import ROOT
from tri.db.models import Base, MarketingDummy, MarketingModel, MarketingStore


@pytest.fixture
def db():
    eng = create_engine("sqlite://")
    Base.metadata.create_all(eng)
    with Session(eng) as session:
        session.add(MarketingModel(id="m", model="Deco X55"))
        session.commit()
        yield session


def test_one_line_per_model_place_and_status(db):
    db.add(MarketingDummy(id="1", model_id="m", store_id=None, units=2, status="ok"))
    db.commit()
    db.add(MarketingDummy(id="2", model_id="m", store_id=None, units=3, status="ok"))   # same place: the warehouse
    with pytest.raises(IntegrityError):
        db.commit()


def test_a_removed_store_can_be_created_again(db):
    db.add(MarketingStore(id="1", retailer="FNAC", name="Callao", active=False))
    db.add(MarketingStore(id="2", retailer="FNAC", name="Callao"))
    db.commit()


def test_every_marketing_table_can_be_written_by_the_team():
    sql = (ROOT / "supabase" / "web_access.sql").read_text(encoding="utf-8")
    tables = [t for t in Base.metadata.tables if t.startswith("marketing_")]
    assert len(tables) == 6
    for t in tables:
        assert sql.count(f"'{t}'") == 2, f"{t}: missing in one of the two lists of web_access.sql"
