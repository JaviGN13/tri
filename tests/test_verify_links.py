"""Weekly link verification: what is read again and what is kept."""
from datetime import timedelta
from types import SimpleNamespace

from tri.db.models import Product, ProductVariant, Retailer, RetailerListing, UrlHistory, utcnow
from tri.db.session import get_session, init_db
from tri.modules.catalogue_tplink_es import verify


def test_old_readable_links_are_checked_again_and_a_refusal_keeps_what_was_known(tmp_path, monkeypatch):
    init_db(f"sqlite:///{tmp_path / 'v.db'}")
    db = get_session()
    shop, p = Retailer(name="Alcampo", domain="alcampo.es"), Product(source="t", product_key="/a/", model="RE450", official_url="u", status="active")
    db.add_all([shop, p]); db.flush()
    v = ProductVariant(product_id=p.id, variant_key="default"); db.add(v); db.flush()

    def link(name, status, days):
        db.add(RetailerListing(variant_id=v.id, retailer_id=shop.id, original_url=f"https://www.alcampo.es/p/{name}", link_type="product",
                               found_on="both", verification_status=status, last_verified_at=utcnow() - timedelta(days=days)))
    link("gone", "verified", 20); link("refused", "verified", 20); link("recent", "verified", 1); link("blocked", "unverifiable_blocked", 20)
    db.commit()
    asked = []

    class Http:
        def __init__(self, **kw): pass

        def get(self, url, **kw):
            asked.append(url.rsplit("/", 1)[-1])
            code = 404 if url.endswith("gone") else 403
            return SimpleNamespace(disallowed=False, error=None, status=code, blocked=code == 403, final_url=url, url=url, redirects=[])
    monkeypatch.setattr(verify, "PoliteClient", Http)
    stats = verify.verify_links()
    assert sorted(asked) == ["gone", "refused"]
    db.expire_all()
    state = {l.original_url.rsplit("/", 1)[-1]: l.verification_status for l in db.query(RetailerListing)}
    assert state == {"gone": "broken", "refused": "verified", "recent": "verified", "blocked": "unverifiable_blocked"}
    assert stats["kept_unverifiable_blocked"] == 1
    assert [h.new_value for h in db.query(UrlHistory)] == ["broken"]
