"""Hourly price, stock and promotion reading of Amazon.es, PcComponentes, El Corte Inglés, MediaMarkt and Leroy Merlin from a
normal browser on a computer in Spain (these retailers block cloud servers).

How it behaves (agreed for TRI):
- One browser (Microsoft Edge on Windows) with its own profile, one tab, public product pages only: no sign-in,
  no cart, no forms. Non-essential cookies are rejected when the banner offers it.
- robots.txt of each retailer is respected. Pages are read in turns across retailers with a random pause
  (default 8-20 s) between pages, so each retailer sees one page every ~1-1.5 minutes.
- A captcha, challenge or 403 is never solved or bypassed: that retailer is left alone for the rest of the run.
- Each run lasts a fixed time (default 45 min) and continues where the last one stopped: products never read
  first, then the ones read longest ago. Not every product is read every hour (see docs/price_monitor.md).
- Results go only to TRI_DATABASE_URL (Supabase); the public repository's data/tri.db is refused.
"""
from __future__ import annotations

import logging
import os
import random
import time
from datetime import timedelta
from pathlib import Path
from typing import Optional
from urllib.parse import urlsplit

from sqlalchemy import func, select

from tri.config import ROOT, settings
from tri.core.http import PoliteClient
from tri.db.models import ListingObservation, PriceObservation, Retailer, RetailerListing, ScrapingRun, utcnow
from tri.db.session import get_session, init_db, save
from tri.modules.price_monitor.browser_parsers import amazon_offer, page_content, parse_jsonld_page
from tri.modules.price_monitor.pipeline import record_offers

log = logging.getLogger(__name__)

HERE = Path(__file__).resolve().parent
EXTRACT_JS = (HERE / "extract_offer.js").read_text(encoding="utf-8")
PROFILE_DIR = ROOT / "data" / "price_browser_profile"   # git-ignored
SOURCE = "pc_browser"
BROWSER_RETAILERS = ("Amazon", "PcComponentes", "El Corte Inglés", "MediaMarkt", "Leroy Merlin")
CONTENT_RETAILERS = ("MediaMarkt",)      # content and reviews are read too, in the same page view as the price
CONTENT_REFRESH = timedelta(hours=24)    # unchanged content is confirmed once a day
AMAZON_DP = "https://www.amazon.es/dp/"
# "Reject" buttons of the cookie banners (privacy-preserving choice). Accept is never clicked.
COOKIE_REJECT = ("#sp-cc-rejectall-link", "#onetrust-reject-all-handler", "#pwa-consent-layer-deny-all-button",
                 "[data-test='pwa-consent-layer-deny-all']", "#cookiesrejectAll", "button#cookiesReject",
                 "button:has-text('Rechazar todas')", "button:has-text('Rechazar')")


class LocalDatabaseRefused(RuntimeError):
    pass


def targets(db, retailer: Retailer) -> list[dict]:
    """Pages to read for one retailer, never read first, then least recently read."""
    rows = db.scalars(select(RetailerListing).where(
        RetailerListing.retailer_id == retailer.id, RetailerListing.active.is_(True),
        RetailerListing.link_type == "product").order_by(RetailerListing.id)).all()
    out, seen = [], set()
    for l in rows:
        if retailer.name == "Amazon":
            if not l.asin:
                continue
            key, url = l.asin.upper(), AMAZON_DP + l.asin.upper()
        else:
            url = l.final_url or l.clean_url or l.original_url
            key = l.retailer_product_id or url
        if key in seen:
            continue
        seen.add(key)
        out.append({"key": key, "url": url, "listing_id": l.id})
    last = dict(db.execute(select(PriceObservation.offer_key, func.max(PriceObservation.last_seen_at))
                           .where(PriceObservation.retailer_id == retailer.id, PriceObservation.source == SOURCE)
                           .group_by(PriceObservation.offer_key)).all())
    out.sort(key=lambda t: (t["key"] in last, str(last.get(t["key"]) or "")))
    return out


