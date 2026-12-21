"""The PC readers survive a lost connection (sleep, Wi-Fi drop) without losing or repeating data."""
import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.exc import InterfaceError, ProgrammingError
from sqlalchemy.orm import Session

from tri.db.models import Base, Retailer
from tri.db.session import save, wait_for_database


def _lost():
    return InterfaceError("x", {}, Exception("network error"))


def test_save_repeats_the_whole_write_after_a_lost_connection():
    eng = create_engine("sqlite://")
    Base.metadata.create_all(eng)
    with Session(eng) as db:
        calls = []

        def work():
            calls.append(1)
            db.add(Retailer(name="MediaMarkt", domain="mediamarkt.es"))
            db.flush()
            if len(calls) < 3:
                raise _lost()
            db.commit()
            return "ok"

        assert save(db, work, waits=(0, 0, 0)) == "ok"
        assert len(calls) == 3
        assert db.scalar(select(func.count()).select_from(Retailer)) == 1


def test_save_gives_up_and_never_hides_other_errors():
    with Session(create_engine("sqlite://")) as db:
        def down():
            raise _lost()

        def bug():
            calls.append(1)
            raise ProgrammingError("x", {}, Exception("bad sql"))
        with pytest.raises(InterfaceError):
            save(db, down, waits=(0,))
        calls = []
        with pytest.raises(ProgrammingError):
            save(db, bug, waits=(0, 0))
        assert len(calls) == 1


def test_wait_for_database_retries():
    eng, tries = create_engine("sqlite://"), []

    class Flaky:
        def connect(self):
            tries.append(1)
            if len(tries) < 3:
                raise _lost()
            return eng.connect()
    wait_for_database(Flaky(), waits=(0, 0, 0))
    assert len(tries) == 3
