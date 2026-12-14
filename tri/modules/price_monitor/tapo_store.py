"""Tienda Oficial Tapo (es.store.tapo.com, Shopify): every product's price, compare-at price and stock.

Reads the public ``/products.json`` catalogue (allowed by robots.txt) page by page, 250 products per page,
with the shared polite client (robots.txt, 2-3 s between requests, retries). No product page is requested.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Optional

STORE = "https://es.store.tapo.com"
PAGE_SIZE = 250
MAX_PAGES = 20
SOURCE = "tapo_store_products_json"

# Store tags that the shop uses to mark offers (kept as the shop writes them).
PROMO_TAG = re.compile(r"\b(oferta|ofertas|promo\w*|descuento|rebajas?|black friday|cyber monday|outlet|chollo)\b", re.I)


@dataclass
class Offer:
    offer_key: str
    handle: str
    url: str
    title: Optional[str]
    sku: Optional[str]
    gtin: Optional[str]
    price: Optional[float]
    regular_price: Optional[float]
    availability: Optional[str]
    promo_labels: list = field(default_factory=list)
    currency: str = "EUR"

    @property
    def on_promo(self) -> Optional[bool]:
        if self.price is None:
            return None
        return bool(self.regular_price is not None and self.regular_price > self.price) or bool(self.promo_labels)

    @property
    def discount_pct(self) -> Optional[float]:
        if self.price is None or self.regular_price is None or self.regular_price <= self.price:
            return None
        return round((1 - self.price / self.regular_price) * 100, 1)


def _money(v) -> Optional[float]:
    if v in (None, ""):
        return None
    try:
        return round(float(v), 2)
    except (TypeError, ValueError):
        return None


def parse_products_json(text: str) -> list[Offer]:
    """One Offer per product variant. Single-variant products use the handle alone as key, so the key
    matches the handle stored in the Where to Buy listing (retailer_product_id)."""
    data = json.loads(text)
    offers: list[Offer] = []
    for p in data.get("products") or []:
        handle = p.get("handle")
        if not handle:
            continue
        variants = p.get("variants") or []
        tags = p.get("tags") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",") if t.strip()]
        labels = [t for t in tags if PROMO_TAG.search(t)]
        for v in variants:
            multi = len(variants) > 1
            title = p.get("title")
            if multi and v.get("title") and v["title"] != "Default Title":
                title = f"{title} · {v['title']}"
            avail = v.get("available")
            offers.append(Offer(
                offer_key=f"{handle}?variant={v['id']}" if multi else handle,
                handle=handle,
                url=f"{STORE}/products/{handle}" + (f"?variant={v['id']}" if multi else ""),
                title=title,
                sku=v.get("sku") or None,
                gtin=v.get("barcode") or None,
                price=_money(v.get("price")),
                regular_price=_money(v.get("compare_at_price")),
                availability=None if avail is None else ("in_stock" if avail else "out_of_stock"),
                promo_labels=labels,
            ))
    return offers


def fetch_offers(http) -> tuple[list[Offer], Optional[str]]:
    """All offers of the store, or (partial list, error) when a page could not be read."""
    offers: list[Offer] = []
    for page in range(1, MAX_PAGES + 1):
        res = http.get(f"{STORE}/products.json?limit={PAGE_SIZE}&page={page}", use_cache=False)
        if not res.ok:
            why = "robots.txt" if res.disallowed else (res.error or f"HTTP {res.status}")
            return offers, f"página {page}: {why}" + (" (bloqueo, no se rodea)" if res.blocked else "")
        try:
            batch = parse_products_json(res.text)
        except ValueError as e:
            return offers, f"página {page}: JSON no válido ({e})"
        if not batch:
            return offers, None
        offers.extend(batch)
        if len(json.loads(res.text).get("products") or []) < PAGE_SIZE:
            return offers, None
    return offers, f"más de {MAX_PAGES} páginas: lectura cortada"
