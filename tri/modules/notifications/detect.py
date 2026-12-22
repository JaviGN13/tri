"""Turn new rows of the history tables into notification events.

Each detector reads only rows added since its cursor (``notification_cursors``) and compares them with the
previous reading of the same offer / page. The first run starts the cursors at the current end of each table
(no flood of old changes) unless ``backfill_hours`` asks to look back. Events are deduplicated by source row,
so a re-run or an overlap never repeats one. Nothing is inferred: a value missing on either side is no change.
"""
from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from tri.core.language import LANGS, detect_language
from tri.core.retailers import is_excluded
from tri.core.source_health import MADRID, SOURCE_BY_ID, is_stopped
from tri.db.models import (AmazonContentLanguage, AmazonPageObservation, Brand, ExtractionError, ListingObservation, NotificationCursor, NotificationEvent, PriceObservation, Product,
                           ProductVariant, Retailer, RetailerListing, ScrapingRun, UrlHistory, utcnow)
from tri.modules.notifications.schedule import as_utc

log = logging.getLogger(__name__)
SECTION_NAMES = {"aplus": "A+", "brand_story": "Brand Story", "images": "imágenes"}

AVAILABLE = {"in_stock", "preorder", "limited"}
UNAVAILABLE = {"out_of_stock", "not_listed"}
BATCH = 2000
OFFICIAL_STORE = re.compile(r"tp-?link|tapo|mercusys", re.I)   # official brand store on Amazon.es (web: amazonPages.js)
FAILED_RUN_LOOKBACK = timedelta(days=7)
DEAD_RUN_AFTER = timedelta(hours=4)      # longer than the longest job (catalogue, about 1 h; Actions limit 2 h)
CLOUD_MODULES = ("price_monitor", "amazon_vendor", "catalogue_tplink_es", "catalogue_mercusys_es", "retail_pages")


def _eur(v) -> str:
    return f"{float(v):,.2f} €".replace(",", "X").replace(".", ",").replace("X", ".")


class _Context:
    """Product context (brand, model, canonical product) of a listing, cached per run."""

    def __init__(self, db: Session):
        self.db = db
        self._listing: dict[int, dict] = {}
        self._asin: dict[str, int | None] = {}
        self._retailer: dict[int, str] = {}

    def retailer(self, rid: int) -> str:
        if rid not in self._retailer:
            self._retailer[rid] = self.db.scalar(select(Retailer.name).where(Retailer.id == rid)) or ""
        return self._retailer[rid]

    def listing(self, lid: int | None) -> dict:
        if not lid:
            return {}
        if lid not in self._listing:
            row = self.db.execute(
                select(RetailerListing.id, RetailerListing.variant_id, Retailer.name, Product.id,
                       Product.canonical_product_id, Product.model, Product.brand_id)
                .join(Retailer, Retailer.id == RetailerListing.retailer_id)
                .join(ProductVariant, ProductVariant.id == RetailerListing.variant_id)
                .join(Product, Product.id == ProductVariant.product_id)
                .where(RetailerListing.id == lid)).first()
            ctx = {}
            if row:
                canonical = self.db.get(Product, row[4]) if row[4] else None
                main = canonical or self.db.get(Product, row[3])
                brand = self.db.scalar(select(Brand.name).where(Brand.id == main.brand_id)) if main.brand_id else None
                ctx = {"listing_id": row[0], "variant_id": row[1], "retailer": row[2], "product_id": main.id,
                       "model": main.model, "brand": brand}
            self._listing[lid] = ctx
        return self._listing[lid]

    def asin_listing(self, asin: str) -> dict:
        if asin not in self._asin:
            self._asin[asin] = self.db.scalar(
                select(RetailerListing.id).where(RetailerListing.asin == asin)
                .order_by(RetailerListing.active.desc(), RetailerListing.id).limit(1))
        return self.listing(self._asin[asin])


