"""Amazon search visibility: Brand Analytics "Search Terms" report (top 3 clicked products of each search term).

One request per week, inside the daily sync. The report covers every search made on the marketplace and can be
gigabytes long, so it is written to a temporary file and read row by row; only the terms that are in our keyword
repository are stored (table `amazon_search_terms`). Whether Amazon serves it for this account and marketplace is
recorded in the access report like any other report.
"""
from __future__ import annotations

import gzip
import json
import logging
import re
import tempfile
import unicodedata
from datetime import date, datetime, timezone
from pathlib import Path
from typing import IO, Iterator

from sqlalchemy import select

from tri.db.models import AmazonReportRequest, AmazonSearchTerm, Keyword, utcnow
from tri.modules.amazon_vendor import reports as rep
from tri.modules.amazon_vendor.client import SpApiClient, SpApiError

log = logging.getLogger(__name__)
KEY = "ba_search_terms"
SPEC = rep.ReportSpec(KEY, "GET_BRAND_ANALYTICS_SEARCH_TERMS_REPORT", {"reportPeriod": "WEEK"}, window="weeks", period="WEEK",
                      store=False, label="Brand Analytics: términos de búsqueda")
ROWS_KEY = '"dataByDepartmentAndSearchTerm"'
MAX_ATTEMPTS = 3     # failed requests for the same week; after that, wait for the next one
CHUNK = 1 << 20


def norm_term(s: str | None) -> str:
    """Same term whatever the accents, the case or the spelling of Wi-Fi and TP-Link."""
    s = unicodedata.normalize("NFKD", (s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"\bwi[\s-]?fi\b", "wifi", s)
    s = re.sub(r"\btp[\s-]?link\b", "tplink", s)
    return " ".join(re.split(r"[^a-z0-9]+", s)).strip()


def iter_rows(fp: IO[str], chunk: int = CHUNK) -> Iterator[dict]:
    """Objects of the array under ROWS_KEY, one at a time, without loading the document."""
    dec, buf = json.JSONDecoder(), ""
    while ROWS_KEY not in buf:
        more = fp.read(chunk)
        if not more:
            return
        buf = buf[-len(ROWS_KEY):] + more
    buf = buf[buf.index(ROWS_KEY) + len(ROWS_KEY):]
    while "[" not in buf:
        more = fp.read(chunk)
        if not more:
            return
        buf += more
    buf = buf[buf.index("[") + 1:]
    pos = 0
    while True:
        while pos < len(buf) and buf[pos] in " \r\n\t,":
            pos += 1
        if pos < len(buf) and buf[pos] == "]":
            return
        try:
            row, pos = dec.raw_decode(buf, pos)
            yield row
        except ValueError:
            more = fp.read(chunk)
            if not more:
                raise ValueError("report cut short") from None
            buf, pos = buf[pos:] + more, 0


def _open(path: Path) -> IO[str]:
    with open(path, "rb") as f:
        packed = f.read(2) == b"\x1f\x8b"
    return gzip.open(path, "rt", encoding="utf-8-sig") if packed else open(path, encoding="utf-8-sig")


def _num(v) -> float | None:
    return None if v is None else float(v)


def store(db, marketplace_id: str, start: date, end: date, rows, keywords: dict[str, str], now: datetime | None = None) -> tuple[int, int]:
    """Keep the rows of our keywords. Returns (rows read, rows kept). Reading the same week again replaces nothing twice."""
    now = now or utcnow()
    have = {(t, a) for t, a in db.execute(select(AmazonSearchTerm.search_term, AmazonSearchTerm.asin).where(
        AmazonSearchTerm.marketplace_id == marketplace_id, AmazonSearchTerm.week_start == start))}
    read = kept = 0
    for r in rows:
        read += 1
        term, asin = r.get("searchTerm"), r.get("clickedAsin")
        kw = keywords.get(norm_term(term))
        if not kw or not asin or (term, asin) in have:
            continue
        have.add((term, asin))
        db.add(AmazonSearchTerm(marketplace_id=marketplace_id, week_start=start, week_end=end, keyword=kw, search_term=term,
                                search_rank=r.get("searchFrequencyRank"), asin=str(asin).upper(), item_name=r.get("clickedItemName"),
                                click_rank=r.get("clickShareRank"), click_share=_num(r.get("clickShare")),
                                conversion_share=_num(r.get("conversionShare")), fetched_at=now))
        kept += 1
    return read, kept


def _pending(db, marketplace_id: str, start: date) -> bool:
    """Is this week still to be read?"""
    past = [r for r in db.scalars(select(AmazonReportRequest).where(
        AmazonReportRequest.report_key == KEY, AmazonReportRequest.marketplace_id == marketplace_id))
        if r.data_start and r.data_start.date() == start]
    return not any(r.status == "DONE" for r in past) and len(past) < MAX_ATTEMPTS


def sync(db, clients: list[SpApiClient], marketplace_id: str, run_id: int | None, today: date, force: bool = False) -> str:
    """Read last week's report with the first account that may. Returns a status for the run statistics."""
    start, end = rep.last_full_week(today)
    if not force and not _pending(db, marketplace_id, start):
        return "up_to_date"
    keywords = {norm_term(k): k for k in db.scalars(select(Keyword.keyword).where(Keyword.active.is_(True)))}
    body = rep.request_body(SPEC, marketplace_id, start, end)
    status = "no_account"
    for client in clients:
        req = AmazonReportRequest(run_id=run_id, account=client.account.label, marketplace_id=marketplace_id, report_type=SPEC.report_type,
                                  report_key=KEY, options=SPEC.options, status="IN_QUEUE",
                                  data_start=datetime.combine(start, datetime.min.time(), timezone.utc),
                                  data_end=datetime.combine(end, datetime.max.time().replace(microsecond=0), timezone.utc))
        db.add(req)
        db.commit()
        try:
            req.report_id = rep.create_report(client, body)
            info = rep.wait_reports(client, [req.report_id])[req.report_id]
            req.status = info.get("processingStatus", "UNKNOWN")
            if req.status == "DONE" and info.get("reportDocumentId"):
                with tempfile.TemporaryDirectory() as tmp:
                    path = Path(tmp) / "report"
                    rep.save_document(client, info["reportDocumentId"], path)
                    with _open(path) as fp:
                        req.rows, kept = store(db, marketplace_id, start, end, iter_rows(fp), keywords)
                log.info("[%s] %s %s: %s rows read, %s kept", client.account.label, KEY, start, req.rows, kept)
            elif req.status == "FATAL":
                req.error_message = rep.fatal_reason(client, info)
        except SpApiError as exc:
            req.status = "unauthorised" if exc.unauthorised else "error"
            req.http_status, req.error_code, req.error_message = exc.status, exc.code, exc.message
        except Exception as exc:      # never lose the rest of the sync for this report
            db.rollback()
            req.status, req.error_message = "error", f"{type(exc).__name__} al leer el informe"
        req.finished_at = utcnow()
        db.commit()
        status = req.status
        log.info("[%s] %s: %s", client.account.label, KEY, status)
        if status == "DONE":
            break
    return status
