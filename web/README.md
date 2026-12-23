# TRI · Plataforma web

Interfaz web de TRI: HTML + CSS + JavaScript (módulos ES) sin paso de compilación ni dependencias de npm.
La única librería externa es `@supabase/supabase-js` (versión fija, cargada desde jsDelivr) y solo en modo Supabase.

## Modos de datos

| Modo | Cuándo | Login | Datos |
|---|---|---|---|
| **Copia local** | `config.js` sin valores (por defecto) | No | `web/data/catalogue.json`, generado con `python -m tri.cli export-web` (también lo genera `export` y la tarea semanal) |
| **Supabase** | `config.js` con URL y clave *anon* | Email + contraseña | Vistas `web_variants`, `web_listings`, `web_runs` en Supabase, en vivo |

Las dos fuentes devuelven exactamente las mismas filas: las vistas se definen una sola vez en
`tri/db/views.py` y se crean en SQLite y en PostgreSQL con `init-db`. La app no sabe de dónde vienen los datos
(`js/data/source.js`).

## Probar en local

```bash
python -m tri.cli export-web
cd web && python -m http.server 8000
# abrir http://localhost:8000
```

Tests de la capa de datos: `node --test web/tests/*.test.mjs`

## Fotos de producto

`python -m tri.cli export-images` descarga las imágenes de las fichas oficiales (static.tp-link.com y
static.mercusys.com), con pausas entre peticiones, y guarda miniaturas WebP de 320 px en `web/img/products/`
con un índice `index.json` (URL original → fichero). Solo descarga las nuevas; `run-all` lo ejecuta cada semana.
La web usa la miniatura cuando existe y, si no, la URL oficial. La URL original sigue guardada en la base de datos.

## Estructura

```
web/
  index.html, config.js, css/app.css
  js/app.js                 arranque: login → datos → navegación
  js/auth.js                login, invitación y recuperación de contraseña (Supabase Auth)
  js/data/model.js          construye el catálogo: fusiona modelos TC con su Tapo, separa enlaces oficiales y no oficiales
  js/data/{local,supabase,source}.js
  js/core/                  DOM seguro (sin innerHTML; `keepFocus` conserva foco y cursor al repintar), router por hash, formato es-ES, CSV
  js/data/scoring.js        puntuaciones de los bloques Presencia, Precio, Reputación, Ficha y conversión, el
                            Índice TRI y los indicadores de cada bloque (pesos y reglas en un solo sitio)
  js/modules/radar.js       Radar: una tarjeta por señal con su recuento; `?rule=` abre la lista de esa señal
  js/core/scorecard.js      tablas con cabecera agrupada por bloque y mapa de calor, marcador, barra del Índice TRI
  js/core/i18n.js           idioma de la interfaz (ES / EN / 中文); el chino en i18n-zh.js
  js/core/i18n-more.js      más textos y patrones, una fila por frase con sus dos traducciones: añadir aquí los nuevos
  js/core/motion.js         animaciones: entrada de cada página, números que cuentan, donut que se dibuja (CSS «Motion»);
                            cifras y barras que se mueven al filtrar, menú con pastilla que se desliza, foco bajo el ratón;
                            nada se mueve si el sistema pide movimiento reducido
  js/core/network.js        gráfico animado de red (cabecera de las vistas y fondo del login)
  js/theme-boot.js          aplica el modo claro / oscuro guardado antes de pintar
  js/modules/registry.js    pestañas del scorecard y barra de iconos (RAIL)
  js/core/icons.js          iconos de la barra (SVG propios)
  js/modules/planned.js     Stock, Promociones, Analytics (pendientes)
  js/modules/alerts.js      Alertas: bandeja de avisos y preferencias de cada usuario (docs/notifications.md)
  js/data/notifications.js  temas de aviso, preferencias y bandeja (tablas de Supabase, cada usuario solo las suyas)
  js/modules/retailers.js   puntuación por tienda
  js/modules/products.js    puntuación por producto (con filtro de tienda, puntúa solo en esa tienda)
  js/modules/categories.js  puntuación por categoría
  js/modules/product.js     página propia de cada producto (#/product?id=…)
  js/modules/home.js        menú principal: un botón por sección (registry.js › SECTIONS)
  js/modules/access.js      Accesos: qué sección abre cada cuenta (solo administradores); js/data/access.js
  js/modules/marketing.js   Retail Marketing: Resumen, Acciones, Displays, Dummies y Tiendas físicas (solo con Supabase)
  js/modules/marketingForms.js  sus diálogos: cada cambio relee los datos, planifica, guarda y repinta
  js/data/marketing.js      reglas, filtros y cambios planificados; marketingImport.js lee las filas pegadas de Excel
  js/core/i18n-marketing.js sus textos en inglés y chino
  js/modules/wtb.js         enlaces de compra (cobertura y lista)
  js/data/coverage.js       qué fichas de tienda tienen datos por pilar y por qué faltan
  js/modules/coverage.js    Cobertura de datos: tracking de lo que falta para el scorecard
```

