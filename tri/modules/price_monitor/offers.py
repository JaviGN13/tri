"""What one reading of a retailer offer shows: the unit the monitor stores in price_observations."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

# Retailer labels that mark an offer (kept as the retailer writes them).
PROMO_WORDS = re.compile(r"\b(oferta|ofertas|promo\w*|descuento|rebajas?|black friday|cyber monday|outlet|chollo|"
                         r"cup[oó]n|ahorra|oferta flash|oferta del d[ií]a|tiempo limitado)\b|-\s?\d{1,2}\s?%", re.I)


@dataclass
class Offer:
    offer_key: str
    url: str
    title: Optional[str] = None
    sku: Optional[str] = None
    gtin: Optional[str] = None
    price: Optional[float] = None
    regular_price: Optional[float] = None        # struck-through previous price
    recommended_price: Optional[float] = None    # PVPR shown by the retailer
    availability: Optional[str] = None           # in_stock | out_of_stock | preorder | limited
    seller: Optional[str] = None                 # who sells the featured offer (marketplaces)
    promo_labels: list = field(default_factory=list)
    evidence: dict = field(default_factory=dict)  # raw values as read, to audit the parsing
    currency: str = "EUR"
    handle: Optional[str] = None                 # Shopify handle (Tienda Oficial Tapo)
    content: dict = field(default_factory=dict)   # images, description, reviews of the same page view (MediaMarkt)
    listing_id: Optional[int] = None             # Where to Buy listing this reading came from, when known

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


def promo_labels(texts) -> list[str]:
    """Short retailer texts that announce a promotion, deduplicated, in order."""
    out: list[str] = []
    for t in texts or []:
        t = re.sub(r"\s+", " ", str(t or "")).strip()
        if t and len(t) <= 80 and PROMO_WORDS.search(t) and t not in out:
            out.append(t)
    return out
