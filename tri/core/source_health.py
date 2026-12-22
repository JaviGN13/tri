"""Data sources TRI depends on and how old their last reading may be before they count as stopped.

One definition for everything: the SQL view ``web_source_health`` (tri/db/views.py) is built from it, the web reads
that view, and the notifications job raises "Fuente parada" from it. Add a source here and it appears in all three.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

try:
    MADRID = ZoneInfo("Europe/Madrid")
except Exception:      # Windows Python without the time zone database: UTC is close enough here
    MADRID = timezone.utc


@dataclass(frozen=True)
class DataSource:
    id: str
    label: str              # Spanish, shown in the web and in notices
    retailer: str | None    # retailer it feeds, None = not a shop
    runs_on: str            # "cloud" | "pc"
    max_age_hours: int      # for the PC, weekend hours do not count (it may be switched off)
    table: str
    column: str
    where: str = "1 = 1"
    hint: str = ""          # what to do when it stops (Spanish)


PC_HINT = "Comprueba que el PC está encendido y con la sesión iniciada: la lectura sigue sola a la hora siguiente."
CLOUD_HINT = "Revisa la última ejecución en GitHub Actions."

SOURCES: tuple[DataSource, ...] = (
    DataSource("mediamarkt_pc", "MediaMarkt: precio, stock y ficha", "MediaMarkt", "pc", 24, "price_observations", "last_seen_at",
               "source = 'pc_browser' AND retailer_id IN (SELECT id FROM retailers WHERE name = 'MediaMarkt')", PC_HINT),
    DataSource("amazon_pages_pc", "Amazon.es: fichas, opiniones y contenido", "Amazon", "pc", 24, "amazon_page_observations",
               "observed_at", "status = 'ok'", PC_HINT),
    DataSource("amazon_pricing", "Amazon: precio y Buy Box (API)", "Amazon", "cloud", 24, "price_observations", "last_seen_at",
               "source = 'spapi_item_offers'", CLOUD_HINT),
    DataSource("tapo_store", "Tienda Oficial Tapo: precio y stock", "Tienda Oficial Tapo", "cloud", 24, "price_observations",
               "last_seen_at", "source = 'tapo_store_products_json'", CLOUD_HINT),
    DataSource("amazon_vendor", "Amazon Vendor: ventas, tráfico e inventario", None, "cloud", 72, "amazon_report_requests",
               "finished_at", "status = 'DONE' AND rows > 0 AND report_type LIKE 'GET_VENDOR_%'", CLOUD_HINT),
    DataSource("catalogue", "Catálogo oficial y Dónde comprar", None, "cloud", 24 * 9, "scraping_runs", "finished_at",
               "module = 'catalogue_tplink_es' AND status = 'completed'", CLOUD_HINT),
)

SOURCE_BY_ID = {s.id: s for s in SOURCES}


def _q(value: str | None) -> str:
    return "CAST(NULL AS VARCHAR(64))" if value is None else "CAST('" + value.replace("'", "''") + "' AS VARCHAR(200))"


def health_view_sql() -> str:
    """One row per source with the time of its last reading that brought data (NULL = none yet)."""
    return "\nUNION ALL\n".join(
        f"SELECT {i} AS position, {_q(s.id)} AS source_id, {_q(s.label)} AS label, "
        f"CAST({_q(s.retailer)} AS VARCHAR(64)) AS retailer, {_q(s.runs_on)} AS runs_on, "
        f"{s.max_age_hours} AS max_age_hours, {_q(s.hint)} AS hint, "
        f"(SELECT MAX({s.column}) FROM {s.table} WHERE {s.where}) AS last_data_at" for i, s in enumerate(SOURCES))


def age_hours(last: datetime, now: datetime, skip_weekends: bool) -> float:
    """Hours between two aware datetimes; with ``skip_weekends``, Saturday and Sunday (Madrid) do not count.
    The web has the same rule in web/js/data/sourceHealth.js."""
    if now <= last:
        return 0.0
    if not skip_weekends:
        return (now - last).total_seconds() / 3600
    a, b, total = last.astimezone(MADRID), now.astimezone(MADRID), 0.0
    while a.date() <= b.date():
        midnight = datetime(a.year, a.month, a.day, tzinfo=MADRID) + timedelta(days=1)
        end = min(midnight, b)
        if a.weekday() < 5:
            total += (end - a).total_seconds() / 3600
        a = midnight
    return total


def is_stopped(source: DataSource, last: datetime | None, now: datetime) -> bool:
    return last is not None and age_hours(last, now, source.runs_on == "pc") > source.max_age_hours
