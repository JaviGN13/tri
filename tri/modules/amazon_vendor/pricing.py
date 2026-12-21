"""Amazon.es price and Buy Box of the Where to Buy ASINs, from the Seller Product Pricing API.

``getItemOffersBatch`` (20 ASINs per request) answers for any ASIN of the marketplace, not only for the
products the Seller account sells. For each ASIN it gives the featured offer ("Buy Box") and the lowest new
offers. Nothing is guessed: a value Amazon does not return stays NULL, and an API error is stored as an error
row (an extraction failure is not evidence that the product is unavailable).

Stored per reading:
  * ``price_observations`` (via the price monitor's ``record_offers``): price / seller history and alerts;
  * ``listing_observations`` (method ``spapi_pricing``) for each Amazon WTB listing of the ASIN, so the
    scorecard shows price and stock; the Buy Box holder goes in ``extra``.
"""
from __future__ import annotations

import logging
import os
from typing import Optional

from sqlalchemy import select

from tri.db.models import ListingObservation, Retailer, RetailerListing, ScrapingRun, utcnow
from tri.modules.amazon_vendor.client import RATE_LIMITS, SpApiClient, SpApiError
from tri.modules.amazon_vendor.config import ConfigError, load_config
from tri.modules.price_monitor.offers import Offer

log = logging.getLogger(__name__)

SOURCE = "spapi_item_offers"
METHOD = "spapi_pricing"
AMAZON_SELLER_ID = "A1AT7YVPFBWXBL"   # Amazon.es retail ("vendido por Amazon")
# Official brand stores on Amazon.es. The Seller account that authorised the app is not necessarily one of
# them, so ``MyOffer`` alone misses them and their Buy Box looked like a third party's.
BRAND_SELLERS = {
    "A3PETVL2VD28UK": "TP-Link España Oficial",
}
BATCH = 20
RATE_LIMITS.setdefault("getItemOffersBatch", (0.1, 1))


def _money(m) -> Optional[float]:
    try:
        return round(float(m["Amount"]), 2) if m and m.get("Amount") is not None else None
    except (TypeError, ValueError, KeyError):
        return None


def parse_offers(asin: str, payload: dict) -> dict:
    """One ASIN's getItemOffers payload -> price, Buy Box holder and offer counts."""
    summary = payload.get("Summary") or {}
    offers = payload.get("Offers") or []
    winner = next((o for o in offers if o.get("IsBuyBoxWinner")), None)
    total = summary.get("TotalOfferCount")
    if total is None:
        total = len(offers)
    price = None
    if winner:
        lp, sh = _money(winner.get("ListingPrice")), _money(winner.get("Shipping")) or 0.0
        price = round(lp + sh, 2) if lp is not None else None
    if price is None:
        bb = next((b for b in summary.get("BuyBoxPrices") or [] if str(b.get("condition", "New")).lower() == "new"), None)
        price = _money((bb or {}).get("LandedPrice")) if winner else None
    seller_id = winner.get("SellerId") if winner else None
    if winner is None:
        buybox = "none"
    elif seller_id == AMAZON_SELLER_ID:
        buybox = "amazon"
    elif seller_id in BRAND_SELLERS or winner.get("MyOffer"):
        buybox = "brand"     # an official TP-Link store, or the Seller account that authorised the app
    else:
        buybox = "third_party"
    prices = [p for p in ((_money(o.get("ListingPrice")) or 0) + (_money(o.get("Shipping")) or 0) for o in offers) if p]
    return {
        "asin": asin, "price": price, "buybox": buybox, "buybox_seller_id": seller_id,
        "fba": bool(winner.get("IsFulfilledByAmazon")) if winner else None,
        "offers": total, "lowest_price": min(prices) if prices else None,
        "availability": "in_stock" if total else "out_of_stock",
    }


