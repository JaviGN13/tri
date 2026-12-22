"""Notification topics. The same ids are listed for the web in web/js/data/notifications.js (a test checks both)."""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Topic:
    id: str
    group: str
    label: str            # Spanish, as shown in emails
    price_threshold: bool = False   # accepts a minimum % change filter


TOPICS: tuple[Topic, ...] = (
    Topic("price_drop", "Precio y stock", "Bajadas de precio", price_threshold=True),
    Topic("price_rise", "Precio y stock", "Subidas de precio", price_threshold=True),
    Topic("out_of_stock", "Precio y stock", "Sin stock"),
    Topic("back_in_stock", "Precio y stock", "Vuelve a haber stock"),
    Topic("promo_start", "Promociones", "Promoción nueva"),
    Topic("promo_end", "Promociones", "Fin de promoción"),
    Topic("link_added", "Enlaces de compra", "Enlace de compra nuevo"),
    Topic("link_removed", "Enlaces de compra", "Enlace de compra retirado"),
    Topic("link_broken", "Enlaces de compra", "Enlace roto"),
    Topic("content_language", "Contenido", "Contenido en otro idioma"),
    Topic("buybox_change", "Amazon", "Cambio de Buy Box en Amazon"),
    Topic("source_stopped", "Sistema", "Fuente de datos parada"),
    Topic("job_failed", "Sistema", "Fallo de una extracción"),
)

TOPIC_BY_ID = {t.id: t for t in TOPICS}
FREQUENCIES = ("instant", "daily", "weekly")
CHANNELS = ("app", "email")
