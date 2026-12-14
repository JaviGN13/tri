# Monitor de precios, stock y promociones (cada hora)

Módulo `tri/modules/price_monitor/` · comando `python -m tri.cli monitor-prices [--retailer "Tienda Oficial Tapo"]`
· workflow `.github/workflows/price-monitor.yml` (cada hora, minuto 17 UTC).

## Qué tiendas y cómo

| Tienda | Fuente | Estado |
|---|---|---|
| Tienda Oficial Tapo (es.store.tapo.com) | Catálogo público de Shopify `/products.json` (permitido por robots.txt). Una petición por hora cubre todos los productos. | ✅ en marcha |
| Amazon.es | Captcha desde la nube. Vía legítima pendiente: monitor de fichas en el PC de J o API de Amazon. | ⏸ sin fuente |
| PcComponentes | Cloudflare (403). Vía legítima pendiente: feed de afiliados (Awin) o informes del KAM. | ⏸ sin fuente |
| El Corte Inglés | 403 desde la nube. Vía legítima pendiente: feed de afiliados o informes del KAM. | ⏸ sin fuente |
| MediaMarkt | 403. Vía legítima pendiente: feed de afiliados (Tradedoubler) o informes del KAM. | ⏸ sin fuente |

Las tiendas sin fuente no se solicitan (no se rodean bloqueos ni captchas). Cada ejecución las lista con el motivo
y el siguiente paso, y la ejecución queda en `scraping_runs` (`module = price_monitor`).

## Datos: tabla `price_observations`

Una fila por **intervalo sin cambios** de cada oferta: precio, precio tachado (`regular_price`), `on_promo`,
`discount_pct`, etiquetas de promoción de la propia tienda (`promo_labels`, p. ej. `oferta`) y `availability`
(`in_stock`, `out_of_stock`, `preorder`, `not_listed`).

- Si nada cambia, la fila más reciente solo avanza `last_seen_at` y `checks`. Si cambia algo, se abre una fila nueva.
  Así se conserva todo el histórico sin una fila por hora.
- `first_seen_at` → `last_seen_at` es lo realmente observado. Un hueco entre filas significa que no hubo lectura,
  no un valor.
- `offer_key` = handle de Shopify (y `?variant=<id>` si el producto tiene varias variantes). `listing_id` enlaza
  con el enlace de *Dónde comprar* cuando el handle coincide exactamente con el del enlace oficial; los productos de
  la tienda que la web oficial no enlaza se guardan con `listing_id` vacío (no se adivina el emparejamiento).
- `not_listed`: el producto desapareció del catálogo completo de la tienda. Si la lectura falla a medias, no se
  marca nada como desaparecido (un fallo de extracción no prueba que el producto ya no exista).
- `on_promo` = precio tachado mayor que el precio, o etiqueta de oferta de la tienda.

## Primera ejecución real (2026-12-14)

170 ofertas leídas en 1 petición; 108 enlazadas a los 114 enlaces oficiales de la tienda (los 6 restantes apuntan a
productos que la tienda ya no publica con ese handle o a la página de ofertas); 93 en promoción, 24 sin stock.
Segunda ejecución: 170 sin cambios, 0 filas nuevas.

## Requisitos y límites

- Los datos se guardan solo si el secreto `TRI_DATABASE_URL` (Supabase) existe; si no, el workflow avisa y los descarta.
  No se hace commit cada hora.
- GitHub ejecuta los workflows programados solo desde la rama por defecto, a veces con unos minutos de retraso, y los
  pausa tras 60 días sin commits en un repositorio público.
- La tienda Tapo no publica el PVPR en `/products.json` (sí en la ficha, que sigue leyendo `observe-pages`).