Añadir un módulo: crear `js/modules/<id>.js` que exporte `{ id, title, icon, status, description, render(ctx) }`
y añadirlo en `registry.js`. `ctx` trae el catálogo (`cat`), los filtros de la URL (`params`) y `set()` para cambiarlos.

## Puntuaciones

El scorecard se organiza en cuatro **bloques** con color propio y el **Índice TRI**:

| Bloque | Color | Nota (0-100) | Indicadores |
|---|---|---|---|
| Presencia | teal | enlaces de compra | Surtido, Buscador (pendiente) |
| Precio | azul | precio vs referencia | Índice precio, Buy Box |
| Reputación | ámbar | valoración + nº opiniones | Valoración (★), Opiniones |
| Ficha y conversión | violeta | contenido + stock | Imágenes, Vídeo, Ficha completa, En stock |
| Índice TRI | verde | media de los bloques con datos | — |

A la izquierda, un menú con nombres en tres grupos: *Scorecard* (Tiendas, Productos, Categorías, que
conservan los filtros al pasar de una a otra), *Datos* (Enlaces de compra, Cobertura de datos, Amazon) y
*Próximamente*. Arriba a la derecha, el idioma (ES / EN) y el modo claro / oscuro; las dos opciones se guardan
en el navegador.

Cada vista del scorecard empieza con un marcador que sigue los filtros. Arriba, cuatro tarjetas de datos (productos, tiendas, enlaces de compra, variantes sin enlaces), cada una en un color de la paleta. Después, el Índice TRI como donut (cada
arco es lo que aporta un bloque, en su color) con datos rápidos, y un gráfico de barras apiladas con el Índice TRI
por tienda (cada segmento es lo que aporta un bloque). Debajo, una tarjeta por bloque con su nota, la distancia a 70
(▲ verde por encima, ▼ en color de estado por debajo), una barra en el color del bloque e indicadores. Las tablas
tienen una cabecera agrupada por bloque y las notas son pastillas con tres colores de estado (paleta de J): verde
#72E06A bien (70+), naranja #F68511 mejorable (40-69) y rosa #DE3D82 crítico (menos de 40). Colores de bloque:
Presencia índigo #4046CA, Precio naranja #F68511, Reputación rosa #DE3D82, Ficha lavanda #7E84FA e Índice TRI verde
#72E06A. El teal de TP-Link solo para detalles de marca. Estilo (2026-12-15): bloques elevados claramente separados
del fondo, cada bloque con un fondo suave de su color e icono en círculo, cabeceras de tabla teñidas, filtros y leyenda en su propio bloque; la ficha de producto en tres bloques (producto, Índice TRI, datos). Sin franjas de color, degradados ni brillos. Sin preferencia guardada, el tema sigue al del sistema. «Solo notas» (`?view=notas`) deja
solo las cinco notas. Al pulsar un producto se abre su propia página (`#/product?id=…`): a la izquierda la ficha
(imagen, Índice TRI y datos del producto, fija al bajar); a la derecha Resumen, Por tienda, Precio y stock, y
Enlaces de compra, con accesos rápidos arriba. «Volver a la lista» regresa a la lista y filtros de antes.

