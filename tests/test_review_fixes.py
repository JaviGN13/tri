"""Failures that used to pass as good data: partial catalogue reads, empty stores, unknown pages, silent jobs."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import select, text

from tri.core.http import FetchResult, PoliteClient
from tri.db.copy import IncompatibleCopy, copy_database
from tri.db.models import NotificationEvent, Product, Retailer, ScrapingRun
from tri.db.session import _connect_args, get_engine, get_session, init_db

UTC = timezone.utc


@pytest.mark.parametrize("incomplete, expected", [(1, "active"), (0, "not_listed")])
def test_products_are_only_gone_after_a_complete_read(tmp_path, incomplete, expected):
    from tri.modules.catalogue_tplink_es.pipeline import CataloguePipeline
    init_db(f"sqlite:///{tmp_path / 'c.db'}")
    p = CataloguePipeline()
    p.db.add(Product(source=p.SOURCE, product_key="/a/", model="A", official_url="u", status="active",
                     last_seen=datetime(2026, 1, 1, tzinfo=UTC)))
    p.db.commit()
    p.incomplete = incomplete
    p.persist()
    assert p.db.scalar(select(Product.status)) == expected


@pytest.mark.parametrize("res", [FetchResult("u", None, None, error="timeout"), FetchResult("u", "u", 200, "<html></html>")])
@pytest.mark.parametrize("cls", ["TPLink", "Mercusys"])
def test_unread_listing_page_counts_as_incomplete(tmp_path, res, cls):
    from tri.modules.catalogue_mercusys_es.pipeline import MercusysPipeline
    from tri.modules.catalogue_tplink_es.pipeline import CataloguePipeline
    init_db(f"sqlite:///{tmp_path / 'c.db'}")
    p = (MercusysPipeline if cls == "Mercusys" else CataloguePipeline)()
    p.http = SimpleNamespace(get=lambda url: res)
    assert p._crawl_listing("https://x/es/a/") == [] and p.incomplete == 1


def test_empty_tapo_store_is_an_error():
    from tri.modules.price_monitor.tapo_store import fetch_offers
    http = SimpleNamespace(get=lambda *a, **k: FetchResult("u", "u", 200, '{"products": []}'))
    offers, error = fetch_offers(http)
    assert offers == [] and error


def test_truncated_cache_file_is_a_miss():
    c = PoliteClient()
    path = c._cache_path("https://x.test/truncated")
    path.write_text('{"url": "https://x.te', encoding="utf-8")
    try:
        assert c._cache_get("https://x.test/truncated") is None
    finally:
        path.unlink()


def test_copy_refuses_when_the_same_id_is_another_row(tmp_path):
    src = f"sqlite:///{tmp_path / 'src.db'}"
    for url, name in ((src, "Amazon"), (f"sqlite:///{tmp_path / 'dst.db'}", "MediaMarkt")):
        eng = init_db(url)
        db = get_session()
        db.add(Retailer(id=1, name=name, domain=f"{name}.es"))
        db.commit()
        db.close()
    with pytest.raises(IncompatibleCopy):
        copy_database(src, eng)


def test_alias_domain_reuses_the_retailer(tmp_path):
    import csv
    from tri.db.models import ProductVariant, RetailerListing
    from tri.imports import search_links
    init_db(f"sqlite:///{tmp_path / 'i.db'}")
    db = get_session()
    db.add_all([Retailer(name="Amazon", domain="amazon.es"),
                ProductVariant(product=Product(source="t", product_key="/a/", model="Tapo A", official_url="u"),
                               variant_key="default")])
    db.commit()
    url = "https://amzn.eu/dp/B07XLML2YS"
    from tri.core.retailers import identify_retailer
    assert identify_retailer(url).domain != "amazon.es"     # same shop, another domain
    path = tmp_path / "l.csv"
    row = {"model": "Tapo A", "pack": "", "retailer": "Amazon", "url": url, "query": "q", "search_title": "t"}
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, row)
        w.writeheader()
        w.writerow(row)
    search_links.import_search_links(path, check_pages=False)
    assert len(db.scalars(select(Retailer)).all()) == 1 and db.scalar(select(RetailerListing.original_url)) == url


def test_run_status_of_the_pc_and_vendor_jobs():
    from tri.modules.amazon_vendor.pipeline import run_status as vendor
    from tri.modules.price_monitor.browser import run_status as pc
    assert pc({"A": {"read": 3, "ok": 0, "error": 3, "stopped": None}}) == "failed"
    assert pc({"A": {"read": 3, "ok": 3, "stopped": None}, "B": {"read": 1, "ok": 0, "stopped": "captcha"}}) == "partial"
    assert pc({"A": {"read": 3, "ok": 2, "stopped": None}}) == "completed"
    assert pc({"A": {"read": 0, "ok": 0, "stopped": None}}) == "completed"     # nothing to read
    ok = {"es": "auth_ok"}
    assert vendor(ok, {"sales:DONE": 2, "traffic:TIMEOUT": 1}) == "completed"  # late reports are reloaded next day
    assert vendor(ok, {"sales:error": 2}) == "failed"
    assert vendor({"es": "auth_ok", "spain": "auth_failed"}, {"sales:DONE": 2}) == "partial"


def test_price_monitor_with_every_source_down_is_failed(tmp_path, monkeypatch):
    from tri.modules.price_monitor import pipeline
    init_db(f"sqlite:///{tmp_path / 'm.db'}")
    db = get_session()
    db.add(Retailer(name="Tienda Oficial Tapo", domain="es.store.tapo.com"))
    db.commit()
    monkeypatch.setattr(pipeline.tapo_store, "fetch_offers", lambda http: ([], "HTTP 500"))
    pipeline.run_monitor(["Tienda Oficial Tapo"])
    assert db.scalar(select(ScrapingRun.status)) == "failed"


def test_failed_job_notice_once_a_day_and_for_jobs_that_never_ended(tmp_path):
    from tri.modules.notifications.detect import detect_events
    init_db(f"sqlite:///{tmp_path / 'n.db'}")
    db = get_session()
    now = datetime(2026, 12, 22, 20, tzinfo=UTC)
    db.add_all([ScrapingRun(module="price_monitor", status="failed", started_at=now - timedelta(hours=h)) for h in (1, 2, 3)])
    db.add(ScrapingRun(module="amazon_vendor", status="running", started_at=now - timedelta(hours=9)))
    db.add(ScrapingRun(module="catalogue_tplink_es", status="running", started_at=now - timedelta(minutes=50)))
    db.add(ScrapingRun(module="price_monitor_browser", status="running", started_at=now - timedelta(hours=9)))
    db.commit()
    assert detect_events(db, now=now) == {"job_failed": 2}
    assert {e.title.split("«")[1].rstrip("»") for e in db.scalars(select(NotificationEvent))} == {"price_monitor", "amazon_vendor"}


def test_supabase_connection_is_verified_and_values_stay_out_of_errors(tmp_path):
    a = _connect_args("postgresql+psycopg://u:p@aws-0.pooler.supabase.com:5432/postgres")
    assert a["sslmode"] == "verify-full" and a["sslrootcert"].endswith("supabase-root-ca.crt")
    assert _connect_args("postgresql+psycopg://u:p@localhost/db") == {} == _connect_args("sqlite:///x.db")
    with pytest.raises(Exception) as err, get_engine(f"sqlite:///{tmp_path / 'h.db'}").connect() as c:
        c.execute(text("SELECT * FROM nothing WHERE a = :v"), {"v": "secreto@example.com"})
    assert "secreto" not in str(err.value)


