"""TRI Product Master relational schema (SQLAlchemy 2.0).

Portable between SQLite (local development) and PostgreSQL / Supabase (shared platform):
set TRI_DATABASE_URL to switch. See docs/schema.md for the diagram and field notes.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import (JSON, Boolean, CheckConstraint, Date, DateTime, Float, ForeignKey, Integer, Numeric, String, Text,
                        UniqueConstraint, Index, false, func, text, true)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


class Base(DeclarativeBase):
    pass


class Brand(Base):
    __tablename__ = "brands"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(64), unique=True)


class Category(Base):
    """Hierarchy: level 0 = main section (Redes / Smart Home), 1 = category, 2 = subcategory."""
    __tablename__ = "categories"
    __table_args__ = (UniqueConstraint("source", "path", name="uq_category_source_path"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(32))
    parent_id: Mapped[Optional[int]] = mapped_column(ForeignKey("categories.id"))
    level: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(200))           # Spanish name as shown on the site
    path: Mapped[str] = mapped_column(String(600))           # "Redes > Extensión de Red > Repetidores Wi-Fi"
    url: Mapped[Optional[str]] = mapped_column(Text)
    is_filter: Mapped[bool] = mapped_column(Boolean, default=False)  # ?filterby= pages
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    parent = relationship("Category", remote_side=[id])


class Product(Base):
    """One official product page (model), e.g. 'Deco BE65' or 'Tapo C200'."""
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("source", "product_key", name="uq_product_source_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(32))
    product_key: Mapped[str] = mapped_column(String(300))    # canonical official URL path
    brand_id: Mapped[Optional[int]] = mapped_column(ForeignKey("brands.id"))
    brand_rule: Mapped[Optional[str]] = mapped_column(String(64))  # how the brand was derived
    main_section: Mapped[Optional[str]] = mapped_column(String(64))
    category_id: Mapped[Optional[int]] = mapped_column(ForeignKey("categories.id"))
    subcategory_id: Mapped[Optional[int]] = mapped_column(ForeignKey("categories.id"))
    model: Mapped[str] = mapped_column(String(200))
    name: Mapped[Optional[str]] = mapped_column(Text)        # full product name / title
    official_url: Mapped[str] = mapped_column(Text)
    image_url: Mapped[Optional[str]] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), default="active")  # active | eol | not_listed
    site_tags: Mapped[Optional[list]] = mapped_column(JSON)   # e.g. ["Nuevo", "TOP VENTAS"]
    ean: Mapped[Optional[str]] = mapped_column(String(32))
    # Retail remodels (e.g. TC70) point to the product they are equivalent to (Tapo C200).
    canonical_product_id: Mapped[Optional[int]] = mapped_column(ForeignKey("products.id"))
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    extracted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    brand = relationship("Brand")
    canonical = relationship("Product", remote_side=[id], foreign_keys=[canonical_product_id])
    category = relationship("Category", foreign_keys=[category_id])
    subcategory = relationship("Category", foreign_keys=[subcategory_id])
    variants = relationship("ProductVariant", back_populates="product", cascade="all, delete-orphan")


class ModelEquivalence(Base):
    """Business-provided equivalences: an alias model is sold as the same product as the canonical one."""
    __tablename__ = "model_equivalences"
    id: Mapped[int] = mapped_column(primary_key=True)
    alias_model: Mapped[str] = mapped_column(String(200), unique=True)
    canonical_model: Mapped[str] = mapped_column(String(200))
    relation: Mapped[str] = mapped_column(String(32), default="retail_remodel")
    source: Mapped[Optional[str]] = mapped_column(String(120))
    notes: Mapped[Optional[str]] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ProductCategory(Base):
    """Every listing page where a product appears (a product can sit in several)."""
    __tablename__ = "product_categories"
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), primary_key=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), primary_key=True)


class ProductVariant(Base):
    """Sellable variant: hardware version and/or pack size, with its own official id."""
    __tablename__ = "product_variants"
    __table_args__ = (UniqueConstraint("product_id", "variant_key", name="uq_variant_product_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    variant_key: Mapped[str] = mapped_column(String(200))    # official data-id, or "default"
    source_variant_id: Mapped[Optional[str]] = mapped_column(String(32))
    hardware_version: Mapped[Optional[str]] = mapped_column(String(64))
    pack_label: Mapped[Optional[str]] = mapped_column(String(64))  # "Paquete de 2"
    pack_size: Mapped[Optional[int]] = mapped_column(Integer)
    official_url: Mapped[Optional[str]] = mapped_column(Text)
    image_url: Mapped[Optional[str]] = mapped_column(Text)
    wtb_status: Mapped[str] = mapped_column(String(32), default="unknown")  # has_links | no_links | failed
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    product = relationship("Product", back_populates="variants")
    listings = relationship("RetailerListing", back_populates="variant")


class Retailer(Base):
    __tablename__ = "retailers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    domain: Mapped[str] = mapped_column(String(200), unique=True)
    is_official_store: Mapped[bool] = mapped_column(Boolean, default=False)
    identified_by: Mapped[str] = mapped_column(String(32), default="domain")  # domain | icon | unknown


class RetailerListing(Base):
    """A Where to Buy link published on the official site for one variant."""
    __tablename__ = "retailer_listings"
    __table_args__ = (
        UniqueConstraint("variant_id", "original_url", name="uq_listing_variant_url"),
        Index("ix_listing_retailer", "retailer_id"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    variant_id: Mapped[int] = mapped_column(ForeignKey("product_variants.id"))
    retailer_id: Mapped[int] = mapped_column(ForeignKey("retailers.id"))
    original_url: Mapped[str] = mapped_column(Text)          # exactly as on tp-link.com (tracking kept)
    clean_url: Mapped[Optional[str]] = mapped_column(Text)    # tracking params removed
    final_url: Mapped[Optional[str]] = mapped_column(Text)    # after redirects, when accessible
    retailer_product_id: Mapped[Optional[str]] = mapped_column(Text)  # some retailer slugs exceed 120 chars
    asin: Mapped[Optional[str]] = mapped_column(String(10))
    link_type: Mapped[str] = mapped_column(String(32))        # product | search | category | homepage | other
    found_on: Mapped[str] = mapped_column(String(32))         # detail | listing | both | manual | search
    source_note: Mapped[Optional[str]] = mapped_column(Text)  # evidence for manual/search links (query, title)
    icon_url: Mapped[Optional[str]] = mapped_column(Text)
    verification_status: Mapped[str] = mapped_column(String(32), default="not_checked")
    http_status: Mapped[Optional[int]] = mapped_column(Integer)
    last_verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    variant = relationship("ProductVariant", back_populates="listings")
    retailer = relationship("Retailer")


class UrlHistory(Base):
    """Every change to a listing (new, removed, final URL changed, status changed)."""
    __tablename__ = "url_history"
    id: Mapped[int] = mapped_column(primary_key=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("retailer_listings.id"))
    run_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scraping_runs.id"))
    event: Mapped[str] = mapped_column(String(32))            # added | removed | reappeared | final_url_changed | status_changed
    old_value: Mapped[Optional[str]] = mapped_column(Text)
    new_value: Mapped[Optional[str]] = mapped_column(Text)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ListingObservation(Base):
    """What a retailer product page showed at one moment: price, availability, reviews and content signals.

    Append-only history (one row per visit). A row is also written when the page could not be read
    (blocked, robots.txt, no data source yet) so the scorecard can say *why* a pillar has no data; those
    "no data" rows are only repeated when the reason changes. Values the page does not show stay NULL.
    """
    __tablename__ = "listing_observations"
    __table_args__ = (Index("ix_observation_listing_time", "listing_id", "observed_at"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("retailer_listings.id"))
    run_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scraping_runs.id"))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # ok | partial | blocked | robots | not_found | error | no_source (retailer without an allowed source yet)
    status: Mapped[str] = mapped_column(String(32))
    status_detail: Mapped[Optional[str]] = mapped_column(Text)
    method: Mapped[Optional[str]] = mapped_column(String(64))       # parser / source used, e.g. shopify_tapo
    page_url: Mapped[Optional[str]] = mapped_column(Text)            # URL actually read
    http_status: Mapped[Optional[int]] = mapped_column(Integer)
    # Price
    currency: Mapped[Optional[str]] = mapped_column(String(8))
    price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))           # price a shopper pays now
    regular_price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))   # struck-through price, if any
    recommended_price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))  # PVPR shown on the page
    availability: Mapped[Optional[str]] = mapped_column(String(32))  # in_stock | out_of_stock | preorder | unknown
    # Trust & social proof
    rating: Mapped[Optional[float]] = mapped_column(Float)            # 0-5
    review_count: Mapped[Optional[int]] = mapped_column(Integer)
    # Content & conversion
    title: Mapped[Optional[str]] = mapped_column(Text)
    image_count: Mapped[Optional[int]] = mapped_column(Integer)
    description_chars: Mapped[Optional[int]] = mapped_column(Integer)
    bullet_count: Mapped[Optional[int]] = mapped_column(Integer)
    has_specs: Mapped[Optional[bool]] = mapped_column(Boolean)
    has_video: Mapped[Optional[bool]] = mapped_column(Boolean)
    gtin: Mapped[Optional[str]] = mapped_column(String(32))           # EAN shown by the retailer
    extra: Mapped[Optional[dict]] = mapped_column(JSON)               # promo labels, raw values kept as evidence
    listing = relationship("RetailerListing")


class PriceObservation(Base):
    """Price, stock and promotion of one retailer offer over time (hourly monitor; any future source too).

    Stored as change intervals: a new row only when price, regular price, availability or promotion changes;
    (or after 36 h without readings); while nothing changes the latest row's ``last_seen_at`` and ``checks`` move forward. So the history is
    complete (each value with the period it was seen) without one row per hour. ``first_seen_at`` /
    ``last_seen_at`` bound what TRI actually observed: a gap between rows means no reading, not a value.

    ``offer_key`` identifies the offer at the retailer (Shopify ``handle`` + variant id, ASIN, SKU...).
    ``listing_id`` links it to a Where to Buy listing when the retailer page is one of them; offers the
    retailer sells that are not linked from the official site keep ``listing_id`` NULL (never guessed).
    ``availability = 'not_listed'`` records that the offer disappeared from the retailer's catalogue.
    """
    __tablename__ = "price_observations"
    __table_args__ = (Index("ix_price_obs_offer", "retailer_id", "offer_key", "last_seen_at"),
                      Index("ix_price_obs_listing", "listing_id"))
    id: Mapped[int] = mapped_column(primary_key=True)
    retailer_id: Mapped[int] = mapped_column(ForeignKey("retailers.id"))
    listing_id: Mapped[Optional[int]] = mapped_column(ForeignKey("retailer_listings.id"))
    offer_key: Mapped[str] = mapped_column(Text)
    offer_url: Mapped[Optional[str]] = mapped_column(Text)
    title: Mapped[Optional[str]] = mapped_column(Text)
    sku: Mapped[Optional[str]] = mapped_column(Text)
    gtin: Mapped[Optional[str]] = mapped_column(String(32))
    currency: Mapped[Optional[str]] = mapped_column(String(8))
    price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))            # price a shopper pays
    regular_price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))    # struck-through price, if shown
    recommended_price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))  # PVPR shown by the retailer
    seller: Mapped[Optional[str]] = mapped_column(Text)              # seller of the featured offer (marketplaces)
    on_promo: Mapped[Optional[bool]] = mapped_column(Boolean)
    discount_pct: Mapped[Optional[float]] = mapped_column(Float)              # vs regular_price, when shown
    promo_labels: Mapped[Optional[list]] = mapped_column(JSON)               # retailer's own promo tags/labels
    availability: Mapped[Optional[str]] = mapped_column(String(32))  # in_stock | out_of_stock | preorder | not_listed
    source: Mapped[str] = mapped_column(String(64))                  # e.g. tapo_store_products_json, pc_browser
    evidence: Mapped[Optional[dict]] = mapped_column(JSON)           # raw values read, to audit the parsing
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    checks: Mapped[int] = mapped_column(Integer, default=1)          # readings that confirmed these values
    first_run_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scraping_runs.id"))
    last_run_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scraping_runs.id"))
    retailer = relationship("Retailer")
    listing = relationship("RetailerListing")


class ScrapingRun(Base):
    __tablename__ = "scraping_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    module: Mapped[str] = mapped_column(String(64))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(32), default="running")  # running | completed | failed | partial
    params: Mapped[Optional[dict]] = mapped_column(JSON)
    stats: Mapped[Optional[dict]] = mapped_column(JSON)


class PageCheckpoint(Base):
    """Pages already processed in a run, so an interrupted run can resume."""
    __tablename__ = "page_checkpoints"
    __table_args__ = (UniqueConstraint("run_id", "url", "stage", name="uq_checkpoint"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("scraping_runs.id"))
    stage: Mapped[str] = mapped_column(String(32))
    url: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16))
    done_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ExtractionError(Base):
    __tablename__ = "extraction_errors"
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scraping_runs.id"))
    stage: Mapped[str] = mapped_column(String(32))            # nav | listing | detail | wtb | verify | data_quality
    severity: Mapped[str] = mapped_column(String(16))          # error | warning | info
    url: Mapped[Optional[str]] = mapped_column(Text)
    product_model: Mapped[Optional[str]] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# --- Amazon Vendor Central (SP-API) -------------------------------------------------------------------
# Data of TP-Link's own vendor accounts. Commercially sensitive: never committed to the (public) repository;
# stored only in the database configured with TRI_DATABASE_URL (Supabase).

class AmazonReportRequest(Base):
    """Every SP-API report request: the record of which reports each account is authorised for."""
    __tablename__ = "amazon_report_requests"
    __table_args__ = (Index("ix_amazon_req_account_type", "account", "report_type"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scraping_runs.id"))
    account: Mapped[str] = mapped_column(String(64))                 # label of the refresh token, e.g. "spain"
    marketplace_id: Mapped[str] = mapped_column(String(16))
    report_key: Mapped[str] = mapped_column(String(48))              # TRI name, e.g. sales_manufacturing
    report_type: Mapped[str] = mapped_column(String(80))
    options: Mapped[Optional[dict]] = mapped_column(JSON)
    data_start: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    data_end: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    report_id: Mapped[Optional[str]] = mapped_column(String(64))
    # authorised + DONE | FATAL | CANCELLED | IN_PROGRESS (timeout) ; unauthorised | error before creation
    status: Mapped[str] = mapped_column(String(32))
    http_status: Mapped[Optional[int]] = mapped_column(Integer)
    error_code: Mapped[Optional[str]] = mapped_column(String(120))
    error_message: Mapped[Optional[str]] = mapped_column(Text)        # Amazon's error text, never credentials
    rows: Mapped[Optional[int]] = mapped_column(Integer)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))


class AmazonVendorMetric(Base):
    """One row per account / report / view / period / ASIN, as Amazon reports it.

    Re-running a period overwrites the values (Amazon restates recent days); `first_fetched_at` and
    `fetched_at` show when the row was first and last read. All original fields are kept in `metrics`.
    """
    __tablename__ = "amazon_vendor_metrics"
    __table_args__ = (
        UniqueConstraint("account", "marketplace_id", "report_type", "distributor_view", "selling_program",
                         "report_period", "asin", "start_date", "end_date", name="uq_amazon_metric"),
        Index("ix_amazon_metric_asin", "asin"),
        Index("ix_amazon_metric_start", "start_date"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    account: Mapped[str] = mapped_column(String(64))
    marketplace_id: Mapped[str] = mapped_column(String(16))
    report_type: Mapped[str] = mapped_column(String(80))
    distributor_view: Mapped[str] = mapped_column(String(16), default="")   # MANUFACTURING | SOURCING | ""
    selling_program: Mapped[str] = mapped_column(String(16), default="")    # RETAIL | BUSINESS | FRESH | ""
    report_period: Mapped[str] = mapped_column(String(16))                  # DAY | WEEK | ... | HOUR
    asin: Mapped[str] = mapped_column(String(16))
    start_date: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    end_date: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    currency: Mapped[Optional[str]] = mapped_column(String(8))
    ordered_revenue: Mapped[Optional[float]] = mapped_column(Numeric(14, 2))
    ordered_units: Mapped[Optional[int]] = mapped_column(Integer)
    shipped_revenue: Mapped[Optional[float]] = mapped_column(Numeric(14, 2))
    shipped_cogs: Mapped[Optional[float]] = mapped_column(Numeric(14, 2))
    shipped_units: Mapped[Optional[int]] = mapped_column(Integer)
    customer_returns: Mapped[Optional[int]] = mapped_column(Integer)
    glance_views: Mapped[Optional[int]] = mapped_column(Integer)
    net_ppm: Mapped[Optional[float]] = mapped_column(Float)
    sellable_on_hand_units: Mapped[Optional[int]] = mapped_column(Integer)
    sellable_on_hand_cost: Mapped[Optional[float]] = mapped_column(Numeric(14, 2))
    unsellable_on_hand_units: Mapped[Optional[int]] = mapped_column(Integer)
    open_po_units: Mapped[Optional[int]] = mapped_column(Integer)
    unfilled_customer_ordered_units: Mapped[Optional[int]] = mapped_column(Integer)
    sourceable_oos_rate: Mapped[Optional[float]] = mapped_column(Float)
    procurable_oos_rate: Mapped[Optional[float]] = mapped_column(Float)
    sell_through_rate: Mapped[Optional[float]] = mapped_column(Float)
    receive_fill_rate: Mapped[Optional[float]] = mapped_column(Float)
    forecast_units: Mapped[Optional[float]] = mapped_column(Float)         # mean forecast (forecasting report)
    metrics: Mapped[Optional[dict]] = mapped_column(JSON)                  # every field of the report row
    request_id: Mapped[Optional[int]] = mapped_column(ForeignKey("amazon_report_requests.id"))
    first_fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AmazonCatalogItem(Base):
    """Catalog data of an ASIN (Catalog Items API) and its link to the Product Master."""
    __tablename__ = "amazon_catalog_items"
    __table_args__ = (UniqueConstraint("marketplace_id", "asin", name="uq_amazon_item"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    marketplace_id: Mapped[str] = mapped_column(String(16))
    asin: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(32), default="pending")  # ok | not_found | failed | pending
    status_detail: Mapped[Optional[str]] = mapped_column(Text)
    title: Mapped[Optional[str]] = mapped_column(Text)
    brand: Mapped[Optional[str]] = mapped_column(String(120))
    manufacturer: Mapped[Optional[str]] = mapped_column(String(200))
    model_number: Mapped[Optional[str]] = mapped_column(String(200))
    part_number: Mapped[Optional[str]] = mapped_column(String(200))
    eans: Mapped[Optional[list]] = mapped_column(JSON)
    product_type: Mapped[Optional[str]] = mapped_column(String(120))
    browse_classification: Mapped[Optional[str]] = mapped_column(String(300))
    package_quantity: Mapped[Optional[int]] = mapped_column(Integer)
    image_url: Mapped[Optional[str]] = mapped_column(Text)
    image_count: Mapped[Optional[int]] = mapped_column(Integer)
    bullet_count: Mapped[Optional[int]] = mapped_column(Integer)
    sales_rank: Mapped[Optional[int]] = mapped_column(Integer)                 # best classification rank
    sales_rank_category: Mapped[Optional[str]] = mapped_column(String(300))
    raw: Mapped[Optional[dict]] = mapped_column(JSON)
    # Product Master link. method: wtb_link (ASIN in an official Where to Buy link) | ean | model_number
    # | manual | unmapped. Never guessed from the title alone.
    product_id: Mapped[Optional[int]] = mapped_column(ForeignKey("products.id"))
    variant_id: Mapped[Optional[int]] = mapped_column(ForeignKey("product_variants.id"))
    mapping_method: Mapped[str] = mapped_column(String(32), default="unmapped")
    mapping_note: Mapped[Optional[str]] = mapped_column(Text)
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    fetched_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))


class AmazonCatalogObservation(Base):
    """Append-only history of what Amazon showed for an ASIN: sales rank and content signals."""
    __tablename__ = "amazon_catalog_observations"
    __table_args__ = (Index("ix_amazon_catobs_asin_time", "asin", "observed_at"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    marketplace_id: Mapped[str] = mapped_column(String(16))
    asin: Mapped[str] = mapped_column(String(16))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    title: Mapped[Optional[str]] = mapped_column(Text)
    image_count: Mapped[Optional[int]] = mapped_column(Integer)
    bullet_count: Mapped[Optional[int]] = mapped_column(Integer)
    sales_rank: Mapped[Optional[int]] = mapped_column(Integer)
    sales_rank_category: Mapped[Optional[str]] = mapped_column(String(300))
    sales_ranks: Mapped[Optional[list]] = mapped_column(JSON)


# --- Amazon.es product pages (public pages, read in a browser) --------------------------------------------
# What any visitor sees on amazon.es/dp/<ASIN>. Stored only in TRI_DATABASE_URL (Supabase), never committed.

class AmazonPageObservation(Base):
    """One visit to an Amazon.es product page: featured offer (Buy Box), other offers, content and ratings.

    Append-only history. A visit that hit a captcha or a missing page is also recorded (status) so a gap is
    never mistaken for "no listing". Values the page did not show stay NULL.
    """
    __tablename__ = "amazon_page_observations"
    __table_args__ = (Index("ix_amazon_pageobs_asin_time", "asin", "observed_at"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scraping_runs.id"))
    marketplace_id: Mapped[str] = mapped_column(String(16), default="A1RKKUPIHCS9HS")
    asin: Mapped[str] = mapped_column(String(16))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    status: Mapped[str] = mapped_column(String(32))     # ok | captcha | not_found | error
    status_detail: Mapped[Optional[str]] = mapped_column(Text)
    page_url: Mapped[Optional[str]] = mapped_column(Text)
    delivery_location: Mapped[Optional[str]] = mapped_column(String(200))
    # Featured offer (Buy Box)
    title: Mapped[Optional[str]] = mapped_column(Text)
    currency: Mapped[Optional[str]] = mapped_column(String(8))
    price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))
    list_price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))
    list_price_type: Mapped[Optional[str]] = mapped_column(String(16))   # recommended | previous
    unit_price: Mapped[Optional[str]] = mapped_column(String(120))
    availability: Mapped[Optional[str]] = mapped_column(Text)
    availability_status: Mapped[Optional[str]] = mapped_column(String(32))  # in_stock | out_of_stock | limited | preorder | other
    has_buybox: Mapped[Optional[bool]] = mapped_column(Boolean)
    buybox_seller: Mapped[Optional[str]] = mapped_column(String(300))
    buybox_seller_id: Mapped[Optional[str]] = mapped_column(String(32))
    buybox_ships_from: Mapped[Optional[str]] = mapped_column(String(300))
    sold_by_amazon: Mapped[Optional[bool]] = mapped_column(Boolean)
    # Other offers
    other_offers_count: Mapped[Optional[int]] = mapped_column(Integer)
    other_offers_from: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))
    other_offers_label: Mapped[Optional[str]] = mapped_column(String(120))
    offers_read: Mapped[Optional[int]] = mapped_column(Integer)          # offers stored in amazon_offer_observations
    # Promotions & badges
    coupon: Mapped[Optional[str]] = mapped_column(Text)
    promotion: Mapped[Optional[str]] = mapped_column(Text)
    deal_badge: Mapped[Optional[str]] = mapped_column(Text)
    amazons_choice: Mapped[Optional[bool]] = mapped_column(Boolean)
    best_seller_badge: Mapped[Optional[str]] = mapped_column(Text)
    bought_last_month: Mapped[Optional[int]] = mapped_column(Integer)
    # Ratings
    rating: Mapped[Optional[float]] = mapped_column(Float)
    rating_count: Mapped[Optional[int]] = mapped_column(Integer)
    rating_histogram: Mapped[Optional[dict]] = mapped_column(JSON)
    review_summary: Mapped[Optional[str]] = mapped_column(Text)
    # Content
    bullet_count: Mapped[Optional[int]] = mapped_column(Integer)
    bullets: Mapped[Optional[list]] = mapped_column(JSON)
    description_chars: Mapped[Optional[int]] = mapped_column(Integer)
    has_aplus: Mapped[Optional[bool]] = mapped_column(Boolean)
    has_brand_story: Mapped[Optional[bool]] = mapped_column(Boolean)
    image_count: Mapped[Optional[int]] = mapped_column(Integer)
    video_count: Mapped[Optional[int]] = mapped_column(Integer)
    has_video: Mapped[Optional[bool]] = mapped_column(Boolean)
    has_variations: Mapped[Optional[bool]] = mapped_column(Boolean)
    main_image: Mapped[Optional[str]] = mapped_column(Text)
    brand: Mapped[Optional[str]] = mapped_column(String(120))
    model_number: Mapped[Optional[str]] = mapped_column(String(200))
    first_available: Mapped[Optional[str]] = mapped_column(String(64))
    sales_rank: Mapped[Optional[int]] = mapped_column(Integer)
    sales_rank_category: Mapped[Optional[str]] = mapped_column(String(300))
    sales_ranks: Mapped[Optional[list]] = mapped_column(JSON)
    breadcrumbs: Mapped[Optional[list]] = mapped_column(JSON)


class AmazonOfferObservation(Base):
    """One offer of the 'Otros vendedores' panel at one visit (Amazon, the brand store or a third party)."""
    __tablename__ = "amazon_offer_observations"
    __table_args__ = (Index("ix_amazon_offerobs_asin_time", "asin", "observed_at"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    observation_id: Mapped[int] = mapped_column(ForeignKey("amazon_page_observations.id", ondelete="CASCADE"))
    asin: Mapped[str] = mapped_column(String(16))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    position: Mapped[Optional[int]] = mapped_column(Integer)
    is_buybox: Mapped[bool] = mapped_column(Boolean, default=False)
    seller: Mapped[Optional[str]] = mapped_column(String(300))
    seller_id: Mapped[Optional[str]] = mapped_column(String(32))
    price: Mapped[Optional[float]] = mapped_column(Numeric(10, 2))
    condition: Mapped[Optional[str]] = mapped_column(String(120))
    ships_from: Mapped[Optional[str]] = mapped_column(String(300))
    fba: Mapped[Optional[bool]] = mapped_column(Boolean)
    seller_rating: Mapped[Optional[float]] = mapped_column(Float)
    seller_ratings_count: Mapped[Optional[int]] = mapped_column(Integer)
    seller_positive_pct: Mapped[Optional[int]] = mapped_column(Integer)
    delivery: Mapped[Optional[str]] = mapped_column(Text)


class AmazonReview(Base):
    """A customer review shown on the product page. One row per review (deduplicated); reviewer names are not
    stored. Amazon shows ~8-13 reviews per page without signing in; the full list is not read."""
    __tablename__ = "amazon_reviews"
    __table_args__ = (UniqueConstraint("asin", "review_id", name="uq_amazon_review"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    asin: Mapped[str] = mapped_column(String(16))
    review_id: Mapped[str] = mapped_column(String(32))
    rating: Mapped[Optional[float]] = mapped_column(Float)
    title: Mapped[Optional[str]] = mapped_column(Text)
    body: Mapped[Optional[str]] = mapped_column(Text)
    review_date: Mapped[Optional[str]] = mapped_column(String(10))       # YYYY-MM-DD
    country: Mapped[Optional[str]] = mapped_column(String(80))
    verified: Mapped[Optional[bool]] = mapped_column(Boolean)
    helpful_votes: Mapped[Optional[int]] = mapped_column(Integer)
    variant: Mapped[Optional[str]] = mapped_column(String(300))
    translated: Mapped[Optional[bool]] = mapped_column(Boolean)
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AmazonImageText(Base):
    """Text read (OCR, on the computer that reads the pages) from one Amazon image: a gallery, A+ or Brand Story
    picture. Keyed by the image id, which Amazon changes when the picture changes, so each image is read once."""
    __tablename__ = "amazon_image_texts"
    __table_args__ = (UniqueConstraint("image_key", name="uq_amazon_image_text"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    image_key: Mapped[str] = mapped_column(String(300))
    url: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16))            # ok | no_text | failed
    text: Mapped[Optional[str]] = mapped_column(Text)
    lang: Mapped[Optional[str]] = mapped_column(String(8))     # tri/core/language.py key, None = undecided
    engine: Mapped[Optional[str]] = mapped_column(String(40))
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AmazonContentLanguage(Base):
    """Language of one content block (A+, Brand Story, gallery images) of an Amazon.es page at one visit.
    verdict: es | <other language key> | mixed (Spanish and another language) | unknown (nothing decidable).
    No row = the block was not on the page (or the visit predates this check)."""
    __tablename__ = "amazon_content_languages"
    __table_args__ = (UniqueConstraint("observation_id", "section", name="uq_amazon_content_lang"),
                      Index("ix_amazon_content_lang_asin_time", "asin", "observed_at"))
    id: Mapped[int] = mapped_column(primary_key=True)
    observation_id: Mapped[int] = mapped_column(ForeignKey("amazon_page_observations.id", ondelete="CASCADE"))
    asin: Mapped[str] = mapped_column(String(16))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    section: Mapped[str] = mapped_column(String(16))           # aplus | brand_story | images
    verdict: Mapped[str] = mapped_column(String(8))
    units_total: Mapped[int] = mapped_column(Integer, default=0)     # text blocks + images in the section
    units_checked: Mapped[int] = mapped_column(Integer, default=0)   # with a decided language
    units_es: Mapped[int] = mapped_column(Integer, default=0)
    units_foreign: Mapped[int] = mapped_column(Integer, default=0)
    images_total: Mapped[int] = mapped_column(Integer, default=0)
    images_read: Mapped[int] = mapped_column(Integer, default=0)     # images whose text was read (OCR)
    foreign_items: Mapped[Optional[list]] = mapped_column(JSON)      # [{kind, lang, url, sample}] to find and fix


# --- Notifications --------------------------------------------------------------------------------------
# Events are detected from the history tables (prices, links, Amazon pages, runs) and shared by everyone.
# Settings, subscriptions and deliveries belong to one platform user (Supabase Auth user id): on Supabase each
# user reads and writes only their own rows (supabase/web_access.sql). See docs/notifications.md.

class NotificationEvent(Base):
    """One change worth telling someone about (a price drop, a lost Buy Box...). Deduplicated by ``dedup_key``,
    which names the source row, so re-running detection never creates the same event twice."""
    __tablename__ = "notification_events"
    __table_args__ = (UniqueConstraint("dedup_key", name="uq_notification_event_key"),
                      Index("ix_notification_event_topic_time", "topic", "detected_at"))
    id: Mapped[int] = mapped_column(primary_key=True)
    topic: Mapped[str] = mapped_column(String(32))               # see tri/modules/notifications/topics.py
    dedup_key: Mapped[str] = mapped_column(String(200))
    severity: Mapped[str] = mapped_column(String(16), default="info")   # info | warning | critical
    occurred_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))  # when the source saw it
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    brand: Mapped[Optional[str]] = mapped_column(String(64))     # NULL when the offer is not linked to a product
    retailer: Mapped[Optional[str]] = mapped_column(String(120))
    model: Mapped[Optional[str]] = mapped_column(String(200))
    product_id: Mapped[Optional[int]] = mapped_column(ForeignKey("products.id"))   # canonical product (web page)
    variant_id: Mapped[Optional[int]] = mapped_column(ForeignKey("product_variants.id"))
    listing_id: Mapped[Optional[int]] = mapped_column(ForeignKey("retailer_listings.id"))
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[Optional[str]] = mapped_column(Text)
    url: Mapped[Optional[str]] = mapped_column(Text)              # retailer page, when there is one
    old_value: Mapped[Optional[str]] = mapped_column(Text)
    new_value: Mapped[Optional[str]] = mapped_column(Text)
    change_pct: Mapped[Optional[float]] = mapped_column(Float)    # price topics: signed % change
    source_table: Mapped[Optional[str]] = mapped_column(String(64))
    source_id: Mapped[Optional[int]] = mapped_column(Integer)


class NotificationSettings(Base):
    """A user's general notification settings: digest time and pause. Written by the user from the web."""
    __tablename__ = "notification_settings"
    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)   # Supabase auth.users.id
    email: Mapped[Optional[str]] = mapped_column(String(320))   # informative; on Supabase the login email is used
    digest_hour: Mapped[int] = mapped_column(Integer, default=8)         # 0-23, in `timezone`
    digest_weekday: Mapped[int] = mapped_column(Integer, default=0)      # 0 = Monday (weekly digest)
    timezone: Mapped[str] = mapped_column(String(64), default="Europe/Madrid")
    paused: Mapped[bool] = mapped_column(Boolean, default=False)
    # Server defaults: these rows are inserted from the web (PostgREST), not only by Python.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class UserAccess(Base):
    """Section a user can open in the web, and whether they can change its data. No row = no access. Section
    ``admin`` = administrator: everything, and the Accesos page. The rules live in supabase/web_access.sql."""
    __tablename__ = "user_access"
    __table_args__ = (CheckConstraint("section IN ('intelligence', 'amazon', 'marketing', 'admin')", name="ck_user_access_section"),
                      CheckConstraint("level IN ('view', 'edit')", name="ck_user_access_level"))
    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)    # Supabase auth.users.id
    section: Mapped[str] = mapped_column(String(32), primary_key=True)
    level: Mapped[str] = mapped_column(String(8), default="view")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_by: Mapped[Optional[str]] = mapped_column(String(64))         # NULL = set by the setup script


