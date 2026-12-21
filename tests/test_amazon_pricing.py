"""Amazon Buy Box / price from the Seller Product Pricing API (fake API, no credentials)."""
from sqlalchemy import select

from tri.db.models import (Brand, ListingObservation, PriceObservation, Product, ProductVariant, Retailer,
                           RetailerListing, ScrapingRun)
from tri.modules.amazon_vendor import pricing


def _offer(seller, price, winner=False, mine=False, ship=0):
    return {"SellerId": seller, "IsBuyBoxWinner": winner, "MyOffer": mine, "IsFulfilledByAmazon": seller == "A1AT7YVPFBWXBL",
            "ListingPrice": {"Amount": price, "CurrencyCode": "EUR"}, "Shipping": {"Amount": ship, "CurrencyCode": "EUR"}}


def test_parse_buybox_holders():
    amz = pricing.parse_offers("B1", {"Summary": {"TotalOfferCount": 2},
                                      "Offers": [_offer("A1AT7YVPFBWXBL", 29.99, winner=True), _offer("X", 27.5, ship=2)]})
    assert (amz["price"], amz["buybox"], amz["offers"], amz["lowest_price"], amz["availability"]) == (29.99, "amazon", 2, 29.5, "in_stock")
    mine = pricing.parse_offers("B2", {"Summary": {"TotalOfferCount": 1}, "Offers": [_offer("ME", 19.9, winner=True, mine=True)]})
    assert mine["buybox"] == "brand"
    official = pricing.parse_offers("B6", {"Summary": {"TotalOfferCount": 2},
                                           "Offers": [_offer("A3PETVL2VD28UK", 39.66, winner=True), _offer("A1AT7YVPFBWXBL", 41)]})
    assert official["buybox"] == "brand"     # TP-Link España Oficial, even when it is not the app's own account
    third = pricing.parse_offers("B3", {"Summary": {"TotalOfferCount": 1}, "Offers": [_offer("X", 15, winner=True, ship=3)]})
    assert (third["buybox"], third["price"]) == ("third_party", 18.0)
    none = pricing.parse_offers("B4", {"Summary": {"TotalOfferCount": 1}, "Offers": [_offer("X", 15)]})
    assert (none["buybox"], none["price"], none["availability"]) == ("none", None, "in_stock")
    empty = pricing.parse_offers("B5", {"Summary": {"TotalOfferCount": 0}, "Offers": []})
    assert (empty["buybox"], empty["availability"]) == ("none", "out_of_stock")


class FakeClient:
    def __init__(self):
        self.calls = []

    def request(self, op, method, path, json=None, params=None):
        self.calls.append(op)
        out = []
        for r in json["requests"]:
            asin = r["uri"].split("/")[-2]
            if asin == "B0ERR00000":
                out.append({"status": {"statusCode": 400}, "body": {"errors": [{"code": "InvalidInput"}]},
                            "request": {"Asin": asin}})
            else:
                out.append({"status": {"statusCode": 200}, "request": {"Asin": asin},
                            "body": {"payload": {"ASIN": asin, "Summary": {"TotalOfferCount": 1},
                                                 "Offers": [_offer("A1AT7YVPFBWXBL", 24.9, winner=True)]}}})
        return {"responses": out}


def test_read_amazon_writes_listing_and_price_observations(tmp_path, monkeypatch):
    from tri.db import session as sess
    from tri.modules.price_monitor.pipeline import record_offers
    monkeypatch.setattr(sess, "_engine", None)
    sess.init_db(f"sqlite:///{tmp_path / 't.db'}")
    db = sess.get_session()
    b = Brand(name="Tapo"); db.add(b); db.flush()
    p = Product(source="tplink_es", product_key="/c200", brand_id=b.id, model="Tapo C200", official_url="u", status="active")
    db.add(p); db.flush()
    v = ProductVariant(product_id=p.id, variant_key="default", pack_size=1); db.add(v); db.flush()
    amazon = db.scalar(select(Retailer).where(Retailer.name == "Amazon"))
    if amazon is None:
        amazon = Retailer(name="Amazon", domain="amazon.es"); db.add(amazon); db.flush()
    for asin in ("B0OK000000", "B0ERR00000"):
        db.add(RetailerListing(variant_id=v.id, retailer_id=amazon.id, original_url=f"https://amazon.es/dp/{asin}",
                               clean_url=f"https://amazon.es/dp/{asin}", asin=asin, link_type="product", found_on="detail"))
    run = ScrapingRun(module="price_monitor"); db.add(run); db.commit()
    client = FakeClient()
    offers, error, stats = pricing.read_amazon(db, run, amazon, client, "A1RKKUPIHCS9HS")
    record_offers(db, run, amazon, offers, pricing.SOURCE, complete=False)
    db.commit()
    assert client.calls == ["getItemOffersBatch"] and stats["read"] == 1 and stats["errors"] == 0 and error is None
    assert stats["rejected_asins"] == ["B0ERR00000"]
    obs = {o.page_url.rsplit("/", 1)[1]: o for o in db.scalars(select(ListingObservation))}
    ok, bad = obs["B0OK000000"], obs["B0ERR00000"]
    assert (ok.status, float(ok.price), ok.availability, ok.extra["buybox"]) == ("ok", 24.9, "in_stock", "amazon")
    assert bad.status == "not_found" and bad.price is None and "InvalidInput" in bad.status_detail
    po = db.scalars(select(PriceObservation)).one()
    assert (po.offer_key, po.seller, po.source) == ("B0OK000000", "Amazon", "spapi_item_offers")
