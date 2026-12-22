"""Hourly monitor run: read each allowed source, store changes in price_observations, report the rest.

History is stored as change intervals (see ``PriceObservation``): an unchanged offer only moves the latest
row's ``last_seen_at``; a change opens a new row. After more than ``MAX_GAP`` without readings a new row is
opened even if the values are the same, so the history never claims a value for days nobody looked. An offer that vanishes from a complete store catalogue gets
a ``not_listed`` row. If a catalogue read fails part-way, nothing is marked as vanished (an extraction
failure is not evidence that the product is gone).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional

from sqlalchemy import func, select

from tri.core.http import PoliteClient
from tri.db.models import PriceObservation, Retailer, RetailerListing, ScrapingRun, utcnow
from tri.db.session import get_session, init_db
from tri.modules.price_monitor import tapo_store
from tri.modules.price_monitor.sources import MONITORED_RETAILERS, source_for

log = logging.getLogger(__name__)

COMPARED = ("price", "regular_price", "recommended_price", "availability", "seller", "on_promo", "promo_labels")

MAX_GAP = timedelta(hours=36)    # longer than a night or a failed run of any monitor


def _after_gap(last: PriceObservation, now: datetime) -> bool:
    seen = last.last_seen_at
    return now - (seen if seen.tzinfo else seen.replace(tzinfo=timezone.utc)) > MAX_GAP


def _num(v) -> Optional[float]:
    return None if v is None else round(float(v), 2)


def _values(o) -> tuple:
    return (_num(o.price), _num(o.regular_price), _num(o.recommended_price), o.availability, o.seller, o.on_promo,
            sorted(o.promo_labels or []))


def latest_by_offer(db, retailer_id: int, source: str) -> dict[str, PriceObservation]:
    """Latest observation of each offer of a retailer from one source (one query). Each source keeps its own history:
    an API and a page show different fields, so comparing one with the other would record changes that never happened."""
    sub = (select(PriceObservation.offer_key, func.max(PriceObservation.id).label("mid"))
           .where(PriceObservation.retailer_id == retailer_id, PriceObservation.source == source)
           .group_by(PriceObservation.offer_key).subquery())
    rows = db.scalars(select(PriceObservation).join(sub, PriceObservation.id == sub.c.mid)).all()
    return {r.offer_key: r for r in rows}


def record_offers(db, run: ScrapingRun, retailer: Retailer, offers: Iterable, source: str,
                  complete: bool, now: Optional[datetime] = None) -> dict:
    """Store one reading of a retailer's offers. ``complete``: the reading covers the whole catalogue."""
    now = now or utcnow()
    listings = {l.retailer_product_id: l.id for l in db.scalars(
        select(RetailerListing).where(RetailerListing.retailer_id == retailer.id,
                                      RetailerListing.active.is_(True),
                                      RetailerListing.retailer_product_id.is_not(None)))}
    latest = latest_by_offer(db, retailer.id, source)
    stats = {"offers": 0, "new": 0, "changed": 0, "unchanged": 0, "not_listed": 0, "linked_to_wtb": 0,
             "price_changes": 0, "stock_changes": 0, "promo_changes": 0}
    seen = set()
    for o in offers:
        if o.offer_key in seen:
            continue
        seen.add(o.offer_key)
        stats["offers"] += 1
        listing_id = o.listing_id or listings.get(o.offer_key) or listings.get(o.handle)
        stats["linked_to_wtb"] += listing_id is not None
        last = latest.get(o.offer_key)
        same = last is not None and _values(last) == _values(o)
        if same and not _after_gap(last, now):
            last.last_seen_at, last.checks, last.last_run_id = now, (last.checks or 1) + 1, run.id
            if listing_id and not last.listing_id:
                last.listing_id = listing_id
            stats["unchanged"] += 1
            continue
        if last is None:
            stats["new"] += 1
        elif same:
            stats["unchanged"] += 1
        else:
            stats["changed"] += 1
            stats["price_changes"] += _num(last.price) != _num(o.price)
            stats["stock_changes"] += last.availability != o.availability
            stats["promo_changes"] += (last.on_promo != o.on_promo or _num(last.regular_price) != _num(o.regular_price))
        db.add(PriceObservation(
            retailer_id=retailer.id, listing_id=listing_id, offer_key=o.offer_key, offer_url=o.url, title=o.title,
            sku=o.sku, gtin=o.gtin, currency=o.currency, price=o.price, regular_price=o.regular_price,
            recommended_price=o.recommended_price, seller=o.seller, on_promo=o.on_promo,
            discount_pct=o.discount_pct, promo_labels=o.promo_labels or None, availability=o.availability,
            evidence=o.evidence or None, source=source, first_seen_at=now, last_seen_at=now, checks=1,
            first_run_id=run.id, last_run_id=run.id))
    if complete:
        for key, last in latest.items():
            if key in seen or last.availability == "not_listed":
                continue
            db.add(PriceObservation(
                retailer_id=retailer.id, listing_id=last.listing_id, offer_key=key, offer_url=last.offer_url,
                title=last.title, sku=last.sku, gtin=last.gtin, currency=last.currency, availability="not_listed",
                source=source, first_seen_at=now, last_seen_at=now, checks=1, first_run_id=run.id,
                last_run_id=run.id))
            stats["not_listed"] += 1
    return stats


def run_monitor(retailers: Optional[list[str]] = None) -> dict:
    init_db()
    db = get_session()
    wanted = retailers or list(MONITORED_RETAILERS)
    run = ScrapingRun(module="price_monitor", params={"retailers": wanted})
    db.add(run)
    db.commit()
    http = PoliteClient(cache=False)
    report: dict = {}
    failed = False
    for name in wanted:
        src = source_for(name)
        if src.method is None:
            report[name] = {"status": "no_source", "reason": src.reason, "next_step": src.next_step}
            continue
        retailer = db.scalar(select(Retailer).where(Retailer.name == name))
        if retailer is None:
            report[name] = {"status": "error", "reason": "La tienda no está en la base de datos (init-db / catálogo)."}
            failed = True
            continue
        extra = {}
        if src.method == "tapo_store_products_json":
            offers, error = tapo_store.fetch_offers(http)
            source = tapo_store.SOURCE
        elif src.method == "spapi_item_offers":
            from tri.modules.amazon_vendor import pricing
            client, marketplace_id, reason = pricing.seller_client()
            if client is None:
                report[name] = {"status": "failed", "error": reason}   # it has a source, but it is not configured
                failed = True
                continue
            offers, error, extra = pricing.read_amazon(db, run, retailer, client, marketplace_id)
            source = pricing.SOURCE
        else:  # pragma: no cover - guarded by sources.py
            raise ValueError(src.method)
        stats = record_offers(db, run, retailer, offers, source, complete=error is None)
        db.commit()
        status = "ok" if error is None else ("partial" if offers else "failed")
        failed |= status != "ok"
        report[name] = {"status": status, **({"error": error} if error else {}), **stats, **extra}
        log.info("Price monitor %s: %s", name, report[name])
    read = any(r["status"] in ("ok", "partial") for r in report.values())
    run.status = "completed" if not failed else "partial" if read else "failed"
    run.finished_at, run.stats = utcnow(), report
    db.commit()
    return {"run_id": run.id, "requests": http.requests_made, "retailers": report}