class NotificationSubscription(Base):
    """What a user wants to hear about (topic + optional filters), when (frequency) and where (channels)."""
    __tablename__ = "notification_subscriptions"
    __table_args__ = (UniqueConstraint("user_id", "topic", name="uq_notification_sub_user_topic"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("notification_settings.user_id", ondelete="CASCADE"))
    topic: Mapped[str] = mapped_column(String(32))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    in_app: Mapped[bool] = mapped_column(Boolean, default=True)        # TRI platform inbox
    email: Mapped[bool] = mapped_column(Boolean, default=False)
    frequency: Mapped[str] = mapped_column(String(16), default="instant")   # instant | daily | weekly
    brands: Mapped[Optional[list]] = mapped_column(JSON)        # empty/NULL = all brands
    retailers: Mapped[Optional[list]] = mapped_column(JSON)     # empty/NULL = all retailers
    min_change_pct: Mapped[Optional[float]] = mapped_column(Float)   # price topics: smallest change that counts
    # Server defaults: these rows are inserted from the web (PostgREST), not only by Python.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class NotificationDelivery(Base):
    """One event for one user on one channel. ``app`` rows show in the platform from ``due_at``; ``email`` rows
    are sent by the hourly job once ``due_at`` has passed (instant = next run; daily/weekly = digest time)."""
    __tablename__ = "notification_deliveries"
    __table_args__ = (UniqueConstraint("user_id", "event_id", "channel", name="uq_notification_delivery"),
                      Index("ix_notification_delivery_due", "channel", "status", "due_at"),
                      Index("ix_notification_delivery_user", "user_id", "channel", "due_at"))
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64))
    event_id: Mapped[int] = mapped_column(ForeignKey("notification_events.id", ondelete="CASCADE"))
    channel: Mapped[str] = mapped_column(String(8))              # app | email
    frequency: Mapped[str] = mapped_column(String(16), default="instant")
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(16), default="pending")  # app: ready · email: pending|sent|failed|expired
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    read_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))   # app: set by the user
    error: Mapped[Optional[str]] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    event = relationship("NotificationEvent")


