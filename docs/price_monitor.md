# Monitor de precios, stock y promociones 

Módulo `tri/modules/price_monitor/`. Dos partes que escriben en la misma tabla `price_observations`:

| Parte | Tiendas | Dónde corre | Comando |
|---|---|---|---|
| Nube | Tienda Oficial Tapo, Amazon.es (API) | GitHub Actions, `.github/workflows/price-monitor.yml` (4 veces al día: 5:17, 11:17, 17:17 y 23:17 UTC) | `python -m tri.cli monitor-prices` |
| PC | Amazon.es, PcComponentes, El Corte Inglés, MediaMarkt, Leroy Merlin | Un PC con Windows en España, tarea programada «TRI Precios (PC)» cada hora | `python -m tri.cli monitor-prices-pc` |

## Qué tiendas y cómo

| Tienda | Fuente | Estado |
|---|---|---|
| Tienda Oficial Tapo (es.store.tapo.com) | Catálogo público de Shopify `/products.json` (permitido por robots.txt). Una petición por hora cubre todos los productos. | ✅ en marcha |
| Amazon.es (API, nube) | API oficial de precios de Seller (`getItemOffersBatch`, 20 ASIN por petición; responde para cualquier ASIN, no solo los que vende la cuenta Seller). Precio de la Buy Box, quién la tiene (Amazon, TP-Link Seller o tercero), nº de ofertas nuevas y la más barata. También escribe `listing_observations` (método `spapi_pricing`) para la tabla «Por tienda». Secrets `LWA_CLIENT_ID_SC`, `LWA_CLIENT_SECRET_SC`, `SC_REFRESH_TOKEN` (o `SELLER_*`). | ✅ cada hora |
| Amazon.es (PC) | Ficha pública `/dp/<ASIN>` en el navegador del PC (los ASIN de los enlaces oficiales). Precio de la oferta destacada, precio anterior o recomendado, disponibilidad, vendedor de la Buy Box, cupón y badge de oferta. | ✅ desde el PC |
| PcComponentes | Ficha pública en el navegador del PC: JSON-LD de la página (precio, disponibilidad, vendedor) y precio tachado del bloque de precio. | ✅ desde el PC |
| El Corte Inglés | Igual. El precio tachado de ECI es el PVPR (la página lo rotula «PVPR»): se guarda como `recommended_price`, no como precio anterior. | ✅ desde el PC |
| MediaMarkt | Igual. Distingue vendedor marketplace («Vendido y enviado por …») y el precio tachado. En la misma visita guarda título, nº de imágenes, longitud de la descripción, especificaciones y valoración en `listing_observations` (una fila cuando algo cambia o una vez al día). | ✅ desde el PC |
| Leroy Merlin | Igual (JSON-LD de la ficha). También es marketplace: se guarda el vendedor para no confundir una oferta de terceros con el precio de Leroy Merlin. Añadida el 2026-12-15; sus enlaces vienen de búsqueda web (la web oficial no enlaza a Leroy Merlin). | ✅ desde el PC (pendiente de la primera ejecución) |

Desde la nube esas cuatro tiendas bloquean (403, Cloudflare o captcha), así que `monitor-prices` no las solicita y
lo indica en su resultado. robots.txt revisado el 2026-12-14: las cuatro permiten las fichas de producto. Leroy Merlin
(2026-12-15): su robots.txt no se ha podido revisar desde la nube; el PC lo consulta en cada ejecución y no lee
ninguna ficha que no permita.

## Parte PC: cómo lee

- Un navegador (Microsoft Edge) con perfil propio (`data/price_browser_profile/`, fuera del repositorio), una
  pestaña, solo fichas públicas: sin iniciar sesión, sin cesta, sin formularios. Cookies no esenciales: «Rechazar»
  cuando el banner lo ofrece; nunca «Aceptar».
- Por turnos entre tiendas, con una pausa aleatoria de 8-20 s entre fichas: cada tienda ve una ficha cada
  1-1,5 minutos. Un pequeño desplazamiento por la página, como una persona.
- Captcha, reto anti-bot o 403: esa tienda se deja en paz el resto de la ejecución (código de salida 3). Nunca se
  resuelve ni se rodea. La siguiente ejecución lo vuelve a intentar una vez.
- Solo cuenta el bloque de precio del producto principal: los carruseles de otros productos y los banners de
  campaña de la tienda no se leen como promoción.
- Cada ejecución dura 45 minutos (ajustable) y sigue donde lo dejó la anterior: primero lo nunca leído, luego lo
  leído hace más tiempo.
- Los datos van solo a Supabase (`TRI_DATABASE_URL` en `.env`); se niega a escribir en `data/tri.db`.

**Cobertura real**: ~125 fichas por hora en total (unas 30 por tienda). Con 383 ASIN, 198 fichas de PcComponentes,
135 de MediaMarkt y 88 de El Corte Inglés, cada producto se relee cada ~3 h (ECI), ~4-5 h (MediaMarkt), ~6-7 h
(PcComponentes) y ~12 h (Amazon). Leer todo cada hora exigiría un ritmo de robot que estas tiendas bloquearían.
Si hace falta un grupo de productos prioritarios cada hora, se puede añadir una lista de prioridad.

### Instalación en Windows (una vez por ordenador, repetible en otro PC)

