"""Notifications: change detection, per-user topics / filters / timing / channels, email grouping."""
import re
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select

from tri.db.models import (AmazonPageObservation, Brand, NotificationDelivery, NotificationEvent,
                           NotificationSettings, NotificationSubscription, Product, ProductVariant, Retailer,
                           RetailerListing, ScrapingRun, UrlHistory)
from tri.db.session import get_session, init_db
from tri.modules.notifications.deliver import compose, fan_out, send_due_emails
from tri.modules.notifications.detect import detect_events
from tri.modules.notifications.schedule import due_at
from tri.modules.notifications.topics import TOPICS
from tri.modules.price_monitor.offers import Offer
from tri.modules.price_monitor.pipeline import record_offers

UTC = timezone.utc
T0 = datetime(2026, 12, 14, 10, tzinfo=UTC)


def _offer(key, price, regular=None, avail="in_stock", listing_id=None):
    return Offer(offer_key=key, handle=key, url=f"https://es.store.tapo.com/products/{key}", title=key, sku=None,
                 gtin=None, price=price, regular_price=regular, availability=avail, listing_id=listing_id)


def _db(tmp_path):
    init_db(f"sqlite:///{tmp_path / 'n.db'}")
    db = get_session()
    brand = Brand(name="Tapo")
    shop = Retailer(name="Tienda Oficial Tapo", domain="es.store.tapo.com", is_official_store=True)
    amazon = Retailer(name="Amazon", domain="amazon.es")
    db.add_all([brand, shop, amazon])
    db.flush()
    p = Product(source="tapo", product_key="/c200", brand_id=brand.id, model="Tapo C200", status="active",
                official_url="https://www.tapo.com/es/product/c200/")
    db.add(p)
    db.flush()
    v = ProductVariant(product_id=p.id, variant_key="default")
    db.add(v)
    db.flush()
    l_shop = RetailerListing(variant_id=v.id, retailer_id=shop.id, original_url="https://es.store.tapo.com/products/c200",
                             link_type="product", found_on="detail")
    l_amz = RetailerListing(variant_id=v.id, retailer_id=amazon.id, original_url="https://www.amazon.es/dp/B07XLML2YS",
                            asin="B07XLML2YS", link_type="product", found_on="detail")
    db.add_all([l_shop, l_amz])
    db.commit()
    return db, shop, p, l_shop


def _user(db, uid, addr, topics, **kw):
    db.add(NotificationSettings(user_id=uid, email=addr, digest_hour=kw.pop("hour", 8),
                                digest_weekday=kw.pop("weekday", 0), timezone="Europe/Madrid"))
    db.flush()
    for t in topics:
        db.add(NotificationSubscription(user_id=uid, topic=t, **kw))
    db.commit()


def test_due_at_follows_frequency_and_madrid_time():
    t = datetime(2026, 12, 15, 9, 30, tzinfo=UTC)          # 10:30 in Madrid (CET)
    assert due_at("instant", t) == t
    assert due_at("daily", t, hour=8) == datetime(2026, 12, 16, 7, tzinfo=UTC)    # tomorrow 08:00 Madrid
    assert due_at("daily", t, hour=18) == datetime(2026, 12, 15, 17, tzinfo=UTC)  # today 18:00 Madrid
    assert due_at("weekly", t, hour=8, weekday=0) == datetime(2026, 12, 21, 7, tzinfo=UTC)  # next Monday
    summer = datetime(2026, 7, 1, 3, tzinfo=UTC)
    assert due_at("daily", summer, hour=8) == datetime(2026, 7, 1, 6, tzinfo=UTC)  # CEST = UTC+2


