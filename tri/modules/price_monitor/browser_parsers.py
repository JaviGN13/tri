"""Turn what a product page shows (extract_offer.js, Amazon extract.js) into an ``Offer``. Pure functions, tested.

Rules: only values the page shows; anything missing stays None. A struck-through price labelled "PVPR" is the
recommended price, not a previous price, so it does not by itself make the offer a promotion.
"""
from __future__ import annotations

import re
from typing import Iterable, Optional

from tri.modules.price_monitor.offers import Offer, promo_labels
from tri.modules.retail_pages.parsers import parse_euro

AVAILABILITY = {
    "instock": "in_stock", "onlineonly": "in_stock", "limitedavailability": "limited", "instoreonly": "in_store_only",
    "outofstock": "out_of_stock", "soldout": "out_of_stock", "discontinued": "out_of_stock",
    "preorder": "preorder", "presale": "preorder", "backorder": "preorder",
}


def _own_offer(group: dict) -> bool:
    """A ProductGroup (MediaMarkt, products with variants) counts as the page's product only with its own single price;
    a price range over all its variants (AggregateOffer) does not say what this variant costs."""
    offer = group.get("offers")
    return isinstance(offer, dict) and offer.get("@type") == "Offer" and offer.get("price") is not None


def _products(blocks: Iterable) -> list[dict]:
    """schema.org Product objects found in JSON-LD blocks (plain, @graph, lists, BuyAction.object)."""
    out: list[dict] = []

    def walk(o):
        if isinstance(o, list):
            for x in o:
                walk(x)
        elif isinstance(o, dict):
            t = o.get("@type")
            types = t if isinstance(t, list) else [t]
            if "Product" in types or "ProductGroup" in types and _own_offer(o):
                out.append(o)
            for k in ("@graph", "object", "mainEntity", "itemOffered"):
                if k in o:
                    walk(o[k])
    walk(list(blocks or []))
    return out


def _first(v):
    return v[0] if isinstance(v, list) and v else v


def _name(v) -> Optional[str]:
    v = _first(v)
    if isinstance(v, dict):
        v = v.get("name")
    return re.sub(r"\s+", " ", str(v)).strip() or None if v else None


def _avail(v) -> Optional[str]:
    if not v:
        return None
    key = str(v).rstrip("/").split("/")[-1].lower()
    return AVAILABILITY.get(key)


def _strike_from_spec(offer: dict) -> Optional[float]:
    specs = offer.get("priceSpecification") or []
    for s in specs if isinstance(specs, list) else [specs]:
        if isinstance(s, dict) and "strikethrough" in str(s.get("priceType", "")).lower():
            return parse_euro(s.get("price"))
    return None


def parse_jsonld_page(raw: dict) -> Optional[Offer]:
    """MediaMarkt / PcComponentes / El Corte Inglés / Leroy Merlin product page -> Offer (None when the page shows no product)."""
    products = _products(raw.get("jsonld"))
    if not products:
        return None
    p = products[0]
    offers = p.get("offers") or {}
    if isinstance(offers, dict) and offers.get("@type") == "AggregateOffer" and offers.get("offers"):
        offers = offers["offers"]
    offer = _first(offers) if isinstance(offers, list) else offers
    offer = offer if isinstance(offer, dict) else {}
    price = parse_euro(offer.get("price") if offer.get("price") is not None else offer.get("lowPrice"))
    strike = _strike_from_spec(offer)
    ev = {k: raw.get(k) for k in ("price_texts", "strike_texts", "rrp_texts") if raw.get(k)}

    rrp = None
    rrp_text = " ".join(raw.get("rrp_texts") or [])
    if re.search(r"\bPVP\s?R\b|recomendado", rrp_text, re.I):
        rrp = parse_euro(re.sub(r"^.*?(PVP\s?R|recomendado)\s*:?", "", rrp_text, flags=re.I))
    regular = strike
    if strike is not None and rrp is not None and abs(strike - rrp) < 0.01:
        regular = None              # the struck price is the PVPR (El Corte Inglés): not a previous price
    if regular is None and strike is None:
        # No JSON-LD strike price: a visible struck-through price, when it is clearly a euro amount.
        for t in raw.get("strike_texts") or []:
            v = parse_euro(t)
            if v and price and v > price and not re.search(r"PVP\s?R|recomendado", t, re.I):
                regular = v
                break
    if regular is not None and price is not None and regular <= price:
        regular = None
    seller = _name(offer.get("seller")) or _name(offer.get("offeredBy"))
    gtin = next((str(p[k]) for k in ("gtin13", "gtin", "gtin12", "gtin14", "gtin8") if p.get(k)), None)
    return Offer(
        offer_key="",            # set by the caller (the listing's retailer id or URL)
        url=raw.get("url") or str(p.get("url") or ""),
        title=_name(p.get("name")) or raw.get("h1"),
        sku=str(p.get("sku") or p.get("productID") or "") or None,
        gtin=gtin,
        price=price,
        regular_price=regular,
        recommended_price=rrp,
        availability=_avail(offer.get("availability")),
        seller=seller,
        promo_labels=promo_labels(raw.get("badge_texts")),
        evidence=ev,
        currency=str(offer.get("priceCurrency") or "EUR"),
    )


def _num(v, kind):
    try:
        return kind(float(str(v).replace(",", ".")))
    except (TypeError, ValueError):
        return None


def page_content(raw: dict) -> dict:
    """Title, images, description length, specifications and reviews of a MediaMarkt page, from the same reading as
    its price. What the page does not show stays None: no rating block does not mean "0 reviews"."""
    products = _products(raw.get("jsonld"))
    if not products:
        return {}
    p = products[0]
    images = p.get("image")
    images = [i for i in (images if isinstance(images, list) else [images]) if i]
    rating = _first(p.get("aggregateRating"))
    rating = rating if isinstance(rating, dict) else {}
    count = _num(rating.get("reviewCount") if rating.get("reviewCount") is not None else rating.get("ratingCount"), int)
    specs = raw.get("specs_chars")
    return {
        "title": _name(p.get("name")) or raw.get("h1"),
        "image_count": len(images) or None,
        "description_chars": raw.get("description_chars"),
        "has_specs": None if specs is None else specs > 0,
        "has_video": True if raw.get("gallery_video") else None,     # not seen in the gallery: unknown, not "no"
        "review_count": count,
        "rating": _num(rating.get("ratingValue"), float) if count else None,
    }


def amazon_offer(data: dict, asin: str, url: str) -> Optional[Offer]:
    """Amazon.es page fields (amazon_pages.parsers.parse_page) -> Offer. None when no price and no stock info."""
    if data.get("price") is None and not data.get("availability_status"):
        return None
    lp, lp_type = data.get("list_price"), data.get("list_price_type")
    labels = promo_labels([data.get("deal_badge"), data.get("coupon"), data.get("promotion")])
    status = data.get("availability_status")
    return Offer(
        offer_key=asin, url=url, title=data.get("title"),
        price=data.get("price"),
        regular_price=lp if lp_type == "previous" else None,
        recommended_price=lp if lp_type == "recommended" else None,
        availability=status if status in ("in_stock", "out_of_stock", "limited", "preorder") else (
            "no_buybox" if data.get("price") is None and data.get("has_buybox") is False else None),
        seller=data.get("buybox_seller"),
        promo_labels=labels,
        evidence={k: data.get(k) for k in ("availability", "coupon", "deal_badge", "promotion", "list_price_type")
                  if data.get(k)},
    )