def record_content(db, run, retailer: Retailer, offer) -> int:
    """Content and reviews of the page just read -> one ``ListingObservation`` per listing that links to it.
    A new row only when something changed or the last one is a day old. Returns the rows added."""
    if not offer.content:
        return 0
    now, added = utcnow(), 0
    for l in db.scalars(select(RetailerListing).where(
            RetailerListing.retailer_id == retailer.id, RetailerListing.active.is_(True),
            RetailerListing.link_type == "product")):
        if (l.retailer_product_id or l.final_url or l.clean_url or l.original_url) != offer.offer_key:
            continue
        last = db.scalars(select(ListingObservation).where(
            ListingObservation.listing_id == l.id, ListingObservation.method == SOURCE)
            .order_by(ListingObservation.id.desc()).limit(1)).first()
        if last is not None and all(getattr(last, k) == v for k, v in offer.content.items()):
            seen = last.observed_at if last.observed_at.tzinfo else last.observed_at.replace(tzinfo=now.tzinfo)
            if now - seen < CONTENT_REFRESH:
                continue
        db.add(ListingObservation(
            listing_id=l.id, run_id=run.id, observed_at=now, status="ok", method=SOURCE, page_url=offer.url,
            currency=offer.currency, price=offer.price, regular_price=offer.regular_price,
            recommended_price=offer.recommended_price, availability=offer.availability, gtin=offer.gtin,
            **offer.content))
        added += 1
    return added


def _reject_cookies(page) -> None:
    for sel in COOKIE_REJECT:
        try:
            el = page.query_selector(sel)
            if el and el.is_visible():
                el.click(timeout=3000)
                page.wait_for_timeout(random.randint(600, 1400))
                return
        except Exception:
            continue


def _scroll_a_bit(page) -> None:
    for _ in range(random.randint(1, 3)):
        page.mouse.wheel(0, random.randint(300, 900))
        page.wait_for_timeout(random.randint(400, 1100))


def read_page(page, retailer: str, t: dict) -> tuple[str, Optional[object], Optional[str]]:
    """(status, offer, detail). status: ok | no_data | blocked | not_found | error."""
    resp = page.goto(t["url"], wait_until="domcontentloaded", timeout=45000)
    page.wait_for_timeout(random.randint(2500, 4500))
    _reject_cookies(page)
    http = resp.status if resp is not None else None
    if retailer == "Amazon":
        from tri.modules.amazon_pages import parsers as az
        from tri.modules.amazon_pages.pipeline import EXTRACT_JS as AMAZON_JS
        raw = page.evaluate(AMAZON_JS)
        if raw.get("captcha"):
            return "blocked", None, "captcha"
        if raw.get("not_found") or http == 404:
            return "not_found", None, f"HTTP {http}"
        _scroll_a_bit(page)
        offer = amazon_offer(az.parse_page(raw), t["key"], t["url"])
    else:
        raw = page.evaluate(EXTRACT_JS)
        if raw.get("challenge") or http in (403, 429):
            return "blocked", None, f"HTTP {http}, reto anti-bot" if raw.get("challenge") else f"HTTP {http}"
        if http in (404, 410) or raw.get("not_found"):
            return "not_found", None, f"HTTP {http}"
        _scroll_a_bit(page)
        offer = parse_jsonld_page(raw)
        if offer is not None and retailer in CONTENT_RETAILERS:
            offer.content = page_content(raw)
    if offer is None or offer.price is None and offer.availability is None:
        return "no_data", None, "La página no muestra precio ni disponibilidad reconocibles"
    offer.offer_key, offer.listing_id = t["key"], t["listing_id"]
    return "ok", offer, None


def run_status(stats: dict) -> str:
    """failed: pages were tried and none gave a price; partial: some shop stopped or gave nothing."""
    tried = [s for s in stats.values() if s.get("read") or s.get("status") == "error"]
    if tried and not any(s.get("ok") for s in tried):
        return "failed"
    return "partial" if any(s.get("stopped") or not s.get("ok") for s in tried) else "completed"