def test_price_stock_and_promo_changes_become_events(tmp_path):
    db, shop, p, listing = _db(tmp_path)
    run = ScrapingRun(module="price_monitor")
    db.add(run)
    db.commit()
    detect_events(db)   # first run: cursors start at the end, nothing old is reported
    lid = listing.id
    record_offers(db, run, shop, [_offer("c200", 30, listing_id=lid)], "test", complete=True, now=T0)
    record_offers(db, run, shop, [_offer("c200", 25, 30, listing_id=lid)], "test", complete=True, now=T0 + timedelta(hours=1))
    record_offers(db, run, shop, [_offer("c200", 25, 30, "out_of_stock")], "test", complete=True,
                  now=T0 + timedelta(hours=2))
    record_offers(db, run, shop, [_offer("c200", 32, None, "in_stock")], "test", complete=True,
                  now=T0 + timedelta(hours=3))
    db.commit()
    created = detect_events(db)
    assert created == {"price_drop": 1, "promo_start": 1, "out_of_stock": 1, "back_in_stock": 1, "price_rise": 1,
                       "promo_end": 1}
    drop = db.scalars(select(NotificationEvent).where(NotificationEvent.topic == "price_drop")).one()
    assert (drop.change_pct, drop.brand, drop.product_id, drop.retailer) == (-16.7, "Tapo", p.id, "Tienda Oficial Tapo")
    assert drop.title == "Tapo C200: baja de precio en Tienda Oficial Tapo" and "30,00 € → 25,00 €" in drop.body
    assert detect_events(db) == {}   # nothing new, nothing repeated


def test_links_buybox_and_failed_runs(tmp_path):
    db, shop, p, listing = _db(tmp_path)
    detect_events(db)
    run = ScrapingRun(module="tplink_es_catalogue", status="failed", started_at=datetime.now(UTC))
    db.add(run)
    db.flush()
    db.add_all([UrlHistory(listing_id=listing.id, run_id=run.id, event="added", new_value="https://x"),
                UrlHistory(listing_id=listing.id, event="status_changed", old_value="verified", new_value="broken"),
                UrlHistory(listing_id=listing.id, event="final_url_changed", old_value="a", new_value="b")])
    for seller, own in (("Amazon.es", True), ("Amazon.es", True), ("Tienda Pepe", False)):
        db.add(AmazonPageObservation(asin="B07XLML2YS", status="ok", has_buybox=True, buybox_seller=seller,
                                     sold_by_amazon=own, price=29.99))
    db.add(AmazonPageObservation(asin="B07XLML2YS", status="captcha"))
    db.commit()
    created = detect_events(db)
    assert created == {"link_added": 1, "link_broken": 1, "buybox_change": 1, "job_failed": 1}
    bb = db.scalars(select(NotificationEvent).where(NotificationEvent.topic == "buybox_change")).one()
    assert bb.severity == "warning" and bb.product_id == p.id and "Amazon.es a Tienda Pepe" in bb.title


def test_buybox_to_official_store_is_not_lost(tmp_path):
    db, *_ = _db(tmp_path)
    detect_events(db)
    for seller, own in (("Amazon.es", True), ("TP-Link España Oficial", False)):
        db.add(AmazonPageObservation(asin="B0DFFPYNC7", status="ok", has_buybox=True, buybox_seller=seller,
                                     sold_by_amazon=own, price=39.66))
    db.commit()
    detect_events(db)
    bb = db.scalars(select(NotificationEvent).where(NotificationEvent.topic == "buybox_change")).one()
    assert bb.severity == "info"


def _events(db, *specs):
    out = []
    for i, (topic, brand, retailer, pct) in enumerate(specs):
        ev = NotificationEvent(topic=topic, dedup_key=f"k{i}", title=f"{topic} {i}", brand=brand, retailer=retailer,
                               change_pct=pct, detected_at=datetime(2026, 12, 15, 9, 30, tzinfo=UTC))
        db.add(ev)
        out.append(ev)
    db.commit()
    return out


def test_fan_out_respects_topics_filters_channels_and_timing(tmp_path):
    db, *_ = _db(tmp_path)
    _user(db, "ana", "ana@example.com", ["price_drop"], in_app=True, email=True, frequency="instant",
          brands=["Tapo"], min_change_pct=5)
    _user(db, "bob", "bob@example.com", ["price_drop", "link_removed"], in_app=True, email=False, frequency="daily",
          retailers=["Amazon"], hour=9)
    _events(db, ("price_drop", "Tapo", "Amazon", -10.0), ("price_drop", "Tapo", "Amazon", -2.0),
            ("price_drop", "TP-Link", "Amazon", -20.0), ("link_removed", None, "MediaMarkt", None),
            ("price_drop", None, "Tienda Oficial Tapo", -30.0))
    assert fan_out(db) == {"events": 5, "app": 4, "email": 1}
    rows = db.scalars(select(NotificationDelivery).order_by(NotificationDelivery.id)).all()
    got = sorted((d.user_id, d.channel, d.event.title) for d in rows)
    assert got == [("ana", "app", "price_drop 0"), ("ana", "email", "price_drop 0"),
                   ("bob", "app", "price_drop 0"), ("bob", "app", "price_drop 1"), ("bob", "app", "price_drop 2")]
    bob = [d for d in rows if d.user_id == "bob"][0]
    assert bob.due_at.replace(tzinfo=UTC) == datetime(2026, 12, 16, 8, tzinfo=UTC)   # 09:00 Madrid tomorrow
    assert fan_out(db)["events"] == 0   # already fanned out