def fetch(client: SpApiClient, marketplace_id: str, asins: list[str]
          ) -> tuple[dict[str, dict], dict[str, str], dict[str, str]]:
    """Read the ASINs in batches. Returns (results, errors, rejected), the last two as messages by ASIN.

    ``rejected``: Amazon answered 400/404 for that ASIN (not a valid item on this marketplace). That is
    Amazon's answer about the ASIN, not a failed reading, so it does not mark the run as failed.
    """
    results, errors, rejected = {}, {}, {}
    for i in range(0, len(asins), BATCH):
        chunk = asins[i:i + BATCH]
        body = {"requests": [{"uri": f"/products/pricing/v0/items/{a}/offers", "method": "GET",
                              "MarketplaceId": marketplace_id, "ItemCondition": "New", "CustomerType": "Consumer"}
                             for a in chunk]}
        try:
            data = client.request("getItemOffersBatch", "POST", "/batches/products/pricing/v0/itemOffers", json=body)
        except SpApiError as exc:
            for a in chunk:
                errors[a] = f"HTTP {exc.status} {exc.code or ''}".strip()
            if exc.unauthorised:
                break
            continue
        for a, resp in zip(chunk, data.get("responses") or []):
            status = (resp.get("status") or {}).get("statusCode")
            payload = (resp.get("body") or {}).get("payload")
            asin = ((resp.get("request") or {}).get("Asin") or (payload or {}).get("ASIN") or a).upper()
            if status == 200 and payload is not None:
                results[asin] = parse_offers(asin, payload)
            else:
                errs = (resp.get("body") or {}).get("errors") or [{}]
                msg = f"HTTP {status} {errs[0].get('code') or ''}".strip()
                (rejected if status in (400, 404) else errors)[asin] = msg
    return results, errors, rejected


def seller_client(env=os.environ) -> tuple[Optional[SpApiClient], Optional[str], Optional[str]]:
    """(client, marketplace_id, reason when there is none). Uses only the Seller app credentials."""
    try:
        cfg = load_config(env)
    except ConfigError as exc:
        return None, None, f"Credenciales SP-API incompletas: {exc}"
    seller = next((a for a in cfg.accounts if a.kind == "seller"), None)
    if seller is None:
        return None, None, "Faltan los secrets de la app de Seller (SELLER_* o *_SC)."
    return SpApiClient(cfg, seller), cfg.marketplace_id, None


def amazon_listings(db, retailer: Retailer) -> dict[str, list[RetailerListing]]:
    out: dict[str, list[RetailerListing]] = {}
    for l in db.scalars(select(RetailerListing).where(RetailerListing.retailer_id == retailer.id,
                                                      RetailerListing.active.is_(True),
                                                      RetailerListing.asin.is_not(None))):
        out.setdefault(l.asin.strip().upper(), []).append(l)
    return out


def read_amazon(db, run: ScrapingRun, retailer: Retailer, client: SpApiClient, marketplace_id: str
                ) -> tuple[list[Offer], Optional[str], dict]:
    """Read every Amazon WTB ASIN; write listing_observations; return offers for price_observations."""
    by_asin = amazon_listings(db, retailer)
    results, errors, rejected = fetch(client, marketplace_id, sorted(by_asin))
    now = utcnow()
    offers = []
    for asin, listings in by_asin.items():
        r, err = results.get(asin), errors.get(asin)
        for l in listings:
            if r is None:
                status = "not_found" if asin in rejected else "error"
                detail = (f"Amazon no reconoce este ASIN en Amazon.es ({rejected[asin]})" if asin in rejected
                          else f"Product Pricing API: {err or 'sin respuesta'}")
                db.add(ListingObservation(listing_id=l.id, run_id=run.id, observed_at=now, status=status,
                                          status_detail=detail, method=METHOD, page_url=l.clean_url))
                continue
            db.add(ListingObservation(
                listing_id=l.id, run_id=run.id, observed_at=now, status="ok", method=METHOD, page_url=l.clean_url,
                currency="EUR", price=r["price"], availability=r["availability"],
                extra={k: r[k] for k in ("buybox", "buybox_seller_id", "fba", "offers", "lowest_price")}))
        if r is not None:
            offers.append(Offer(
                offer_key=asin, url=f"https://www.amazon.es/dp/{asin}", price=r["price"],
                availability=r["availability"],
                seller=("Amazon" if r["buybox"] == "amazon" else BRAND_SELLERS.get(r["buybox_seller_id"])
                        or ("TP-Link (Seller)" if r["buybox"] == "brand" else r["buybox_seller_id"])),
                evidence={k: r[k] for k in ("buybox", "buybox_seller_id", "offers", "lowest_price")},
                listing_id=listings[0].id))
    error = None
    if errors:
        error = f"{len(errors)} de {len(by_asin)} ASIN sin respuesta (p. ej. {next(iter(errors.values()))})"
    stats = {"asins": len(by_asin), "read": len(results), "errors": len(errors),
             "rejected_asins": sorted(rejected),
             "buybox": {k: sum(1 for r in results.values() if r["buybox"] == k)
                        for k in ("amazon", "brand", "third_party", "none")}}
    return offers, error, stats
