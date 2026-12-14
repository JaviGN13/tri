"""Hourly price monitor: Shopify catalogue parsing and change-interval history."""
import gzip
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select

from tri.db.models import PriceObservation, Retailer, ScrapingRun
from tri.db.session import get_session, init_db
from tri.modules.price_monitor.pipeline import record_offers
from tri.modules.price_monitor.sources import MONITORED_RETAILERS, source_for
from tri.modules.price_monitor.tapo_store import Offer, parse_products_json

FX = Path(__file__).parent / "fixtures"


def test_parse_real_products_json():
    offers = parse_products_json(gzip.open(FX / "tapo_products.json.gz", "rt", encoding="utf-8").read())
    a202 = next(o for o in offers if o.handle == "tapo-a202")
    assert a202.offer_key == "tapo-a202" and a202.url.endswith("/products/tapo-a202")
    assert (a202.price, a202.regular_price, a202.availability) == (23.49, 28.99, "in_stock")
    assert a202.on_promo is True and a202.discount_pct == 19.0 and a202.promo_labels == ["oferta"]
    assert any(o.availability == "out_of_stock" for o in offers)
    plain = offers[-1]
    assert plain.regular_price is None and plain.discount_pct is None and plain.on_promo is False


def test_variants_get_their_own_key_and_no_invented_values():
    text = ('{"products":[{"handle":"kit","title":"Kit","tags":["Hub"],"variants":['
            '{"id":1,"title":"1-Pack","price":"10.00","compare_at_price":null,"available":true},'
            '{"id":2,"title":"2-Pack","price":"18.00","compare_at_price":"","available":null}]}]}')
    o1, o2 = parse_products_json(text)
    assert (o1.offer_key, o2.offer_key) == ("kit?variant=1", "kit?variant=2")
    assert o2.title == "Kit · 2-Pack" and o2.availability is None and o2.regular_price is None


def _offer(key, price, regular=None, avail="in_stock"):
    return Offer(offer_key=key, handle=key, url=f"https://es.store.tapo.com/products/{key}", title=key, sku=None,
                 gtin=None, price=price, regular_price=regular, availability=avail)


def test_history_is_stored_as_change_intervals(tmp_path):
    init_db(f"sqlite:///{tmp_path / 't.db'}")
    db = get_session()
    shop = Retailer(name="Tienda Oficial Tapo", domain="es.store.tapo.com", is_official_store=True)
    db.add(shop)
    run = ScrapingRun(module="price_monitor")
    db.add(run)
    db.commit()
    t0 = datetime(2026, 12, 14, 10, tzinfo=timezone.utc)

    s = record_offers(db, run, shop, [_offer("a", 30), _offer("b", 50)], "test", complete=True, now=t0)
    assert s["new"] == 2
    s = record_offers(db, run, shop, [_offer("a", 30), _offer("b", 50)], "test", complete=True,
                      now=t0 + timedelta(hours=1))
    assert s["unchanged"] == 2
    # a goes on promo and out of stock; b missing from a FAILED (incomplete) read: not marked as gone
    s = record_offers(db, run, shop, [_offer("a", 25, 30, "out_of_stock")], "test", complete=False,
                      now=t0 + timedelta(hours=2))
    assert (s["changed"], s["price_changes"], s["stock_changes"], s["promo_changes"], s["not_listed"]) == (1, 1, 1, 1, 0)
    # complete read without b: b is recorded as not listed, once
    for h in (3, 4):
        s = record_offers(db, run, shop, [_offer("a", 25, 30, "out_of_stock")], "test", complete=True,
                          now=t0 + timedelta(hours=h))
    db.commit()
    rows = db.scalars(select(PriceObservation).order_by(PriceObservation.id)).all()
    a = [r for r in rows if r.offer_key == "a"]
    b = [r for r in rows if r.offer_key == "b"]
    assert [(float(r.price), r.checks) for r in a] == [(30.0, 2), (25.0, 3)]
    assert a[1].on_promo is True and a[1].discount_pct == 16.7
    assert a[0].last_seen_at.replace(tzinfo=timezone.utc) == t0 + timedelta(hours=1)
    assert [r.availability for r in b] == ["in_stock", "not_listed"] and b[1].price is None


def test_blocked_retailers_are_not_requested():
    assert set(MONITORED_RETAILERS) == {"Tienda Oficial Tapo", "Amazon", "PcComponentes", "El Corte Inglés",
                                        "MediaMarkt"}
    assert source_for("Tienda Oficial Tapo").method
    for name in ("Amazon", "PcComponentes", "El Corte Inglés", "MediaMarkt"):
        src = source_for(name)
        assert src.method is None and src.reason and src.next_step