class FakeMailer:
    sent = []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def send(self, to, subject, text, html=None):
        FakeMailer.sent.append((to, subject, text, html))


def test_due_emails_are_grouped_per_user_and_never_resent(tmp_path):
    db, *_ = _db(tmp_path)
    _user(db, "ana", "ana@example.com", ["price_drop", "out_of_stock"], in_app=False, email=True, frequency="instant")
    _events(db, ("price_drop", "Tapo", "Amazon", -10.0), ("out_of_stock", "Tapo", "Amazon", None))
    fan_out(db)
    FakeMailer.sent = []
    now = datetime(2026, 12, 15, 10, tzinfo=UTC)
    stats = send_due_emails(db, FakeMailer, now=now)
    assert (stats["sent_emails"], stats["items"]) == (1, 2)
    to, subject, text, html = FakeMailer.sent[0]
    assert to == "ana@example.com" and subject == "TRI · 2 avisos nuevos"
    assert "Bajadas de precio (1)" in text and "Sin stock (1)" in text and "<script" not in html
    assert send_due_emails(db, FakeMailer, now=now)["sent_emails"] == 0 and len(FakeMailer.sent) == 1


def test_without_smtp_emails_wait_then_expire(tmp_path):
    db, *_ = _db(tmp_path)
    _user(db, "ana", "ana@example.com", ["price_drop"], in_app=False, email=True, frequency="instant")
    _events(db, ("price_drop", "Tapo", "Amazon", -10.0))
    fan_out(db)
    assert send_due_emails(db, None, now=datetime(2026, 12, 15, 10, tzinfo=UTC))["waiting"] == 1
    assert send_due_emails(db, None, now=datetime(2026, 12, 20, 10, tzinfo=UTC))["expired"] == 1
    assert db.scalars(select(NotificationDelivery)).one().status == "expired"


def test_paused_or_disabled_users_get_nothing(tmp_path):
    db, *_ = _db(tmp_path)
    _user(db, "ana", "a@x", ["price_drop"], enabled=False)
    _user(db, "bob", "b@x", ["price_drop"])
    db.get(NotificationSettings, "bob").paused = True
    db.commit()
    _events(db, ("price_drop", "Tapo", "Amazon", -10.0))
    assert fan_out(db) == {"events": 1, "app": 0, "email": 0}


def test_email_text_escapes_data():
    ev = NotificationEvent(id=1, topic="price_drop", title="<b>X</b>", body="a & b", product_id=7)
    subject, text, html = compose([ev], "daily", web_url="https://tri.example/")
    assert subject == "TRI · Resumen diario: 1 aviso"
    assert "&lt;b&gt;X&lt;/b&gt;" in html and "a &amp; b" in html and "https://tri.example/#/product?id=7" in text


def test_web_topic_list_matches_python():
    js = (Path(__file__).parent.parent / "web" / "js" / "data" / "notifications.js").read_text(encoding="utf-8")
    block = js.split("export const TOPICS")[1].split("];")[0]
    assert re.findall(r'id: "([a-z_]+)"', block) == [t.id for t in TOPICS]


def test_titles_in_another_language_become_one_event_per_page(tmp_path):
    from tri.db.models import ListingObservation
    db, shop, p, listing = _db(tmp_path)
    detect_events(db)
    for title in ("Telecamera di videosorveglianza WiFi esterna con visione notturna",
                  "Telecamera di videosorveglianza WiFi esterna con visione notturna",
                  "Cámara de vigilancia WiFi exterior con visión nocturna"):
        db.add(ListingObservation(listing_id=listing.id, status="ok", title=title))
    db.commit()
    assert detect_events(db) == {"content_language": 1}
    ev = db.scalars(select(NotificationEvent).where(NotificationEvent.topic == "content_language")).one()
    assert (ev.new_value, ev.product_id, ev.retailer) == ("it", p.id, "Tienda Oficial Tapo")
    assert ev.title == "Tapo C200: ficha en italiano en Tienda Oficial Tapo"
