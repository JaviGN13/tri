"""Hourly price monitor: Shopify catalogue parsing and change-interval history."""
import gzip
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select

from tri.db.models import PriceObservation, Retailer, ScrapingRun
from tri.db.session import get_session, init_db
from tri.modules.price_monitor.pipeline import record_offers
from tri.modules.price_monitor.sources import MONITORED_RETAILERS, source_for
from tri.modules.price_monitor.offers import Offer
from tri.modules.price_monitor.tapo_store import parse_products_json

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
                                        "MediaMarkt", "Leroy Merlin"}
    assert source_for("Tienda Oficial Tapo").method
    assert source_for("Amazon").method == "spapi_item_offers"   # official Seller Pricing API, not the web page
    for name in ("PcComponentes", "El Corte Inglés", "MediaMarkt", "Leroy Merlin"):
        src = source_for(name)
        assert src.method is None and src.reason and src.next_step


# ---------------------------------------------------------------- browser pages (read on 2026-12-14 from a PC in Spain)
import json  # noqa: E402

from tri.modules.price_monitor.browser_parsers import amazon_offer, parse_jsonld_page  # noqa: E402
from tri.modules.price_monitor.offers import promo_labels  # noqa: E402


def page(name):
    return json.loads((FX / "price_pages" / f"{name}.json").read_text(encoding="utf-8"))


def test_mediamarkt_marketplace_offer_with_strike_price():
    o = parse_jsonld_page(page("mediamarkt"))
    assert (o.price, o.regular_price, o.recommended_price) == (761.99, 914.39, None)
    assert o.availability == "in_stock" and o.seller == "MercadoActual" and o.gtin == "4897098686966"
    assert o.on_promo is True and o.discount_pct == 16.7


def test_pccomponentes_offer_without_discount():
    o = parse_jsonld_page(page("pccomponentes"))
    assert (o.price, o.regular_price, o.availability, o.seller) == (316.31, None, "in_stock", "VISOTECNIC")
    assert o.on_promo is False and o.sku == "10954853"


def test_el_corte_ingles_struck_pvpr_is_not_a_previous_price():
    o = parse_jsonld_page(page("elcorteingles"))
    assert (o.price, o.recommended_price, o.regular_price) == (399.9, 469.9, None)
    assert o.on_promo is False and o.discount_pct is None


def test_page_without_product_gives_nothing():
    assert parse_jsonld_page({"jsonld": [{"@type": "BreadcrumbList"}]}) is None


def test_amazon_fields_map_to_offer():
    o = amazon_offer({"price": 29.99, "list_price": 39.99, "list_price_type": "previous", "availability_status": "in_stock",
                      "buybox_seller": "Amazon", "deal_badge": "Oferta por tiempo limitado", "coupon": None},
                     "B0TEST", "https://www.amazon.es/dp/B0TEST")
    assert (o.price, o.regular_price, o.recommended_price, o.seller) == (29.99, 39.99, None, "Amazon")
    assert o.promo_labels == ["Oferta por tiempo limitado"] and o.discount_pct == 25.0
    rrp = amazon_offer({"price": 29.99, "list_price": 39.99, "list_price_type": "recommended",
                        "availability_status": "in_stock"}, "B0X", "u")
    assert rrp.recommended_price == 39.99 and rrp.regular_price is None and rrp.on_promo is False


def test_promo_labels_keep_only_promotional_texts():
    assert promo_labels(["Envío gratis", "-15%", "Oferta", "Oferta", "Blanco", "Cupón de 5 €"]) == ["-15%", "Oferta", "Cupón de 5 €"]


def test_mediamarkt_own_offer_ignores_addons_and_non_promo_badges():
    o = parse_jsonld_page(page("mediamarkt_own"))
    assert (o.price, o.regular_price, o.seller, o.promo_labels) == (329.75, 399.0, None, [])
    assert o.on_promo is True and o.discount_pct == 17.4


def _group(offers):
    return {"jsonld": [{"@type": "BuyAction", "object": {
        "@type": "ProductGroup", "sku": "1572464", "gtin13": "4897098683019", "name": "Deco X55 (3)", "offers": offers,
        "hasVariant": [{"@type": "Product", "sku": "1543579", "offers": {"@type": "Offer", "price": 169.99}}]}}]}


def test_mediamarkt_product_with_variants_uses_the_price_of_this_page():
    o = parse_jsonld_page(_group({"@type": "Offer", "price": 198.62, "availability": "https://schema.org/InStock",
                                  "priceSpecification": [{"price": 246, "priceType": "https://schema.org/StrikethroughPrice"}]}))
    assert (o.sku, o.price, o.regular_price, o.availability) == ("1572464", 198.62, 246.0, "in_stock")


def test_product_group_with_only_a_price_range_gives_nothing():
    assert parse_jsonld_page(_group({"@type": "AggregateOffer", "lowPrice": 169.99, "highPrice": 198.62})) is None


def _mediamarkt_raw(**changes):
    raw = _group({"@type": "Offer", "price": 198.62, "availability": "https://schema.org/InStock"})
    raw["jsonld"][0]["object"].update(image=["a", "b", "c"], aggregateRating={"ratingValue": "4.8", "ratingCount": "160"})
    return {**raw, "url": "https://www.mediamarkt.es/x", "description_chars": 1402, "specs_chars": 2534, **changes}