Los indicadores son hechos medidos (porcentajes, recuentos, un índice) y no cambian la nota de su bloque.

Idioma: la interfaz está escrita en español; en inglés `js/core/i18n.js` traduce los textos de la interfaz con un
diccionario (frases exactas y patrones con números). Los datos (nombres de producto, categorías, tiendas, motivos
que guardan los procesos) no se traducen. Una frase que falte en el diccionario se queda en español. Las
exportaciones CSV siguen en español.

- **Presencia** (con datos): por producto y tienda, ficha enlazada desde la web oficial = 100,
  ficha encontrada por búsqueda web o manual = 100 también, solo enlace genérico = 30, sin enlace = 0. La Tienda Oficial
  Tapo solo cuenta para productos Tapo. *Surtido* = parte de los pares producto × tienda con ficha de producto.
  *Buscador* (posición en el buscador de cada tienda) aún no se mide: se muestra «pendiente».
- **Precio**, **Reputación** y **Ficha y conversión** (datos parciales, reglas provisionales en
  `scoring.js`): se calculan con la última lectura de cada ficha de tienda (`web_observations`). Solo hay datos
  donde la tienda permite leer la ficha (hoy Tienda Oficial Tapo y Alcampo) y, para Amazon, donde el lector de
  fichas de Amazon.es (PC en España) ya ha leído el ASIN. Donde no, la celda queda «—» y el
  tooltip dice por qué; la sección *Cobertura de datos* resume por tienda cuántas fichas tienen dato y el motivo
  de cada hueco, con CSV de todas las fichas.
  - Precio (v1.3): precio frente al PVPR (o, si nadie lo muestra, precio de la tienda oficial). No cuentan vendedores
    externos, fichas agotadas ni lecturas de más de 7 días. *Erosión* = fichas más de un 15 % bajo el PVPR. ≤ referencia = 100;
    −4 puntos por cada 1 % por encima. *Índice precio* = precio / referencia × 100 (100 = en referencia).
    *Buy Box* = fichas de Amazon.es en las que la oferta destacada la tiene Amazon o la tienda oficial de la marca.
  - Reputación: 60 % valoración (3★ = 0, 5★ = 100) + 40 % nº de opiniones (log, 100+ = 100). Sin opiniones = 0.
  - Ficha: título con el modelo 15, imágenes 25, descripción 20, especificaciones 15, vídeo 10, en stock 15.
    *Ficha completa* = modelo en el título, 6+ imágenes, 500+ caracteres de descripción y especificaciones
    (o 5+ viñetas en Amazon).
- **Índice TRI**: media ponderada (25 % cada bloque) de los bloques con datos; indica en cuántos se basa.
  Un bloque puntúa en una tienda solo con 10+ fichas con nota y el 30 % de sus fichas leídas (sobre todo el catálogo), y
  el índice de una tienda necesita 3+ bloques.
- Amazon: la lectura de la ficha de Amazon.es (módulo `amazon_pages`) se une al enlace de Amazon del mismo ASIN.
  Si el lector genérico no tiene datos de esa ficha, se usan los del lector de Amazon (se indica en la ficha).

## Reglas de datos en la interfaz

- Los modelos retail TC (p. ej. TC70) se muestran dentro de su producto Tapo equivalente (Tapo C200), como
  variante con su propia ficha y enlaces. Los TC sin equivalencia confirmada siguen como producto propio.
- Los enlaces de la web oficial y los no oficiales (búsqueda web, manual) se muestran siempre por separado.
- Un producto sin enlaces sigue en el catálogo; si la extracción falló, se indica que no es prueba de ausencia.
- Todo texto se inserta como texto (nunca HTML) y solo se enlazan URLs `http(s)`.

## Puesta en marcha con Supabase (plan gratuito)

Todo se hace desde el navegador; no hace falta instalar nada.

1. **Supabase → Authentication → Sign In / Providers**: dejar **Email** activo y **desactivar "Allow new users
   to sign up"** (solo por invitación).