def run_browser_monitor(minutes: float = 45, retailers: Optional[list[str]] = None, headless: bool = True,
                        channel: Optional[str] = None, delay: tuple[float, float] = (8, 20),
                        max_pages: Optional[int] = None, allow_local_db: bool = False) -> dict:
    if settings.database_url.endswith(str(ROOT / "data" / "tri.db")) and not allow_local_db:
        raise LocalDatabaseRefused(
            "TRI_DATABASE_URL no está configurada. Los precios se guardan solo en Supabase, no en data/tri.db "
            "(repositorio público). Añade TRI_DATABASE_URL al archivo .env o usa --allow-local-db.")
    from playwright.sync_api import sync_playwright

    init_db()
    db = get_session()
    names = [r for r in (retailers or BROWSER_RETAILERS)]
    run = ScrapingRun(module="price_monitor_browser", params={"retailers": names, "minutes": minutes,
                                                             "delay": list(delay), "max_pages": max_pages})
    db.add(run)
    db.commit()
    robots = PoliteClient(cache=False)
    queues, shops, stats = {}, {}, {}
    for name in names:
        shop = db.scalar(select(Retailer).where(Retailer.name == name))
        if shop is None:
            stats[name] = {"status": "error", "detail": "La tienda no está en la base de datos"}
            continue
        shops[name], queues[name] = shop, targets(db, shop)
        stats[name] = {"pages": len(queues[name]), "read": 0, "ok": 0, "no_data": 0, "not_found": 0, "error": 0,
                       "robots": 0, "changed_or_new": 0, "stopped": None}
    deadline = time.monotonic() + minutes * 60
    pages_done = 0
    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    exe = os.environ.get("TRI_BROWSER_PATH") or None   # optional: a browser binary instead of --channel
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(PROFILE_DIR), headless=headless, channel=None if exe else channel, executable_path=exe,
            locale="es-ES", timezone_id="Europe/Madrid",
            viewport={"width": random.choice([1366, 1440, 1536, 1600]), "height": random.choice([800, 864, 900])})
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        try:
            while time.monotonic() < deadline and any(queues.values()):
                if max_pages and pages_done >= max_pages:
                    break
                for name in list(queues):
                    if not queues[name] or time.monotonic() >= deadline or (max_pages and pages_done >= max_pages):
                        continue
                    t = queues[name].pop(0)
                    s = stats[name]
                    if not robots.allowed(t["url"]):
                        s["robots"] += 1
                        continue
                    if pages_done:
                        time.sleep(random.uniform(*delay))
                    pages_done += 1
                    s["read"] += 1
                    try:
                        status, offer, detail = read_page(page, name, t)
                    except Exception as e:      # one bad page never stops the run
                        db.rollback()
                        status, offer, detail = "error", None, f"{type(e).__name__}: {str(e).splitlines()[0][:200]}"
                    if status == "blocked":
                        s["stopped"] = f"{detail} en {urlsplit(t['url']).path[:80]}: no se rodea; se sigue en la próxima ejecución"
                        log.warning("%s bloquea (%s): se deja de leer en esta ejecución", name, detail)
                        queues[name] = []
                        continue
                    s[status] += 1
                    if offer is not None:
                        def store():
                            r = record_offers(db, run, shops[name], [offer], SOURCE, complete=False)
                            n = record_content(db, run, shops[name], offer)
                            db.commit()
                            return r["new"] + r["changed"], n
                        changed, content = save(db, store)
                        s["changed_or_new"] += changed
                        s["content"] = s.get("content", 0) + content
                        log.info("%s %s · %s € · %s · %s", name, t["key"][:40], offer.price, offer.availability,
                                 "promo" if offer.on_promo else "-")
                    elif detail:
                        log.info("%s %s · %s · %s", name, t["key"][:40], status, detail)
        finally:
            ctx.close()
    def finish():
        run.finished_at, run.stats = utcnow(), stats
        run.status = run_status(stats)
        db.commit()
    save(db, finish)
    return {"run_id": run.id, "status": run.status, "pages_read": pages_done, "retailers": stats}