class NotificationCursor(Base):
    """Last source row already scanned by each detector, so every run only looks at what is new."""
    __tablename__ = "notification_cursors"
    name: Mapped[str] = mapped_column(String(64), primary_key=True)
    last_id: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# --- Keywords ---------------------------------------------------------------------------------------------
# J's keyword repository (Excel), imported with `python -m tri.cli import-keywords <file.xlsx>`. Kept only in the
# database (Supabase), never in the public repository. The web measures "keyword health" from it.

class AmazonSearchTerm(Base):
    """Top 3 clicked products of a search term on Amazon in one week (Brand Analytics), only for the terms of our
    keyword repository. No row for a keyword = the term is not in Amazon's report that week."""
    __tablename__ = "amazon_search_terms"
    __table_args__ = (UniqueConstraint("marketplace_id", "week_start", "search_term", "asin", name="uq_amazon_search_term"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    marketplace_id: Mapped[str] = mapped_column(String(20))
    week_start: Mapped[date] = mapped_column(Date)
    week_end: Mapped[date] = mapped_column(Date)
    keyword: Mapped[str] = mapped_column(String(200))            # as in `keywords`
    search_term: Mapped[str] = mapped_column(Text)               # as Amazon writes it
    search_rank: Mapped[Optional[int]] = mapped_column(Integer)  # 1 = the most searched term of the marketplace
    asin: Mapped[str] = mapped_column(String(16))
    item_name: Mapped[Optional[str]] = mapped_column(Text)
    click_rank: Mapped[Optional[int]] = mapped_column(Integer)   # 1-3
    click_share: Mapped[Optional[float]] = mapped_column(Float)
    conversion_share: Mapped[Optional[float]] = mapped_column(Float)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AmazonAsinLink(Base):
    """What a person decided about an ASIN that TRI could not link by itself: its product, or none in our catalogue
    (product_id NULL). Written from the web by signed-in users; the Amazon sync applies it before any other method."""
    __tablename__ = "amazon_asin_links"
    asin: Mapped[str] = mapped_column(String(16), primary_key=True)
    product_id: Mapped[Optional[int]] = mapped_column(ForeignKey("products.id"))
    # Server defaults: these rows are inserted from the web (PostgREST), not only by Python.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class TargetAssortment(Base):
    """Which key products each retailer should list (target assortment). Shared by the whole team and written from the
    web by signed-in users; TRI only proposes a draft. A product taken off the list keeps its row, inactive."""
    __tablename__ = "target_assortment"
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), primary_key=True)
    retailer: Mapped[str] = mapped_column(ForeignKey("retailers.name"), primary_key=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    # Server defaults: these rows are inserted from the web (PostgREST), not only by Python.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


# --- Retail Marketing ---------------------------------------------------------------------------------------
# Actions, display roll-outs, product dummies and physical stores. Typed in or imported from Excel in the web by
# signed-in users (PostgREST), so ids are UUIDs created by the browser and every default is also a server default.
# Nothing is deleted: a removed row keeps its history with active = false. Status codes: web/js/data/marketing.js.
# The repository is public: this data lives only in the database, never in the repository or its exports.

class _MarketingRow:
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


def _unique_active(name: str, *columns) -> Index:
    """Unique among the rows in use, so something removed can be created again."""
    return Index(name, *columns, unique=True, sqlite_where=text("active"), postgresql_where=text("active"))


class MarketingStore(_MarketingRow, Base):
    """One physical store of a retailer (not the online shop of `retailers`)."""
    __tablename__ = "marketing_stores"
    __table_args__ = (_unique_active("uq_marketing_store", "retailer", "name"),)
    retailer: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    city: Mapped[Optional[str]] = mapped_column(Text)
    code: Mapped[Optional[str]] = mapped_column(Text)               # the retailer's own store code
    display_group: Mapped[Optional[str]] = mapped_column(Text)      # type of display or cluster
    visit_frequency: Mapped[str] = mapped_column(String(16), default="none", server_default="none")
    last_visit: Mapped[Optional[date]] = mapped_column(Date)
    last_inventory: Mapped[Optional[date]] = mapped_column(Date)
    incident: Mapped[Optional[str]] = mapped_column(Text)           # open incident; empty = none
    notes: Mapped[Optional[str]] = mapped_column(Text)


class MarketingProject(_MarketingRow, Base):
    """A display model rolled out in several stores."""
    __tablename__ = "marketing_projects"
    __table_args__ = (_unique_active("uq_marketing_project", "name"),)
    name: Mapped[str] = mapped_column(Text)
    brand: Mapped[Optional[str]] = mapped_column(String(64))
    phase: Mapped[str] = mapped_column(String(16), default="design", server_default="design")
    target_date: Mapped[Optional[date]] = mapped_column(Date)
    supplier: Mapped[Optional[str]] = mapped_column(Text)
    owner: Mapped[Optional[str]] = mapped_column(Text)
    notes: Mapped[Optional[str]] = mapped_column(Text)


class MarketingDisplay(_MarketingRow, Base):
    """The display of a project in one store."""
    __tablename__ = "marketing_displays"
    __table_args__ = (_unique_active("uq_marketing_display", "project_id", "store_id"),)
    project_id: Mapped[str] = mapped_column(ForeignKey("marketing_projects.id"))
    store_id: Mapped[str] = mapped_column(ForeignKey("marketing_stores.id"))
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default="pending")
    planned_date: Mapped[Optional[date]] = mapped_column(Date)
    installed_date: Mapped[Optional[date]] = mapped_column(Date)
    photo: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    photo_url: Mapped[Optional[str]] = mapped_column(Text)
    notes: Mapped[Optional[str]] = mapped_column(Text)


