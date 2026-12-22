"""Amazon search terms: streaming of the report, only our keywords stored, one request per week."""
import gzip
import io
import json
from datetime import date

import pytest
from sqlalchemy import select

from tri.db.models import AmazonReportRequest, AmazonSearchTerm, Keyword
from tri.db.session import get_session, init_db
from tri.modules.amazon_vendor import reports as rep
from tri.modules.amazon_vendor import search_terms as st
from tri.modules.amazon_vendor.client import SpApiError


def _row(term, rank, pos, asin):
    return {"departmentName": "Amazon.es", "searchTerm": term, "searchFrequencyRank": rank, "clickedAsin": asin,
            "clickedItemName": f"Producto \"{asin}\" ]}} ñ", "clickShareRank": pos, "clickShare": 0.1, "conversionShare": None}


ROWS = [_row("Router Wi-Fi", 12, 1, "B0A"), _row("Router Wi-Fi", 12, 2, "B0B"), _row("zapatillas", 1, 1, "B0C"), _row("cámara tp link", 90, 1, "B0D")]
DOC = json.dumps({"reportSpecification": {"reportType": "x"}, "dataByDepartmentAndSearchTerm": ROWS}, indent=1, ensure_ascii=False)


@pytest.mark.parametrize("chunk", [1, 7, 64, 1 << 20])
def test_rows_are_read_one_by_one_whatever_the_chunk(chunk):
    assert list(st.iter_rows(io.StringIO(DOC), chunk)) == ROWS


def test_empty_and_cut_documents():
    assert list(st.iter_rows(io.StringIO('{"dataByDepartmentAndSearchTerm": []}'))) == []
    assert list(st.iter_rows(io.StringIO('{"other": 1}'))) == []
    with pytest.raises(ValueError):
        list(st.iter_rows(io.StringIO(DOC[:-60])))


class _Client:
    def __init__(self, label, fail=False):
        self.account, self.fail, self.asked = type("A", (), {"label": label})(), fail, 0

    def request(self, op, method, path, params=None, json=None):
        if op == "createReport":
            self.asked += 1
            assert json["reportOptions"] == {"reportPeriod": "WEEK"} and json["dataStartTime"].startswith("2026-12-06")
            if self.fail:
                raise SpApiError(op, 403, "Unauthorized", "no")
            return {"reportId": "r1"}
        return {"processingStatus": "DONE", "reportDocumentId": "d1"} if op == "getReport" else {"url": "https://s3.example/x"}

    def download_to(self, url, path):
        path.write_bytes(gzip.compress(DOC.encode()))


def test_sync_stores_only_our_keywords_and_asks_once_per_week(tmp_path, monkeypatch):
    monkeypatch.setattr(rep.time, "sleep", lambda s: None)
    init_db(f"sqlite:///{tmp_path / 's.db'}")
    db = get_session()
    db.add_all([Keyword(keyword="router wifi"), Keyword(keyword="camara tp-link"), Keyword(keyword="zapatillas", active=False)])
    db.commit()
    no, yes = _Client("es", fail=True), _Client("spain")
    today = date(2026, 12, 18)
    assert st.sync(db, [no, yes], "A1RKKUPIHCS9HS", None, today) == "DONE"
    rows = db.scalars(select(AmazonSearchTerm).order_by(AmazonSearchTerm.asin)).all()
    assert [(r.keyword, r.search_term, r.search_rank, r.asin, r.click_rank) for r in rows] == [
        ("router wifi", "Router Wi-Fi", 12, "B0A", 1), ("router wifi", "Router Wi-Fi", 12, "B0B", 2), ("camara tp-link", "cámara tp link", 90, "B0D", 1)]
    assert rows[0].week_start == date(2026, 12, 6)
    reqs = db.scalars(select(AmazonReportRequest).order_by(AmazonReportRequest.id)).all()
    assert [(r.account, r.status, r.rows) for r in reqs] == [("es", "unauthorised", None), ("spain", "DONE", 4)]
    assert st.sync(db, [no, yes], "A1RKKUPIHCS9HS", None, today) == "up_to_date"
    assert st.sync(db, [yes], "A1RKKUPIHCS9HS", None, today, force=True) == "DONE" and yes.asked == 2
    assert len(db.scalars(select(AmazonSearchTerm)).all()) == 3
