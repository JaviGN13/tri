# Avisos (notificaciones)

Cada usuario de la plataforma elige **de qué temas** quiere avisos, **cuándo** (al momento, resumen diario o
semanal) y **dónde** (bandeja de la plataforma, email o ambos). Sección web: **Alertas** (`#/alerts`), con las
pestañas *Avisos* (bandeja) y *Preferencias*.

## Temas

| Tema | Se detecta en | Cuándo salta |
|---|---|---|
| Bajadas / subidas de precio | `price_observations` | El precio de una oferta cambia respecto a la lectura anterior de la misma oferta. Filtro opcional de cambio mínimo (%). |
| Sin stock / vuelve a haber stock | `price_observations` | Disponible (en stock, reserva) ⇄ agotado o deja de listarse (`not_listed`). |
| Promoción nueva / fin de promoción | `price_observations` | `on_promo` pasa de falso a verdadero o al revés. Un valor desconocido (NULL) no cuenta como cambio. |
| Enlace de compra nuevo / retirado | `url_history` | La web oficial publica (o vuelve a publicar) / deja de publicar un enlace de Dónde comprar. |
| Enlace roto | `url_history` | La verificación pasa a `broken` (404). Un bloqueo de la tienda no es un enlace roto. |
| Cambio de Buy Box en Amazon | `amazon_page_observations` | Cambia el vendedor de la oferta destacada entre dos lecturas correctas (las de captcha no cuentan). «Atención» si Amazon la pierde. |
| Fuente de datos parada | `web_source_health` | La última lectura con datos de una fuente supera su límite (`tri/core/source_health.py`): 24 h, 72 h en Amazon Vendor y 9 días en el catálogo. En las fuentes del PC no cuentan sábado ni domingo. Un aviso por parada. |
| Fallo de una extracción | `scraping_runs` | Una ejecución termina en `failed` (últimos 7 días). |

Filtros por tema: marcas, tiendas y (en precio) cambio mínimo. Vacío = todo. Un aviso de una oferta que no está
enlazada a un producto del catálogo no tiene marca: solo llega si no filtras por marca (no se adivina).

## Cómo funciona

`python -m tri.cli notify` (en la nube 4 veces al día, y cada hora desde el PC entre las 9:00 y las 21:00; workflow `notifications.yml`, después del monitor de precios):

1. **Detectar**: cada detector lee solo las filas nuevas desde su cursor (`notification_cursors`) y las compara con la
   lectura anterior. La primera vez los cursores empiezan al final de cada tabla (no se avisa de todo el histórico);
   `--backfill-hours N` mira N horas atrás. Cada evento (`notification_events`) lleva una clave única por fila de
   origen, así que repetir una ejecución nunca duplica avisos.
2. **Repartir**: cada evento nuevo × cada suscripción activa a su tema cuyos filtros encajan → una fila en
   `notification_deliveries` por canal (`app`, `email`) con su `due_at`: ahora (al momento) o la próxima hora de
   resumen del usuario (diario / semanal, hora de Madrid).
3. **Enviar email**: las entregas de email vencidas se agrupan en **un solo email por usuario y ejecución**. Se envía
   siempre al email con el que el usuario entra en TRI (`auth.users`), no a una dirección escrita en otra tabla.
   Fallo SMTP: se reintenta en las siguientes ejecuciones (3 intentos). Sin SMTP configurado, los emails esperan y
   caducan a los 3 días, para no enviar avisos viejos cuando se configure.

La bandeja de la plataforma muestra las entregas `app` cuyo `due_at` ya pasó; los resúmenes aparecen a su hora.

## Acceso (Supabase)

`supabase/web_access.sql`: `notification_settings` y `notification_subscriptions` las lee y escribe **solo su
dueño** (`user_id = auth.uid()`); de `notification_deliveries` el usuario solo ve las suyas y solo puede cambiar
`read_at` (marcar como leído). `notification_events` lo leen los usuarios con acceso a Retail Intelligence, y solo a ellos se les reparten
avisos y emails. Probado en PostgreSQL 16 con roles y `auth.uid()` como en Supabase: un usuario no ve ni puede escribir las
preferencias de otro, ni borrar o cambiar el estado de sus entregas.

## Email (pendiente de elegir cuenta)

SMTP estándar (biblioteca estándar de Python, sin dependencias ni servicios nuevos). Secretos del repositorio:

| Secreto | Ejemplo |
|---|---|
| `TRI_SMTP_HOST` | `smtp.office365.com`, `smtp.gmail.com`… |
| `TRI_SMTP_PORT` | `587` (STARTTLS) o `465` (SSL) |
| `TRI_SMTP_USER` / `TRI_SMTP_PASSWORD` | cuenta que envía (con Gmail/Outlook personal: contraseña de aplicación) |
| `TRI_MAIL_FROM` | dirección remitente (por defecto, el usuario SMTP) |

Opcional: variable `TRI_WEB_URL` (por defecto `https://javign13.github.io/tri/`) para los enlaces del email.

## Límites

- «Al momento» = en la siguiente ejecución horaria (GitHub puede retrasar los cron unos minutos).
- Solo hay avisos de lo que TRI ya mide: hoy precios/stock/promos de la Tienda Oficial Tapo en la nube, y de
  Amazon/PcComponentes/El Corte Inglés/MediaMarkt cuando corra el monitor del PC.
- Avisos de puntuación del scorecard, precios por debajo del PVPR o diferencias entre tiendas no están incluidos todavía.