class MarketingModel(_MarketingRow, Base):
    """A product shown as a dummy, and the retailers whose stores show it. Linked to the Product Master by model name
    in the web (retail TC models lead to their Tapo product)."""
    __tablename__ = "marketing_models"
    __table_args__ = (_unique_active("uq_marketing_model", "model"),)
    model: Mapped[str] = mapped_column(Text)
    brand: Mapped[Optional[str]] = mapped_column(String(64))
    category: Mapped[Optional[str]] = mapped_column(Text)
    retailers: Mapped[list] = mapped_column(JSON, default=list, server_default="[]")


class MarketingDummy(_MarketingRow, Base):
    """Loose units of a model in one place (store_id NULL = our warehouse) and condition. A 2-pack is 2 units."""
    __tablename__ = "marketing_dummies"
    __table_args__ = (
        _unique_active("uq_marketing_dummy", "model_id", text("coalesce(store_id, '')"), "status"),
        CheckConstraint("units >= 0", name="ck_marketing_dummy_units"))
    model_id: Mapped[str] = mapped_column(ForeignKey("marketing_models.id"))
    store_id: Mapped[Optional[str]] = mapped_column(ForeignKey("marketing_stores.id"))
    units: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="ok", server_default="ok")
    moved_on: Mapped[Optional[date]] = mapped_column(Date)
    notes: Mapped[Optional[str]] = mapped_column(Text)