class Detector:
    def __init__(self, db: Session):
        self.db = db
        self.ctx = _Context(db)
        self.keys: set[str] = set()
        self.created: dict[str, int] = {}

    # -- helpers ----------------------------------------------------------------------------------------
    def _cursor(self, name: str, model, backfill_hours: float | None, time_col) -> int:
        cur = self.db.get(NotificationCursor, name)
        if cur is None:
            if backfill_hours:
                since = utcnow() - timedelta(hours=backfill_hours)
                start = self.db.scalar(select(func.min(model.id)).where(time_col >= since))
                last = (start - 1) if start else (self.db.scalar(select(func.max(model.id))) or 0)
            else:
                last = self.db.scalar(select(func.max(model.id))) or 0
            cur = NotificationCursor(name=name, last_id=last)
            self.db.add(cur)
            self.db.flush()
            log.info("notifications: cursor %s starts at %s", name, last)
        return cur

    def _emit(self, **kw) -> None:
        key = kw["dedup_key"]
        if key in self.keys or self.db.scalar(select(NotificationEvent.id).where(NotificationEvent.dedup_key == key)):
            return
        self.keys.add(key)
        self.db.add(NotificationEvent(**kw))
        self.created[kw["topic"]] = self.created.get(kw["topic"], 0) + 1

    # -- price, stock and promotions (price_observations) ----------------------------------------------------
    def prices(self, backfill_hours=None) -> None:
        cur = self._cursor("price_observations", PriceObservation, backfill_hours, PriceObservation.first_seen_at)
        while True:
            rows = self.db.scalars(select(PriceObservation).where(PriceObservation.id > cur.last_id)
                                   .order_by(PriceObservation.id).limit(BATCH)).all()
            if not rows:
                return
            for r in rows:
                self._price_row(r)
            cur.last_id, cur.updated_at = rows[-1].id, utcnow()
            self.db.flush()

    def _price_row(self, r: PriceObservation) -> None:
        retailer = self.ctx.retailer(r.retailer_id)
        if is_excluded(retailer):
            return
        prev = self.db.scalars(select(PriceObservation).where(
            PriceObservation.retailer_id == r.retailer_id, PriceObservation.offer_key == r.offer_key,
            PriceObservation.source == r.source, PriceObservation.id < r.id).order_by(PriceObservation.id.desc()).limit(1)).first()
        if prev is None:
            return   # first reading of this offer: nothing changed
        c = self.ctx.listing(r.listing_id)
        name = c.get("model") or r.title or r.offer_key
        base = dict(occurred_at=r.first_seen_at, retailer=retailer, brand=c.get("brand"), model=c.get("model"),
                    product_id=c.get("product_id"), variant_id=c.get("variant_id"), listing_id=r.listing_id,
                    url=r.offer_url, source_table="price_observations", source_id=r.id)
        if prev.price is not None and r.price is not None and float(prev.price) != float(r.price) and float(prev.price) > 0:
            old, new = float(prev.price), float(r.price)
            pct = round((new - old) / old * 100, 1)
            topic = "price_drop" if new < old else "price_rise"
            self._emit(topic=topic, dedup_key=f"price:{r.id}:{topic}", severity="info",
                       title=f"{name}: {'baja' if new < old else 'sube'} de precio en {retailer}",
                       body=f"{_eur(old)} → {_eur(new)} ({pct:+.1f} %)", old_value=f"{old:.2f}",
                       new_value=f"{new:.2f}", change_pct=pct, **base)
        if prev.availability in AVAILABLE and r.availability in UNAVAILABLE:
            gone = r.availability == "not_listed"
            self._emit(topic="out_of_stock", dedup_key=f"stock:{r.id}:out", severity="warning",
                       title=f"{name}: {'ya no aparece' if gone else 'sin stock'} en {retailer}",
                       body="La tienda ya no lista la oferta." if gone else "La tienda lo muestra como agotado.",
                       old_value=prev.availability, new_value=r.availability, **base)
        elif prev.availability in UNAVAILABLE and r.availability in AVAILABLE:
            self._emit(topic="back_in_stock", dedup_key=f"stock:{r.id}:back", severity="info",
                       title=f"{name}: vuelve a estar disponible en {retailer}",
                       body=f"Precio: {_eur(r.price)}" if r.price is not None else None,
                       old_value=prev.availability, new_value=r.availability, **base)
        if prev.on_promo is False and r.on_promo is True:
            labels = ", ".join(r.promo_labels or [])
            detail = [f"{_eur(r.price)}" if r.price is not None else None,
                      f"antes {_eur(r.regular_price)}" if r.regular_price is not None else None,
                      f"-{r.discount_pct:g} %" if r.discount_pct is not None else None, labels or None]
            self._emit(topic="promo_start", dedup_key=f"promo:{r.id}:start", severity="info",
                       title=f"{name}: promoción nueva en {retailer}",
                       body=" · ".join(x for x in detail if x) or None, new_value=labels or None,
                       change_pct=-r.discount_pct if r.discount_pct is not None else None, **base)
        elif prev.on_promo is True and r.on_promo is False:
            self._emit(topic="promo_end", dedup_key=f"promo:{r.id}:end", severity="info",
                       title=f"{name}: termina la promoción en {retailer}",
                       body=f"Precio ahora: {_eur(r.price)}" if r.price is not None else None, **base)

    # -- Where to Buy links (url_history) --------------------------------------------------------------------
    def links(self, backfill_hours=None) -> None:
        cur = self._cursor("url_history", UrlHistory, backfill_hours, UrlHistory.changed_at)
        while True:
            rows = self.db.scalars(select(UrlHistory).where(UrlHistory.id > cur.last_id)
                                   .order_by(UrlHistory.id).limit(BATCH)).all()
            if not rows:
                return
            for r in rows:
                self._link_row(r)
            cur.last_id, cur.updated_at = rows[-1].id, utcnow()
            self.db.flush()

    def _link_row(self, r: UrlHistory) -> None:
        c = self.ctx.listing(r.listing_id)
        if not c or is_excluded(c.get("retailer")):
            return
        name, retailer = c.get("model") or "Producto", c.get("retailer")
        base = dict(occurred_at=r.changed_at, retailer=retailer, brand=c.get("brand"), model=c.get("model"),
                    product_id=c.get("product_id"), variant_id=c.get("variant_id"), listing_id=r.listing_id,
                    source_table="url_history", source_id=r.id, old_value=r.old_value, new_value=r.new_value)
        if r.event in ("added", "reappeared"):
            self._emit(topic="link_added", dedup_key=f"link:{r.id}", severity="info", url=r.new_value,
                       title=f"{name}: enlace de compra {'nuevo' if r.event == 'added' else 'de nuevo publicado'} "
                             f"a {retailer}", body=r.new_value, **base)
        elif r.event == "removed":
            self._emit(topic="link_removed", dedup_key=f"link:{r.id}", severity="warning", url=r.old_value,
                       title=f"{name}: se retira el enlace de compra a {retailer}", body=r.old_value, **base)
        elif r.event == "status_changed" and r.new_value == "broken" and r.old_value != "broken":
            self._emit(topic="link_broken", dedup_key=f"link:{r.id}", severity="critical",
                       title=f"{name}: el enlace a {retailer} está roto",
                       body="La página de la tienda responde que no existe (404).", **base)

    # -- Amazon Buy Box (amazon_page_observations) -------------------------------------------------------------
    def buybox(self, backfill_hours=None) -> None:
        cur = self._cursor("amazon_page_observations", AmazonPageObservation, backfill_hours,
                           AmazonPageObservation.observed_at)
        while True:
            rows = self.db.scalars(select(AmazonPageObservation).where(AmazonPageObservation.id > cur.last_id)
                                   .order_by(AmazonPageObservation.id).limit(BATCH)).all()
            if not rows:
                return
            for r in rows:
                if r.status == "ok":
                    self._buybox_row(r)
            cur.last_id, cur.updated_at = rows[-1].id, utcnow()
            self.db.flush()

    @staticmethod
    def _holder(o: AmazonPageObservation) -> str | None:
        if o.has_buybox is False:
            return "sin Buy Box"
        return (o.buybox_seller or "").strip() or None

    def _buybox_row(self, r: AmazonPageObservation) -> None:
        prev = self.db.scalars(select(AmazonPageObservation).where(
            AmazonPageObservation.asin == r.asin, AmazonPageObservation.status == "ok",
            AmazonPageObservation.id < r.id).order_by(AmazonPageObservation.id.desc()).limit(1)).first()
        if prev is None:
            return
        old, new = self._holder(prev), self._holder(r)
        if not old or not new or old.casefold() == new.casefold():
            return
        if prev.has_buybox and r.has_buybox and prev.sold_by_amazon and r.sold_by_amazon:
            return              # Amazon both times, only the seller text was read differently
        ours = lambda o: bool(o.has_buybox) and (bool(o.sold_by_amazon) or bool(OFFICIAL_STORE.search(o.buybox_seller or "")))
        lost = (ours(prev) and not ours(r)) or new == "sin Buy Box"
        c = self.ctx.asin_listing(r.asin)
        name = c.get("model") or r.model_number or r.asin
        self._emit(topic="buybox_change", dedup_key=f"buybox:{r.id}", severity="warning" if lost else "info",
                   occurred_at=r.observed_at, retailer="Amazon", brand=c.get("brand") or None, model=c.get("model"),
                   product_id=c.get("product_id"), variant_id=c.get("variant_id"), listing_id=c.get("listing_id"),
                   url=r.page_url, title=f"{name}: la Buy Box de Amazon pasa de {old} a {new}",
                   body=f"ASIN {r.asin}" + (f" · {_eur(r.price)}" if r.price is not None else ""),
                   old_value=old, new_value=new, source_table="amazon_page_observations", source_id=r.id)

    # -- content language (titles read from retailer pages, price monitor offers and Amazon.es pages) ------------
    def languages(self, backfill_hours=None) -> None:
        """One event per page and language: a title clearly not in Spanish (tri/core/language.py)."""
        sources = (
            ("listing_observations", ListingObservation, ListingObservation.observed_at),
            ("price_observations_lang", PriceObservation, PriceObservation.first_seen_at),
            ("amazon_page_observations_lang", AmazonPageObservation, AmazonPageObservation.observed_at),
            ("amazon_content_languages", AmazonContentLanguage, AmazonContentLanguage.observed_at),
        )
        for name, model, time_col in sources:
            cur = self._cursor(name, model, backfill_hours, time_col)
            while True:
                rows = self.db.scalars(select(model).where(model.id > cur.last_id).order_by(model.id).limit(BATCH)).all()
                if not rows:
                    break
                for r in rows:
                    self._language_row(r)
                cur.last_id, cur.updated_at = rows[-1].id, utcnow()
                self.db.flush()

    def _language_row(self, r) -> None:
        if isinstance(r, AmazonContentLanguage):
            return self._content_language_row(r)
        lang = detect_language(getattr(r, "title", None))
        if not lang or lang == "es":
            return
        if isinstance(r, AmazonPageObservation):
            c, page, when, retailer = self.ctx.asin_listing(r.asin), f"asin:{r.asin}", r.observed_at, "Amazon"
            url = r.page_url
        elif isinstance(r, PriceObservation):
            c = self.ctx.listing(r.listing_id)
            page, when, url = f"offer:{r.retailer_id}:{r.offer_key}", r.first_seen_at, r.offer_url
            retailer = c.get("retailer") or self.ctx.retailer(r.retailer_id)
        else:
            c = self.ctx.listing(r.listing_id)
            page, when, url, retailer = f"listing:{r.listing_id}", r.observed_at, r.page_url, c.get("retailer")
        if is_excluded(retailer):
            return
        name = c.get("model") or (r.title or "")[:60]
        self._emit(topic="content_language", dedup_key=f"lang:{page}:{lang}", severity="warning", occurred_at=when,
                   retailer=retailer, brand=c.get("brand") or None, model=c.get("model"), product_id=c.get("product_id"),
                   variant_id=c.get("variant_id"), listing_id=c.get("listing_id"), url=url,
                   title=f"{name}: ficha en {LANGS[lang]} en {retailer or 'una tienda'}",
                   body=f"Título: «{(r.title or '')[:200]}»", new_value=lang,
                   source_table=type(r).__tablename__, source_id=r.id)

    def _content_language_row(self, r: AmazonContentLanguage) -> None:
        """A+, Brand Story or gallery images of an Amazon.es page with text in another language (one event per
        page, block and language)."""
        foreign = r.foreign_items or []
        langs = sorted({f.get("lang") for f in foreign if f.get("lang") in LANGS and f.get("lang") != "es"})
        if r.verdict in ("es", "unknown") or not langs:
            return
        block = SECTION_NAMES.get(r.section, r.section)
        c = self.ctx.asin_listing(r.asin)
        name = c.get("model") or f"ASIN {r.asin}"
        names = " y ".join(LANGS[x] for x in langs)
        examples = "; ".join(f"«{f['sample']}»" for f in foreign if f.get("sample"))[:400]
        self._emit(topic="content_language", dedup_key=f"lang:asin:{r.asin}:{r.section}:{'+'.join(langs)}",
                   severity="warning", occurred_at=r.observed_at, retailer="Amazon", brand=c.get("brand") or None,
                   model=c.get("model"), product_id=c.get("product_id"), variant_id=c.get("variant_id"),
                   listing_id=c.get("listing_id"), url=f"https://www.amazon.es/dp/{r.asin}",
                   title=f"{name}: {block} en {names} en Amazon",
                   body=f"{r.units_foreign} de {r.units_checked} elementos en otro idioma" + (f". {examples}" if examples else ""),
                   new_value="+".join(langs), source_table=AmazonContentLanguage.__tablename__, source_id=r.id)

    # -- failed jobs (scraping_runs) ---------------------------------------------------------------------------
    def failed_runs(self, now: datetime) -> None:
        since = now - FAILED_RUN_LOOKBACK
        # A cloud job killed half-way stays "running" for ever. PC jobs are left out: closing the laptop is normal.
        dead = (ScrapingRun.status == "running") & (ScrapingRun.started_at < now - DEAD_RUN_AFTER) \
            & ScrapingRun.module.in_(CLOUD_MODULES)
        for run in self.db.scalars(select(ScrapingRun).where((ScrapingRun.status == "failed") | dead,
                                                             ScrapingRun.started_at >= since)
                                   .order_by(ScrapingRun.id)):
            err = self.db.scalar(select(ExtractionError.message).where(
                ExtractionError.run_id == run.id, ExtractionError.severity == "error")
                .order_by(ExtractionError.id.desc()).limit(1))
            self._emit(topic="job_failed", severity="critical",
                       # one notice per module and day: an hourly job that keeps failing is one problem
                       dedup_key=f"run:{run.module}:{as_utc(run.started_at):%Y-%m-%d}",
                       occurred_at=run.finished_at or run.started_at,
                       title=f"Ha fallado la extracción «{run.module}»",
                       body=str(err)[:500] if err else "La ejecución no llegó a terminar." if run.status == "running"
                       else "Revisa el registro de la ejecución.",
                       source_table="scraping_runs", source_id=run.id)

    # -- sources that stopped bringing data (web_source_health) --------------------------------------------------
    def stopped_sources(self, now: datetime) -> None:
        """One notice per stop: the key is the last reading, so it can only repeat after the source came back."""
        for sid, last in self.db.execute(text("SELECT source_id, last_data_at FROM web_source_health")).all():
            src = SOURCE_BY_ID.get(sid)
            last = as_utc(datetime.fromisoformat(last) if isinstance(last, str) else last) if last else None
            if src is None or not is_stopped(src, last, now):
                continue
            where = "en el PC" if src.runs_on == "pc" else "en la nube"
            self._emit(topic="source_stopped", severity="critical", dedup_key=f"stopped:{sid}:{last:%Y-%m-%dT%H:%M}",
                       occurred_at=now, retailer=src.retailer, title=f"Fuente parada: {src.label}",
                       body=f"Sin datos nuevos desde el {last.astimezone(MADRID):%d/%m a las %H:%M} (se lee {where}). {src.hint}",
                       source_table="web_source_health")


def detect_events(db: Session, backfill_hours: float | None = None, now: datetime | None = None) -> dict:
    """Run every detector once. Returns the number of new events per topic."""
    now = as_utc(now or utcnow())
    d = Detector(db)
    d.prices(backfill_hours)
    d.links(backfill_hours)
    d.buybox(backfill_hours)
    d.languages(backfill_hours)
    d.failed_runs(now)
    d.stopped_sources(now)
    db.commit()
    return d.created
