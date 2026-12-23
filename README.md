# TRI · TP-Link Retail Intelligence

Plataforma interna de inteligencia retail para TP-Link, Tapo y Mercusys en España. Ver `CLAUDE.md` para
los principios del proyecto.

## Módulos

| Módulo | Estado | Código |
|---|---|---|
| Product Master (base de datos) | ✅ | `tri/db/` · [esquema](docs/schema.md) |
| Catálogo oficial TP-Link ES + Dónde comprar | ✅ | `tri/modules/catalogue_tplink_es/` |
| Catálogo oficial Mercusys ES + Dónde comprar | ✅ | `tri/modules/catalogue_mercusys_es/` |
| Verificación de enlaces de tiendas | ✅ | `tri/modules/catalogue_tplink_es/verify.py` |
| Exportaciones Excel / JSON / CSV e informes | ✅ | `tri/exports/` |
| Plataforma web (Product Master, Dónde comprar; login con Supabase) | ✅ | `web/` · [guía](web/README.md) |
| Fichas de tienda: precio, stock, opiniones y contenido (pilares Price, Trust y Content del scorecard) | ✅ parcial: solo tiendas que permiten la lectura | `tri/modules/retail_pages/` |
| Cobertura de datos del scorecard (qué falta por tienda y pilar, y por qué) | ✅ | `tri/modules/retail_pages/coverage.py` · web: *Cobertura de datos* |
| Amazon Vendor (SP-API): ventas, tráfico, inventario, Net PPM, previsión y catálogo por ASIN, mapeado al Product Master | ✅ (requiere Supabase para guardar datos) | `tri/modules/amazon_vendor/` · [guía](docs/amazon_vendor.md) · web: *Amazon Vendor* |
| Amazon.es fichas: precio, Buy Box, vendedores, stock, contenido, valoraciones y opiniones por ASIN | ✅ se ejecuta en un ordenador en España (Supabase) | `tri/modules/amazon_pages/` · [guía](docs/amazon_pages.md) · web: *Amazon.es: fichas* |
| Precios, stock y promociones cada hora: Tienda Oficial Tapo (nube) y Amazon, PcComponentes, El Corte Inglés y MediaMarkt (navegador en un PC en España) | ✅ | `tri/modules/price_monitor/` · [guía](docs/price_monitor.md) |
| Avisos por usuario: temas, cuándo (al momento / resumen diario / semanal) y dónde (plataforma / email) | ✅ (email pendiente de cuenta SMTP) | `tri/modules/notifications/` · [guía](docs/notifications.md) |
| Opportunity Radar v1: riesgos, oportunidades e insights por reglas configurables, con evidencia, fuente y fecha | ✅ (calculado en la web con los datos ya cargados) | `web/js/data/radar.js` · web: *Radar* |
| Salud de las fuentes: último dato de cada fuente, aviso cuando una se para y etiqueta «No monitorizable» en las tiendas que no se pueden leer | ✅ | `tri/core/source_health.py`, `web/js/data/sourceHealth.js` |
| Revisión semanal en el Radar: cambios netos de 7 días por oferta, fichas que corregir y Excel | ✅ (a partir de los eventos de Alertas) | `web/js/data/weekly.js`, `web/js/core/xlsx.js` |
| Histórico de precio por producto y tienda, con huecos donde no hubo lecturas y mínimo de 30 días solo si está completo | ✅ (datos desde 2026-12-15) | vista `web_price_history`, `web/js/data/priceHistory.js` |
| Surtido objetivo por tienda: borrador de TRI, lista compartida editable en la web, Excel y aviso en el Radar | ✅ (tabla `target_assortment`) | `web/js/data/assortment.js` · web: *Surtido objetivo* |
| Salud de keywords: % de títulos de nuestras fichas que llevan cada keyword del repositorio (Excel), por tienda, ponderado por demanda y con las de marca aparte; regla del Radar para keywords A ausentes | ✅ (keywords solo en Supabase: `import-keywords`) | `tri/imports/keywords.py` · `web/js/data/keywords.js` · web: *Salud de keywords* |
| Buscador de Amazon: keywords en las que tenemos un producto entre los 3 con más clics (Brand Analytics, informe semanal dentro de `amazon-sync`) | pendiente de confirmar que Amazon da datos de España | `tri/modules/amazon_vendor/search_terms.py` · `web/js/data/searchTerms.js` · web: *Salud de keywords* |
| ASIN sin producto: lista por ventas con sugerencias que se confirman en la web | ✅ (tabla `amazon_asin_links`) | `web/js/data/asinLinks.js` · web: *Amazon Vendor* |
| Menú principal por secciones y accesos por usuario (consulta o edición), aplicados en la base de datos | ✅ | `supabase/web_access.sql` · [guía](web/README.md#secciones-y-accesos) |
| Retail Marketing: acciones con calendario, implantación de displays, dummies con inventario por tienda y tiendas físicas; importación desde Excel y copia de los datos | ✅ (tablas `marketing_*`, solo en Supabase) | `web/js/modules/marketing.js`, `web/js/data/marketing.js` · web: *Retail Marketing* |
| Analytics | pendiente (huecos en la web) | — |

Componentes reutilizables para los siguientes módulos: `tri/core/http.py` (cliente HTTP con ritmo humano,
robots.txt, reintentos y caché) y `tri/core/retailers.py` (identificación de tiendas, ASIN, IDs y tipo de enlace).

## Instalación

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # opcional: base de datos y ritmo de peticiones
```

## Ejecución

```bash
python -m tri.cli init-db
# Validación con productos de prueba
python -m tri.cli scrape-catalogue --only "Tapo C200,Tapo C260,Deco BE65"
# Catálogo completo (unos 20-25 min a 1 petición cada 2-3 s)
python -m tri.cli scrape-catalogue            # --resume para continuar una ejecución interrumpida
python -m tri.cli scrape-mercusys             # catálogo de mercusys.com/es (unos 3 min)
# Comprobar a dónde lleva cada enlace de tienda
python -m tri.cli verify-links                # --retailer Amazon, --limit 50, --recheck
# Enlaces que faltan: plantilla Excel para rellenar a mano e importación (fuente "manual")
python -m tri.cli links-template && python -m tri.cli import-links fichero.xlsx
# Enlaces encontrados por búsqueda web (config/search_found_links.csv, fuente "search", no oficiales)
python -m tri.cli import-search-links
# Repositorio de keywords (Excel, hoja Repositorio) a la base de datos; solo con TRI_DATABASE_URL (Supabase)
python -m tri.cli import-keywords Repositorio_Keywords.xlsx
# Fichas de tienda: precio, stock, opiniones y contenido de cada enlace (Tienda Tapo y Alcampo hoy)
python -m tri.cli observe-pages               # --retailer Alcampo, --limit 20, --only "Tapo C230"
# Precio, stock y promociones de las tiendas monitorizadas (lo que corre cada hora)
python -m tri.cli monitor-prices            # Tienda Oficial Tapo (nube, cada hora)
python -m tri.cli notify                    # avisos: detectar cambios, bandeja de cada usuario, emails (cada hora)
python -m tri.cli monitor-prices-pc         # Amazon, PcComponentes, El Corte Inglés, MediaMarkt (PC en España)
# Qué datos faltan para el scorecard, por tienda y pilar (CSV + Markdown en exports/)
python -m tri.cli data-gaps
# Generar Excel, JSON, CSV e informes en exports/
python -m tri.cli export
# Todo seguido (lo que usa la tarea programada)
python -m tri.cli run-all
```

Comprobación visual opcional del popup *Dónde Comprar* en un navegador real (Node + Playwright):

```bash
node tools/ui_popup_check.js data/ui_check.json "https://www.tp-link.com/es/home-networking/cloud-camera/tapo-c260/"
```

Tests: `python -m pytest -q` y `node --test web/tests/*.test.mjs`

## Plataforma web

```bash
python -m tri.cli export-web && python -m tri.cli export-images && cd web && python -m http.server 8000   # http://localhost:8000
```

Sin configuración funciona con la copia local de datos y sin login. Con Supabase, login por email y contraseña
y datos en vivo: ver [web/README.md](web/README.md).

## Salidas (`exports/`)

- `TP-Link_ES_Product_Catalogue_WTB.xlsx`: Summary, Redes, Smart Home, Product Master, Retailers, Errors & Missing Data.
- `tplink_es_catalogue_wtb.json`: catálogo completo anidado (producto → variante → enlaces).
- `tplink_es_products.csv`, `tplink_es_retailer_listings.csv`, `tplink_es_errors_missing_data.csv`.
- `extraction_validation_report.md`, `catalogue_coverage_report.md`, `unresolved_errors.md`.
- `scorecard_data_coverage.md` y `scorecard_data_gaps.csv`: fichas de tienda con datos de Price, Trust y Content
  por tienda, y motivo de cada hueco (bloqueo, robots.txt, sin fuente permitida, no visitada).

## Ejecución programada

`.github/workflows/catalogue-weekly.yml` ejecuta `run-all` cada lunes y guarda las exportaciones en el
repositorio. Si se define el secreto `TRI_DATABASE_URL` (p. ej. Supabase), escribe directamente en esa base de datos.

`.github/workflows/amazon-vendor.yml` sincroniza Amazon Vendor cada día (ver [docs/amazon_vendor.md](docs/amazon_vendor.md)).

## Reglas de datos

No se inventan productos, URLs ni identificadores. Las URLs originales se guardan con sus parámetros de
seguimiento. Los bloqueos y CAPTCHAs de las tiendas no se esquivan: el enlace queda como *no verificable*.