class MarketingMovement(_MarketingRow, Base):
    """Dummy units that came in (positive) or went out (negative) and, when they went out, who they were for: a store
    or anybody else, as text. The stock itself is in MarketingDummy."""
    __tablename__ = "marketing_movements"
    __table_args__ = (CheckConstraint("units <> 0", name="ck_marketing_movement_units"),)
    model_id: Mapped[str] = mapped_column(ForeignKey("marketing_models.id"))
    units: Mapped[int] = mapped_column(Integer)
    recipient: Mapped[Optional[str]] = mapped_column(Text)
    moved_on: Mapped[Optional[date]] = mapped_column(Date)
    notes: Mapped[Optional[str]] = mapped_column(Text)


class MarketingAction(_MarketingRow, Base):
    """A campaign or action with one retailer."""
    __tablename__ = "marketing_actions"
    name: Mapped[str] = mapped_column(Text)
    retailer: Mapped[str] = mapped_column(Text)
    type: Mapped[Optional[str]] = mapped_column(String(32))
    brand: Mapped[Optional[str]] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), default="idea", server_default="idea")
    owner: Mapped[Optional[str]] = mapped_column(Text)
    start_date: Mapped[Optional[date]] = mapped_column(Date)
    end_date: Mapped[Optional[date]] = mapped_column(Date)
    products: Mapped[Optional[str]] = mapped_column(Text)
    url: Mapped[Optional[str]] = mapped_column(Text)
    next_step: Mapped[Optional[str]] = mapped_column(Text)
    next_step_date: Mapped[Optional[date]] = mapped_column(Date)
    result: Mapped[Optional[str]] = mapped_column(Text)
    notes: Mapped[Optional[str]] = mapped_column(Text)