1. Instalar Python 3.11+ (marcar «Add python.exe to PATH») y Git.
2. `git clone https://github.com/JaviGN13/tri.git` y entrar en la carpeta `tri`.
3. `powershell -ExecutionPolicy Bypass -File tools\price_monitor_windows.ps1`
   - crea `.venv`, instala dependencias (Playwright) y usa Edge;
   - pide la cadena de Supabase (Session pooler) si no está en `.env`;
   - lee 4 fichas de prueba con la ventana visible;
   - programa tres tareas, cada día desde las 9:00 y cada hora durante 12 h, sin ventana y solo con la sesión iniciada:
     «TRI Precios (PC)» (45 min de lectura, `data\price_monitor_pc.log`), «TRI Amazon.es» (35 fichas de ASIN enlazados al
     Product Master, `data\amazon_pages.log`) y «TRI Avisos» (avisos de la plataforma, sin emails,
     `data\notifications_pc.log`).

Con Smart App Control de Windows activo, las DLL sin firma de psycopg y SQLAlchemy se bloquean. El instalador usa
SQLAlchemy en Python puro y pg8000, con el certificado del servidor verificado (`TRI_PG_DRIVER`, `TRI_PG_CA_FILE`). Con
`TRI_SKIP_SCHEMA_SETUP=1` el PC solo añade datos: no toca tablas, vistas ni permisos.

Cada hora tiene su propio horario en la tarea: si el PC dormía a las 9:00, la lectura arranca al despertarlo y sigue
cada hora. Enchufado, Windows lo despierta para leer (`WakeToRun`) y no se duerme por inactividad mientras lee; no se
cambia ningún ajuste de energía. Si se corta la red, el lector espera hasta 4 minutos y sigue. Con el PC apagado o
hibernado no hay lecturas.

Para moverlo a otro PC: repetir los 3 pasos allí y quitar la tarea del anterior
(`Unregister-ScheduledTask -TaskName "TRI Precios (PC)" -Confirm:$false`). La tarea solo corre con el PC encendido y
la sesión iniciada; las horas sin lectura quedan como hueco (no como «sin stock»).

Manual: `python -m tri.cli monitor-prices-pc --minutes 10 --channel msedge --headed [--retailer MediaMarkt]`.

## Datos: tabla `price_observations`

Una fila por **intervalo sin cambios** de cada oferta: precio, precio anterior tachado (`regular_price`), PVPR
(`recommended_price`), vendedor de la oferta destacada (`seller`), `on_promo`, `discount_pct`, etiquetas de
promoción de la propia tienda (`promo_labels`, p. ej. `oferta`, cupón, badge de Amazon), `availability`
(`in_stock`, `out_of_stock`, `limited`, `preorder`, `not_listed`), `source` (`tapo_store_products_json` o
`pc_browser`) y `evidence` (textos leídos, para auditar).

- Si nada cambia, la fila más reciente solo avanza `last_seen_at` y `checks`. Si cambia algo, se abre una fila nueva.
  Así se conserva todo el histórico sin una fila por hora.
- `first_seen_at` → `last_seen_at` es lo realmente observado. Un hueco entre filas significa que no hubo lectura,
  no un valor.
- `offer_key` = handle de Shopify (y `?variant=<id>` si el producto tiene varias variantes). `listing_id` enlaza
  con el enlace de *Dónde comprar* cuando el handle coincide exactamente con el del enlace oficial; los productos de
  la tienda que la web oficial no enlaza se guardan con `listing_id` vacío (no se adivina el emparejamiento).
- `not_listed`: el producto desapareció del catálogo completo de la tienda. Si la lectura falla a medias, no se
  marca nada como desaparecido (un fallo de extracción no prueba que el producto ya no exista).
- `on_promo` = precio anterior tachado mayor que el precio, o etiqueta de oferta de la tienda. Vender por debajo del
  PVPR no cuenta por sí solo como promoción.
- Un cambio de vendedor (p. ej. MediaMarkt → vendedor marketplace) también abre una fila nueva.

## Primera ejecución real (2026-12-14)

170 ofertas leídas en 1 petición; 108 enlazadas a los 114 enlaces oficiales de la tienda (los 6 restantes apuntan a
productos que la tienda ya no publica con ese handle o a la página de ofertas); 93 en promoción, 24 sin stock.
Segunda ejecución: 170 sin cambios, 0 filas nuevas.

## Requisitos y límites

- Condiciones de uso: Amazon prohíbe herramientas automáticas de extracción y MediaMarkt la reutilización comercial
  sin autorización. Se leen solo páginas públicas permitidas por robots.txt, a ritmo de persona y sin rodear ninguna
  protección, pero sigue siendo una lectura automatizada (decisión de J, 2026-12-14).
- Los selectores cambian: si un dato deja de aparecer queda NULL (nunca se inventa). Revisar
  `tri/modules/price_monitor/extract_offer.js` y `tri/modules/amazon_pages/extract.js`.

- Los datos se guardan solo si el secreto `TRI_DATABASE_URL` (Supabase) existe; si no, el workflow avisa y los descarta.
  No se hace commit cada hora.
- GitHub ejecuta los workflows programados solo desde la rama por defecto, a veces con unos minutos de retraso, y los
  pausa tras 60 días sin commits en un repositorio público.
- La tienda Tapo no publica el PVPR en `/products.json` (sí en la ficha, que sigue leyendo `observe-pages`).
