"""Which source the hourly monitor uses for each retailer, and why some retailers have none yet.

``method=None``: TRI does not request that retailer. The reason and the pending route are shown in the run
report, so a retailer without data is never mistaken for one without stock or promotions.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class MonitorSource:
    method: Optional[str]
    reason: Optional[str] = None
    next_step: Optional[str] = None


MONITORED_RETAILERS = ("Tienda Oficial Tapo", "Amazon", "PcComponentes", "El Corte Inglés", "MediaMarkt")

SOURCES: dict[str, MonitorSource] = {
    # Shopify publishes the whole catalogue (price, compare-at price, availability) at /products.json, which
    # robots.txt allows: one or two requests an hour cover every product.
    "Tienda Oficial Tapo": MonitorSource("tapo_store_products_json"),
    "Amazon": MonitorSource(
        None, "Amazon.es muestra captcha a las visitas automatizadas desde la nube; no se rodea.",
        "Monitor de fichas en el PC de J (amazon-pages) o API de Amazon (Creators API / SP-API)."),
    "PcComponentes": MonitorSource(
        None, "Cloudflare bloquea las visitas automatizadas (403); no se rodea.",
        "Feed de productos de afiliados (Awin) o informes del KAM."),
    "El Corte Inglés": MonitorSource(
        None, "Responde 403 a las visitas automatizadas desde la nube; no se rodea.",
        "Feed de afiliados o informes del KAM."),
    "MediaMarkt": MonitorSource(
        None, "Bloquea las visitas automatizadas (403); no se rodea.",
        "Feed de afiliados (Tradedoubler) o informes del KAM."),
}


def source_for(retailer: str) -> MonitorSource:
    return SOURCES.get(retailer, MonitorSource(None, "Sin fuente configurada."))