class Keyword(Base):
    """One search keyword to track, with the attributes of the keyword repository. Re-importing updates rows
    by keyword; keywords no longer in the file are kept but marked inactive (history is not lost)."""
    __tablename__ = "keywords"
    __table_args__ = (UniqueConstraint("keyword", name="uq_keyword"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    keyword: Mapped[str] = mapped_column(String(200))
    category: Mapped[Optional[str]] = mapped_column(String(120))
    subcategory: Mapped[Optional[str]] = mapped_column(String(120))
    product_type: Mapped[Optional[str]] = mapped_column(String(120))
    feature: Mapped[Optional[str]] = mapped_column(String(120))
    use_case: Mapped[Optional[str]] = mapped_column(String(120))
    intent: Mapped[Optional[str]] = mapped_column(String(64))
    keyword_type: Mapped[Optional[str]] = mapped_column(String(64))
    synonym_group: Mapped[Optional[str]] = mapped_column(String(32))
    is_group_main: Mapped[Optional[bool]] = mapped_column(Boolean)
    demand_score: Mapped[Optional[float]] = mapped_column(Float)
    priority: Mapped[Optional[str]] = mapped_column(String(4))
    recommended_use: Mapped[Optional[str]] = mapped_column(Text)
    source_file: Mapped[Optional[str]] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