2. **Supabase → botón Connect → "Session pooler"**: copiar la cadena `postgresql://postgres.<ref>:[YOUR-PASSWORD]@…pooler.supabase.com:5432/postgres`
   y cambiar `[YOUR-PASSWORD]` por la contraseña de la base de datos. (La conexión "Direct" no sirve desde
   GitHub Actions porque solo usa IPv6.)
3. **GitHub → Settings → Secrets and variables → Actions**:
   - pestaña *Secrets*: `TRI_DATABASE_URL` = la cadena del paso 2;
   - pestaña *Variables*: `TRI_SUPABASE_URL` (Supabase → Project Settings → Data API → Project URL) y
     `TRI_SUPABASE_ANON_KEY` (Project Settings → API Keys → clave `anon` / *publishable*; es pública por diseño).
4. **GitHub → Actions → "Supabase: preparar base de datos y cargar datos" → Run workflow**. Crea las tablas y
   vistas, copia los datos actuales de `data/tri.db` (sin sobrescribir nada) y aplica las reglas de acceso.
   Se puede repetir sin riesgo. `init-db` vuelve a aplicar `supabase/web_access.sql` cada vez en Supabase, así
   que las tablas nuevas nunca quedan abiertas a la clave anónima.
5. **GitHub → Settings → Pages**: origen **GitHub Actions**. Luego *Actions → "Plataforma web TRI (publicar)" →
   Run workflow*. La web queda en `https://<usuario>.github.io/<repo>/`, **sin** la copia local de datos.
   Con el repositorio privado y el plan gratuito, GitHub Pages deja de servir la web y la publica Cloudflare:
   *Workers & Pages → Create → Import a repository*, Worker `tri`, build `bash tools/build_web.sh`, deploy
   `npx wrangler deploy`, rama de producción `main` y sin builds de otras ramas. La dirección nueva
   (`https://tri.<cuenta>.workers.dev`) se añade en Supabase → Authentication → URL Configuration.
6. **Supabase → Authentication → URL Configuration**: *Site URL* = esa dirección.
7. **Supabase → Authentication → Users → Invite user** para cada compañero: recibe un email, entra y crea su
   contraseña.

Desde ese momento las tareas programadas (catálogo semanal, Amazon) escriben en Supabase porque leen el mismo
secreto `TRI_DATABASE_URL`.

Nunca poner en `config.js` ni en el repositorio la clave `service_role` ni la contraseña de la base de datos.

## Secciones y accesos

El menú principal tiene un botón por sección (Retail Intelligence, Amazon, Retail Marketing) y cada una lleva su propio
menú lateral. Cada cuenta ve solo las secciones que un administrador le abre en **Accesos**, para consulta o para edición.
La base de datos aplica la misma regla (`supabase/web_access.sql`): sin acceso, no devuelve los datos.

- **Primera vez:** las cuentas que ya existen conservan todo lo que tenían. Si solo hay una, pasa a ser administradora. Si
  hay varias, el propietario nombra a la primera desde el SQL Editor de Supabase:
  `select public.tri_make_admin('email@de.la.cuenta');`
- **Cuentas nuevas:** se invitan desde Accesos (abajo) y no ven nada hasta que se les da acceso.
- **Compartido:** el catálogo (productos, fotos, categorías) lo leen todas las secciones. Las lecturas públicas de tiendas y
  de Amazon.es las comparten Retail Intelligence y Amazon. Ventas, tráfico, stock y margen Vendor son solo de Amazon.

### Invitar desde Accesos

La web no puede crear cuentas: hace falta la clave de servicio, que no debe salir de Supabase. Lo hace la función
`supabase/functions/invite/index.ts`, que comprueba antes que quien la llama es administrador. No envía correo: devuelve un
enlace de un solo uso que el administrador manda a la persona. El registro público sigue cerrado.

**Activarla (una vez):** Supabase → *Edge Functions* → *Deploy a new function* → *Via Editor*, nombre **`invite`**, pegar el
archivo y *Deploy function*. No hay que copiar ninguna clave ni cambiar *Verify JWT*. Si el archivo cambia, se vuelve a pegar.

El enlace dura lo que marque *Email OTP Expiration* en Supabase → Authentication → Email. Si caduca, *Nuevo enlace* en la
fila de esa cuenta crea otro.