def test_mediamarkt_content_comes_from_the_same_page():
    from tri.modules.price_monitor.browser_parsers import page_content
    assert page_content(_mediamarkt_raw()) == {
        "title": "Deco X55 (3)", "image_count": 3, "description_chars": 1402, "has_specs": True, "has_video": None,
        "review_count": 160, "rating": 4.8}
    raw = _mediamarkt_raw(description_chars=None, specs_chars=None)
    del raw["jsonld"][0]["object"]["aggregateRating"]
    c = page_content(raw)
    assert (c["review_count"], c["rating"], c["description_chars"], c["has_specs"]) == (None, None, None, None)


def test_content_is_stored_per_listing_and_reaches_the_web_view(tmp_path):
    from sqlalchemy import create_engine, select, text
    from sqlalchemy.orm import Session
    from tri.db.models import (Base, ListingObservation, Product, ProductVariant, Retailer, RetailerListing,
                               ScrapingRun)
    from tri.db.views import create_views
    from tri.modules.price_monitor.browser import SOURCE, record_content
    from tri.modules.price_monitor.browser_parsers import page_content
    from tri.modules.price_monitor.pipeline import record_offers
    eng = create_engine(f"sqlite:///{tmp_path / 'c.db'}")
    Base.metadata.create_all(eng)
    create_views(eng)
    with Session(eng) as db:
        shop = Retailer(name="MediaMarkt", domain="mediamarkt.es")
        p = Product(source="t", product_key="/x55/", model="Deco X55", official_url="u", status="active")
        run = ScrapingRun(module="t")
        db.add_all([shop, p, run]); db.flush()
        v = ProductVariant(product=p, variant_key="default"); db.add(v); db.flush()
        for url, pid in (("a", "1"), ("a?x", "1"), ("b", "2")):
            db.add(RetailerListing(variant_id=v.id, retailer_id=shop.id, original_url=url, link_type="product",
                                   found_on="both", retailer_product_id=pid))
        db.flush()

        def read(raw):
            o = parse_jsonld_page(raw)
            o.offer_key, o.content = "1", page_content(raw)
            record_offers(db, run, shop, [o], SOURCE, complete=False)
            n = record_content(db, run, shop, o)
            db.flush()
            return n

        assert read(_mediamarkt_raw()) == 2                        # both links to the same page
        assert read(_mediamarkt_raw()) == 0                        # nothing changed
        assert read(_mediamarkt_raw(description_chars=2000)) == 2
        db.commit()
        assert len(db.scalars(select(ListingObservation)).all()) == 4
    with eng.connect() as c:
        rows = c.execute(text("SELECT * FROM web_observations")).mappings().all()
    assert len(rows) == 2
    for r in rows:
        assert (r["title"], r["image_count"], r["description_chars"], r["review_count"], r["rating"]) == (
            "Deco X55 (3)", 3, 2000, 160, 4.8)
        assert float(r["price"]) == 198.62 and r["method"] == SOURCE and r["last_status"] == "ok"


def test_two_sources_of_the_same_offer_keep_separate_histories(tmp_path):
    """Amazon's API shows no PVPR or promotion and its page does: alternating them is not a change."""
    init_db(f"sqlite:///{tmp_path / 's.db'}")
    db = get_session()
    shop, run = Retailer(name="Amazon", domain="amazon.es"), ScrapingRun(module="price_monitor")
    db.add_all([shop, run])
    db.commit()
    t0 = datetime(2026, 12, 14, 10, tzinfo=timezone.utc)
    for h in range(4):
        page = h % 2 == 1
        s = record_offers(db, run, shop, [_offer("B1", 30, 40 if page else None)], "pc_browser" if page else "spapi_item_offers",
                          complete=not page, now=t0 + timedelta(hours=h))
        assert s["changed"] == 0
    # the API's complete reading does not mark as gone an offer only the page reader follows
    record_offers(db, run, shop, [_offer("B2", 10)], "pc_browser", complete=False, now=t0 + timedelta(hours=5))
    s = record_offers(db, run, shop, [_offer("B1", 30)], "spapi_item_offers", complete=True, now=t0 + timedelta(hours=6))
    assert s["not_listed"] == 0
    assert len(db.scalars(select(PriceObservation)).all()) == 3


def test_same_price_after_days_without_readings_opens_a_new_row_and_no_event(tmp_path):
    from sqlalchemy import text
    from tri.db.models import Product, ProductVariant, RetailerListing
    from tri.modules.notifications.detect import detect_events
    init_db(f"sqlite:///{tmp_path / 'g.db'}")
    db = get_session()
    shop = Retailer(name="Amazon", domain="amazon.es")
    p = Product(source="t", product_key="/a/", model="A", official_url="u", status="active")
    run = ScrapingRun(module="price_monitor")
    db.add_all([shop, p, run])
    db.flush()
    v = ProductVariant(product=p, variant_key="default")
    db.add(v)
    db.flush()
    db.add(RetailerListing(variant_id=v.id, retailer_id=shop.id, original_url="x", link_type="product", found_on="both", asin="b0abc"))
    db.commit()
    t0 = datetime(2026, 12, 18, 10, tzinfo=timezone.utc)
    for hours in (0, 30, 100):       # 30 h: still the same row; 70 h more: nobody looked
        s = record_offers(db, run, shop, [_offer("B0ABC", 30)], "test", complete=True, now=t0 + timedelta(hours=hours))
        db.commit()
    assert (s["unchanged"], s["changed"], s["new"]) == (1, 0, 0)
    rows = db.execute(text("SELECT price, checks FROM web_price_history ORDER BY observation_id")).all()
    assert [(float(r[0]), r[1]) for r in rows] == [(30.0, 2), (30.0, 1)]
    events = detect_events(db, now=t0 + timedelta(hours=101))
    assert not [k for k in events if k.startswith("price") and events[k]]
