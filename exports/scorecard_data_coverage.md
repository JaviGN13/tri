# Cobertura de datos del scorecard

Fichas de tienda (enlaces de Dónde comprar) con dato para cada pilar. Presence se calcula con los enlaces y siempre tiene dato. Sin dato no significa puntuación baja: el pilar queda pendiente.

| Tienda | Fichas | Price | Trust | Content | Motivo principal sin datos | Siguiente paso |
|---|---:|---:|---:|---:|---|---|
| Amazon | 385 | 340 | 0 | 0 | Desde la nube Amazon muestra captcha. Las fichas se leen aparte, desde un ordenador en España (sección «Amazon.es: fichas»). | python -m tri.cli amazon-pages (docs/amazon_pages.md). |
| PcComponentes | 199 | 1 | 0 | 0 | Bloquea el acceso automatizado (403 / Cloudflare / captcha). Por acuerdo no se intenta rodear. | Informes del KAM o feed de afiliados (Awin). |
| MediaMarkt | 160 | 136 | 117 | 135 | Bloquea el acceso automatizado (403 / Cloudflare / captcha). Por acuerdo no se intenta rodear. | Informes del KAM o feed de afiliados (Tradedoubler). |
| Tienda Oficial Tapo | 114 | 111 | 111 | 111 | La URL no es una ficha de producto: /pages/ofertas |  |
| El Corte Inglés | 89 | 1 | 0 | 0 | No solicitado: El Corte Inglés rechazó las últimas 3 visitas |  |
| FNAC | 23 | 0 | 0 | 0 | No solicitado: FNAC rechazó las últimas 3 visitas |  |
| Leroy Merlin | 20 | 1 | 0 | 0 | No solicitado: Leroy Merlin rechazó las últimas 3 visitas |  |
| Alcampo | 9 | 4 | 4 | 4 | La tienda respondió con un bloqueo o reto anti-bot (HTTP 202); no se rodea |  |
| Carrefour | 3 | 0 | 0 | 0 | La tienda respondió con un bloqueo o reto anti-bot (HTTP 403); no se rodea |  |
| **Total** | **1002** | **594** | **232** | **250** | | |

Detalle por ficha: `scorecard_data_gaps.csv`.
