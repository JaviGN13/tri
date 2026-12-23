// Interface language (ES / EN / ZH). The UI is written in Spanish; in English or Chinese mode every text node and the
// title / placeholder / aria-label attributes rendered inside the app are translated from this dictionary
// (exact phrases first, then patterns for texts with numbers). Data (product names, categories, retailer
// names, reasons recorded by the pipelines) is never translated: only UI phrases listed here change.
// A phrase that is missing simply stays in Spanish.

import { PILLARS, INDICATORS } from "../data/scoring.js";
import { MORE, MORE_PATTERNS } from "./i18n-more.js";
import { MARKETING, MARKETING_PATTERNS } from "./i18n-marketing.js";
import { EXACT_ZH, PATTERNS_ZH, PILLAR_HOW_ZH, INDICATOR_ZH } from "./i18n-zh.js";

const KEY = "tri.lang";
export const LANGS = ["es", "en", "zh"];
/** Label on the language switch and value of <html lang> for each language. */
export const LANG_LABEL = { es: "ES", en: "EN", zh: "中文" };
const HTML_LANG = { es: "es", en: "en", zh: "zh-CN" };

export function getLang() {
  try { const l = localStorage.getItem(KEY); return LANGS.includes(l) ? l : "es"; } catch { return "es"; }
}

export function setLang(lang) {
  try { localStorage.setItem(KEY, lang); } catch { /* private mode: session only */ }
  document.documentElement.lang = HTML_LANG[lang] || "es";
}

const PILLAR_HOW_EN = {
  presence: "Commercial presence of each product at each retailer: product page = 100, whether it comes from the official " +
    "site, a web search or was added by hand; only a generic link (retailer search or category) = 30; no link = 0. " +
    "Position in each retailer's search is not measured yet.",
  price: "Provisional. Current price against the RRP of the same variant: the one shown by the Tapo Official Store or, if none, " +
    "the one retailers show; if nobody shows it, the official store's price. At or below = 100; each 1 % above takes 4 points off " +
    "(25 % or more = 0). Prices from third-party sellers (Buy Box held by a third party), out-of-stock pages and readings older than " +
    "7 days do not count. No RRP or official price: no data.",
  trust: "Provisional. 60 % average rating (3★ or less = 0, 5★ = 100) and 40 % number of reviews (log scale, 100 reviews " +
    "or more = 100). Page without reviews = 0. Retailer that shows no reviews: no data.",
  content: "Provisional. Title with the model 15; images 25 (6 or more = 25); description 20 (500+ characters = 20, " +
    "150+ = 10; on Amazon A+ counts as the description); specifications 15 (on Amazon, 5+ bullets); video 10. Brand content " +
    "only where the retailer shows it: A+ 15 (Amazon; in the Tapo Official Store, the Details tab with the official page) and " +
    "Brand Story 10 (Amazon). Out of 85 points (100 in the Tapo store, 110 on Amazon) scaled to 0-100: other retailers lose " +
    "nothing for not having them. Availability does not count here (see the In stock indicator).",
};

const INDICATOR_EN = {
  assortment: ["Assortment", "Share of product × retailer pairs that have a product page (not just a generic link)."],
  search: ["Search", "Amazon only: generic priority-A keywords where one of our products is among the 3 most clicked, with more weight for the most searched. Source: Brand Analytics, last week read. Not part of the score. Other retailers have no source. Detail in Keyword health."],
  wtb: ["Official WTB", "Purchase links of the official site (Where to Buy) that open the product page and not a search or category " +
    "of the retailer. It measures the quality of Where to Buy, not presence at the retailer."],
  keywords: ["Keywords", "Average share of the titles read that carry each generic priority A keyword of their category, with more weight for the most searched. " +
    "Brand keywords do not count. Not part of the score. Details in Keyword health."],
  priceIndex: ["Price index", "Current price / reference price × 100 (RRP or, if nobody shows it, the official store price). 100 = at " +
    "reference; below 100 = cheaper; above 100 = more expensive. Third-party sellers, out-of-stock pages and readings older than 7 days do not count."],
  erosion: ["Erosion", "Pages priced more than 15 % below the RRP, over those with an RRP to compare with. The higher it is, the more the " +
    "recommended price is being broken. It takes no points off: the price score only drops above the RRP."],
  buybox: ["Buy Box", "Amazon.es pages read where the featured offer (Buy Box) is held by Amazon or the brand's official " +
    "store, not a third party. Only Amazon shows a Buy Box."],
  rating: ["Rating", "Average stars of the pages, weighted by number of reviews."],
  reviews: ["Reviews", "Total reviews on the pages read (a page linked from several variants counts once)."],
  images: ["Images", "Average images per page. 6 or more is a full gallery."],
  video: ["Video", "Pages read that have a video."],
  aplus: ["A+", "Amazon.es pages read that have A+ content (brand modules below the description). Only Amazon shows it."],
  brandStory: ["Brand Story", "Amazon.es pages read that have a Brand Story (the “From the brand” carousel). Only Amazon shows it."],
  complete: ["Complete page", "Pages with all the basics: model in the title, 6+ images, 500+ character description and " +
    "specifications (or 5+ bullets on Amazon)."],
  stock: ["In stock", "Pages read that show the product available to buy."],
};

const EXACT = {
  "Ventas": "Sales",
  "ASIN sin producto": "ASINs without product",
  "Fuera de catálogo": "Not in catalogue",
  "ASIN de tus cuentas Vendor que TRI no ha podido unir a un producto. La sugerencia sale del modelo o del título de Amazon y solo se aplica si la confirmas.": "ASINs of your Vendor accounts that TRI could not link to a product. The suggestion comes from Amazon's model or title and only applies if you confirm it.",
  "guardado como fuera de catálogo.": "saved as not in the catalogue.",
  "Cambiar": "Change",
  "en las cuentas Vendor": "in the Vendor accounts",
  "Ventas sin producto": "Sales without product",
  "Con sugerencia": "With suggestion",
  "para confirmar": "to confirm",
  "Solo con sugerencia": "Only with suggestion",
  "En Amazon": "On Amazon",
  "Ventas 28 días": "Sales 28 days",
  "Sugerencia": "Suggestion",
  "Otro producto": "Another product",
  "por el modelo": "from the model",
  "por el título": "from the title",
  "Puede ser otra versión": "May be another version",
  "Confirmar": "Confirm",
  "Ningún modelo parecido": "No similar model",
  "Modelo…": "Model…",
  "Todos los ASIN tienen producto.": "Every ASIN has a product.",
  "sin fuente": "no source",
  "Buscador de Amazon": "Amazon search",
  "En qué búsquedas uno de nuestros productos está entre los 3 con más clics. Cuentan más las más buscadas; las keywords que Amazon no incluye en su informe no cuentan.": "Searches where one of our products is among the 3 most clicked. The most searched ones count more; keywords that Amazon leaves out of its report do not count.",
  "Semana": "Week",
  "Puesto por búsquedas": "Search rank",
  "Nuestro mejor producto": "Our best product",
  "Cuota de clics": "Click share",
  "Más clics": "Most clicked",
  "Fuera del top 3": "Outside the top 3",
  "Para cada keyword del repositorio: qué porcentaje de los títulos de nuestras fichas la lleva, por tienda, dentro de las categorías de producto que le corresponden. La cobertura da más peso a las más buscadas y separa las de marca. No hace falta llegar al 100 %: sirve para comparar tiendas y ver qué títulos cambiar. Solo se revisan títulos leídos (fichas de tienda, Amazon.es y catálogo de Amazon Vendor). Las keywords de competidores y de compatibilidad no se esperan en nuestros títulos y no se muestran.": "For each keyword in the repository: the share of our page titles that carry it, per retailer, within its product categories. Coverage gives more weight to the most searched ones and keeps brand keywords apart. There is no need to reach 100%: use it to compare retailers and see which titles to change. Only titles that were read are checked (retailer pages, Amazon.es and the Amazon Vendor catalogue). Competitor and compatibility keywords are not expected in our titles and are not shown.",
  "Porcentaje medio de títulos leídos que llevan cada keyword genérica de prioridad A de su categoría, con más peso para las más buscadas. Las de marca no cuentan. No entra en la nota. Detalle en Salud de keywords.": "Average share of titles read that carry each generic priority-A keyword of their category, with more weight for the most searched. Brand keywords do not count. Not part of the score. Detail in Keyword health.",
  "Cobertura genéricas": "Generic coverage",
  "Cobertura de marca": "Brand coverage",
  "títulos que las llevan, según demanda": "titles that carry them, by demand",
  "aparte, porque casi siempre están": "kept apart: they are nearly always there",
  "Genéricas": "Generic",
  "De marca": "Brand",
  "de marca": "brand",
  "Surtido objetivo": "Target assortment",
  "Qué productos clave debería tener cada tienda y cuáles faltan.": "Which key products each retailer should list and which are missing.",
  "Los productos clave que cada tienda debería tener y los que faltan. «Falta» quiere decir que TRI no conoce una ficha en esa tienda: puede que lo venda sin que tengamos el enlace.": "The key products each retailer should list and the missing ones. «Missing» means TRI knows no page at that retailer: it may sell it without us having the link.",
  "En venta": "On sale",
  "Falta": "Missing",
  "Solo hay un enlace genérico, sin ficha de producto": "Only a generic link, no product page",
  "TRI no conoce ninguna ficha en esta tienda": "TRI knows no page at this retailer",
  "No está en el objetivo de esta tienda": "Not in this retailer's target",
  "Borrador de TRI. ": "TRI draft. ",
  "Son los productos que más venden en Amazon y los que ya están en tres tiendas o más, en las tiendas que ya venden esa categoría. Quita, añade y guarda: desde entonces el Radar avisará de lo que falte.": "These are the best sellers on Amazon and the products already at three retailers or more, at the retailers that already sell that category. Remove, add and save: from then on the Radar will flag what is missing.",
  "Las ventas de Amazon aún se están cargando; el borrador puede cambiar.": "Amazon sales are still loading; the draft may change.",
  "Productos clave": "Key products",
  "en la lista": "in the list",
  "Surtido cubierto": "Assortment covered",
  "Altas que pedir": "Listings to request",
  "producto y tienda": "product and retailer",
  "Agotados": "Sold out",
  "del surtido objetivo": "of the target assortment",
  "Corregir y guardar": "Correct and save",
  "Editar": "Edit",
  "Cancelar": "Cancel",
  "Guardar": "Save",
  "Guardando…": "Saving…",
  "Quitar": "Remove",
  "Añadir producto por modelo…": "Add a product by model…",
  "Añadir producto": "Add product",
  "Cubierto": "Covered",
  "No hay productos en la lista.": "No products in the list.",
  "Surtido objetivo guardado para todo el equipo.": "Target assortment saved for the whole team.",
  "Falta en el surtido objetivo": "Missing from the target assortment",
  "Producto de tu surtido objetivo sin ficha en una tienda donde debería estar. Solo cuenta la lista guardada, no el borrador.": "Product of your target assortment without a page at a retailer that should list it. Only the saved list counts, not the draft.",
  "Surtido objetivo + Dónde comprar": "Target assortment + Where to Buy",
  "Tamaño del paquete": "Pack size",
  "Histórico": "History",
  "Histórico de precio": "Price history",
  "Precio leído en cada tienda en los últimos 90 días. Donde la línea se corta no hubo lecturas.": "Price read at each retailer in the last 90 days. Where the line breaks there were no readings.",
  "Último precio": "Last price",
  "Mínimo": "Minimum",
  "Días con lectura": "Days with readings",
  "Mínimo de 30 días": "30-day minimum",
  "Mínimo visto (30 días incompletos)": "Lowest seen (30 days incomplete)",
  "Vendedor:": "Seller:",
  "Hay precios fuera de rango sin contar: revisar asociación": "Out-of-range prices left out: check the match",
  "El histórico se ve con sesión iniciada (datos en vivo).": "The history is shown when signed in (live data).",
  "Cargando histórico…": "Loading history…",
  "sin lectura": "no reading",
  "El gráfico muestra una ficha por tienda (la más leída); la tabla las incluye todas.": "The chart shows one page per retailer (the most read one); the table includes all.",
  "Ninguna ficha de este producto tiene lecturas de precio en los últimos 90 días.": "No page of this product has price readings in the last 90 days.",
  "No se pudo cargar el histórico: ": "Could not load the history: ",
  "Esta semana": "This week",
  "Qué ha pasado": "What happened",
  "Antes → ahora": "Before → now",
  "Visitas en Amazon": "Amazon views",
  "Qué corregir": "What to fix",
  "Exportar Excel": "Export Excel",
  "Qué ha cambiado en 7 días": "What changed in 7 days",
  "Fichas que corregir": "Pages to fix",
  "Se ha agotado": "Sold out",
  "Buy Box perdida": "Buy Box lost",
  "Sube de precio": "Price up",
  "Enlace retirado": "Link removed",
  "Baja de precio": "Price down",
  "Cambio de Buy Box": "Buy Box change",
  "Enlace nuevo": "New link",
  "Se han agotado": "Sold out",
  "Cambian de precio": "Price changes",
  "3 % o más": "3% or more",
  "Promociones nuevas": "New promotions",
  "en la semana": "during the week",
  "fichas": "pages",
  "fichas de Amazon": "Amazon pages",
  "según las reglas del Radar": "by the Radar rules",
  "Primero lo más grave y, dentro de cada tipo, los productos más vistos en Amazon. Cada oferta cuenta una vez: su valor al empezar la semana y el de ahora.": "Most serious first and, within each kind, the products most viewed on Amazon. Each offer counts once: its value at the start of the week and the current one.",
  "Sin cambios relevantes esta semana con estos filtros.": "No relevant changes this week with these filters.",
  "Una línea por ficha con todo lo que falla: contenido incompleto, otro idioma o un enlace que parece de otro producto.": "One line per page with everything that is wrong: incomplete content, another language or a link that seems to belong to another product.",
  "Ninguna ficha que corregir con estos filtros.": "No pages to fix with these filters.",
  "Los cambios de la semana se ven con sesión iniciada (datos en vivo).": "Weekly changes are shown when signed in (live data).",
  "No se pudieron cargar los cambios de la semana: ": "Could not load this week's changes: ",
  // Source health
  "Estado de las fuentes": "Source status",
  "Ver el estado de las fuentes": "See source status",
  "Hay datos que no se están actualizando": "Some data is not being updated",
  "último dato": "last data",
  "Último dato": "Last data",
  "Al día": "Up to date",
  "Parada": "Stopped",
  "Sin lecturas": "Never read",
  "Seguimiento de fichas": "Page monitoring",
  "Se lee": "Read",
  "Se lee en parte": "Partly read",
  "Sin lecturas recientes": "No recent reads",
  "No monitorizable": "Cannot be monitored",
  "Límite": "Limit",
  "Se lee desde": "Read from",
  "Qué hacer": "What to do",
  "Nube": "Cloud",
  "Una fuente cuenta como parada cuando su último dato supera el límite. En las que se leen desde el PC no cuentan sábados ni domingos.": "A source counts as stopped when its last data is older than the limit. For those read from the PC, Saturdays and Sundays do not count.",
  "Comprueba que el PC está encendido y con la sesión iniciada: la lectura sigue sola a la hora siguiente.": "Check that the PC is on and signed in: reading resumes on its own the next hour.",
  "Revisa la última ejecución en GitHub Actions.": "Check the last run in GitHub Actions.",
  "MediaMarkt: precio, stock y ficha": "MediaMarkt: price, stock and page",
  "Amazon.es: fichas, opiniones y contenido": "Amazon.es: pages, reviews and content",
  "Amazon: precio y Buy Box (API)": "Amazon: price and Buy Box (API)",
  "Tienda Oficial Tapo: precio y stock": "Tapo Official Store: price and stock",
  "Amazon Vendor: ventas, tráfico e inventario": "Amazon Vendor: sales, traffic and inventory",
  "Catálogo oficial y Dónde comprar": "Official catalogue and Where to Buy",
  "Fuente de datos parada": "Data source stopped",
  "Una tienda o una fuente lleva demasiado tiempo sin traer datos nuevos, por ejemplo porque el PC está apagado.": "A retailer or source has gone too long without new data, for example because the PC is off.",
  // Retailer page
  "Seguimiento": "Monitoring",
  "Ficha de tienda": "Retailer page",
  "Todo sobre una tienda en una página.": "Everything about a retailer on one page.",
  "Datos de la tienda": "Retailer facts",
  "Solo enlace genérico": "Generic link only",
  "De la web oficial": "From the official site",
  "Con precio o stock leído": "With price or stock read",
  "Última lectura": "Last read",
  "Por categoría": "By category",
  "Todos": "All",
  "Genérico": "Generic",
  "Nota precio": "Price score",
  "Ver todo en Radar": "See all in Radar",
  "Ver en Cobertura de datos": "See in Data coverage",
  "Esta tienda no está en seguimiento.": "This retailer is not tracked.",
  "Ningún producto con este tipo de enlace.": "No product with this link type.",
  "El Radar no tiene señales para esta tienda con los filtros actuales.": "Radar has no signals for this retailer with the current filters.",
  "Riesgos, oportunidades e insights de esta tienda.": "Risks, opportunities and insights for this retailer.",
  "Qué fichas de esta tienda se han podido leer y por qué faltan datos.": "Which pages of this retailer could be read and why data is missing.",
  "Nota de cada bloque por familia de producto, peor primero. Pulsa una para ver sus productos.": "Score of each block by product family, worst first. Click one to see its products.",
  "Enlace, último precio y stock leídos, y la nota de cada bloque en esta tienda. Pulsa uno para ver su ficha.": "Link, last price and stock read, and each block's score at this retailer. Click one to open its page.",
  // Shell and navigation
  "Retail Intelligence": "Retail Intelligence", "Scorecard": "Scorecard", "Datos": "Data", "Próximamente": "Coming soon",
  "Tiendas": "Retailers", "Productos": "Products", "Categorías": "Categories", "Enlaces de compra": "Purchase links",
  "Cobertura de datos": "Data coverage", "Amazon Vendor": "Amazon Vendor", "Amazon.es: fichas": "Amazon.es: pages",
  "Stock": "Stock", "Promociones": "Promotions", "Analytics": "Analytics", "Alertas": "Alerts",
  "Salud de keywords": "Keyword health", "En algún título": "In some title", "En ningún título": "In no title",
  "Radar": "Radar", "Riesgos": "Risks", "Oportunidades": "Opportunities", "Insights": "Insights", "Riesgo": "Risk",
  "Oportunidad": "Opportunity", "Hallazgos": "Findings", "Reglas": "Rules", "Señal": "Signal", "Evidencia": "Evidence",
  "Fuente": "Source", "Productos afectados": "Products affected", "Activa": "On", "Umbrales": "Thresholds",
  "Cómo se calcula": "How it is calculated", "Volver a los valores por defecto": "Reset to defaults",
  "Ninguna señal con estos filtros y reglas.": "No signals with these filters and rules.",
  "Datos en vivo": "Live data", "Copia local de datos": "Local data copy", "Última extracción": "Last extraction",
  "Cerrar sesión": "Sign out", "Menú": "Menu", "Secciones": "Sections", "Idioma": "Language", "Tema": "Theme",
  "Modo claro": "Light mode", "Modo oscuro": "Dark mode",
  "Cargando…": "Loading…", "Cargando catálogo…": "Loading catalogue…", "No se pudieron cargar los datos": "Could not load the data",
  "Reintentar": "Retry",
  "Cómo trabaja cada tienda nuestro catálogo.": "How each retailer handles our catalogue.",
  "Cómo está cada producto en las tiendas. Pulsa uno para ver su ficha completa.": "How each product is doing at the retailers. Click one to see its full page.",
  "Qué familias de producto van mejor y cuáles necesitan trabajo.": "Which product families do best and which need work.",
  // Filters and controls
  "Buscar modelo, nombre, TC, ASIN…": "Search model, name, TC, ASIN…", "Buscar": "Search",
  "Marca": "Brand", "Sección": "Section", "Categoría": "Category", "Tienda": "Retailer", "Enlaces": "Links",
  "Quitar filtros": "Clear filters", "Exportar CSV": "Export CSV", "Detalle": "Detail", "Solo notas": "Scores only",
  "Columnas": "Columns", "‹ Anterior": "‹ Previous", "Siguiente ›": "Next ›", "Ver detalle": "View details", "Ordenar": "Sort",
  "Con enlaces oficiales": "With official links", "Solo enlaces no oficiales": "Only unofficial links", "Sin enlaces": "No links",
  // Scorecard
  "Presencia": "Presence", "Precio": "Price", "Reputación": "Reputation", "Calidad de ficha": "Page quality", "WTB oficial": "Official WTB", "Keywords": "Keywords", "Stock limitado": "Limited stock", "Solo en tienda física": "In store only", "Datos caducados": "Stale data", "Precio fuera de rango: revisar asociación": "Price out of range: check the match", "Ficha": "Page",
  "Índice TRI": "TRI Index", "Nota": "Score", "parcial": "partial", "datos parciales": "partial data", "pendiente": "pending",
  "de 100": "of 100", "Bien": "Good", "Datos del producto": "Product facts", "filtrada": "filtered", "en seguimiento": "tracked", "de la web oficial y otros": "official site and others", "revisar en Enlaces de compra": "check Purchase links", "todas tienen enlace": "all have links", "Índice TRI por tienda": "TRI Index by retailer", "Cada color es lo que aporta un bloque": "Each colour is what a block adds", "Diferencia con 70, donde empieza «Bien»": "Distance to 70, where «Good» starts", "Mejorable": "Fair", "Crítico": "Poor", "Aporte de cada bloque al Índice TRI": "What each block adds to the TRI Index", "Productos aplicables": "Applicable products", "Con ficha": "With page", "Con ficha de producto": "With product page",
  "Con algún enlace": "With any link", "Todas las tiendas": "All retailers", "Sin datos todavía": "No data yet",
  "Sin bloques con datos": "No blocks with data", "Solo hay datos en algunas tiendas": "Data only at some retailers",
  "Cómo se puntúa cada bloque": "How each block is scored", "Con datos": "With data", "Datos parciales": "Partial data",
  "Pendiente": "Pending", "Ver cobertura de datos por tienda": "See data coverage by retailer",
  "Precio, Reputación y Ficha solo tienen datos en las tiendas cuyas fichas se pueden leer. ":
    "Price, Reputation and Page only have data at retailers whose pages can be read. ",
  "Media ponderada (25 % cada bloque) de los bloques que ya tienen datos. Indica en cuántos se basa. Una tienda necesita al menos 3 bloques para tener Índice TRI.":
    "Weighted average (25 % each block) of the blocks that have data. Shows how many it is based on. A retailer needs at least 3 blocks to have a TRI Index.",
  "Muestra insuficiente": "Not enough pages",
  "Muestra insuficiente: hacen falta 10 fichas con nota y el 30 % de las fichas de la tienda leídas.": "Not enough pages: it takes 10 scored pages and 30 % of the retailer's pages read.",
  "El Índice TRI de una tienda necesita al menos 3 bloques con datos.": "A retailer's TRI Index needs at least 3 blocks with data.",
  "Sin Índice TRI por falta de datos:": "No TRI Index, not enough data:",
  "no cuenta: vendedor externo": "not counted: third-party seller", "no cuenta: agotado": "not counted: out of stock",
  "no cuenta: lectura de más de 7 días": "not counted: read over 7 days ago",
  "Este precio no cuenta en la nota ni en el índice de precio": "This price does not count in the price score or index",
  "Resumen del scorecard": "Scorecard summary", "Bloques del scorecard": "Scorecard blocks",
  "Variantes sin enlaces": "Variants without links", "Sin opiniones": "No reviews",
  "Ninguna tienda coincide con los filtros.": "No retailer matches the filters.",
  "Ningún producto coincide con los filtros.": "No product matches the filters.",
  "Ninguna categoría coincide con los filtros.": "No category matches the filters.",
  "Ningún enlace coincide con los filtros.": "No link matches the filters.",
  "Ninguna ficha coincide con los filtros.": "No page matches the filters.",
  "Ningún ASIN coincide con los filtros.": "No ASIN matches the filters.",
  "Producto": "Product", "Variante": "Variant", "Variantes": "Variants", "Sin categoría": "Uncategorised",
  "Sin enlaces oficiales": "No official links", "Modelo retail equivalente": "Equivalent retail model",
  // Product page
  "← Volver a la lista": "← Back to the list", "Resumen": "Summary", "Por tienda": "By retailer", "Precio y stock": "Price & stock",
  "Secciones de la ficha": "Page sections", "Subcategoría": "Subcategory", "Tiendas con ficha": "Retailers with page",
  "Opiniones": "Reviews", "Extraído": "Extracted", "Ver en tp-link.com ↗": "View on tp-link.com ↗", "Sin imagen": "No image",
  "Sin nombre en la web oficial": "No name on the official site", "Índice TRI: media de los bloques con datos": "TRI Index: average of the blocks with data",
  "Nota de cada bloque en todas las tiendas, con sus indicadores.": "Score of each block across all retailers, with its indicators.",
  "Cada bloque en cada tienda. Pasa el ratón por un guion para ver por qué falta el dato.": "Each block at each retailer. Hover a dash to see why the data is missing.",
  "Precio, stock y Buy Box por ficha": "Price, stock and Buy Box by page",
  "Lo que mostró cada ficha de tienda en la última lectura. Índice = precio / referencia × 100.":
    "What each retailer page showed at the last read. Index = price / reference × 100.",
  "Enlaces de la web oficial (Dónde comprar) y, aparte, los no oficiales.": "Links from the official site (Where to Buy) and, separately, the unofficial ones.",
  "Este producto no existe o ya no está activo en el catálogo.": "This product does not exist or is no longer active in the catalogue.",
  "Ninguna tienda aplica a este producto.": "No retailer applies to this product.",
  "Enlace": "Link", "Ficha ↗": "Page ↗", "Genérico ↗": "Generic ↗", "Sin enlace": "No link", "Referencia": "Reference",
  "Índice": "Index", "Contenido": "Content", "Leída": "Read", "sin referencia": "no reference", "sin leer": "not read",
  "Solo Amazon muestra Buy Box": "Only Amazon shows a Buy Box", "Esta ficha aún no se ha leído desde el PC en España": "This page has not been read from the PC in Spain yet",
  "lector Amazon.es (PC)": "Amazon.es reader (PC)", "lectura desde el PC": "read from the PC", "Cargando las ventas de Amazon…": "Loading Amazon sales…", "Unidad": "Single unit", "PVPR": "RRP", "precio de la tienda oficial": "official store price",
  "precio más bajo en otra tienda": "lowest price at another retailer",
  "Sin enlaces de compra: no hay fichas de tienda que leer.": "No purchase links: no retailer pages to read.",
  "En stock": "In stock", "Agotado": "Out of stock", "Ya no está en la tienda": "No longer in the store", "API de precios de Amazon": "Amazon Pricing API", "Reserva": "Pre-order", "Desconocido": "Unknown", "Stock desconocido": "Stock unknown",
  // Buy Box and statuses
  "Tienda oficial TP-Link": "TP-Link official store", "Tercero": "Third party", "Sin Buy Box": "No Buy Box", "Sin leer": "Not read",
  "Pocas unidades": "Few left", "Otro": "Other", "Captcha (pendiente)": "Captcha (pending)", "Ficha no existe": "Page does not exist",
  "Error de lectura": "Read error", "Bloqueada": "Blocked", "Error": "Error", "Sin fuente": "No source", "Enlace genérico": "Generic link",
  "No visitada": "Not visited", "Verificado": "Verified", "Redirige a página genérica": "Redirects to a generic page",
  "Roto (404)": "Broken (404)", "No verificable (bloqueo tienda)": "Not verifiable (retailer block)",
  "No verificable (robots.txt)": "Not verifiable (robots.txt)", "No verificado (sin acceso de red)": "Not verified (no network access)",
  "Sin verificar": "Not checked", "Tipo": "Type", "ID tienda": "Retailer ID", "Estado": "Status", "Ficha de la tienda": "Retailer page",
  "Revisado": "Checked", "Origen": "Origin", "Web oficial": "Official site", "Manual (Excel)": "Manual (Excel)",
  "Búsqueda web (no oficial)": "Web search (unofficial)", "genérico": "generic", "Búsqueda": "Search", "Página principal": "Home page",
  " añadidos a mano": " added by hand", " no publicados en la web oficial, pendientes de confirmar": " not published on the official site, to be confirmed",
  "Sin enlaces en la web oficial.": "No links on the official site.",
  "La extracción falló para esta variante: no es prueba de que no haya enlaces.": "Extraction failed for this variant: this is not proof that there are no links.",
  "La web oficial no publica enlaces de Dónde comprar para esta variante.": "The official site publishes no Where to Buy links for this variant.",
  "Imagen no disponible": "Image not available", "Destino: ": "Destination: ",
  // Planned sections
  "Qué mostrará": "What it will show", "Fuentes de datos previstas": "Planned data sources",
  "Disponibilidad por tienda y variante.": "Availability by retailer and variant.", "Descuentos y campañas activas.": "Active discounts and campaigns.",
  "Ventas y rendimiento de marketing.": "Sales and marketing performance.", "Avisos de cambios relevantes.": "Alerts on relevant changes.",
  // Login
  "Iniciar sesión": "Sign in", "Contraseña": "Password", "Entrar": "Sign in", "¿Has olvidado la contraseña?": "Forgot your password?",
  "El acceso es solo por invitación. Pide una cuenta al administrador de TRI.": "Access is by invitation only. Ask the TRI administrator for an account.",
  "Email o contraseña incorrectos.": "Wrong email or password.", "Crea tu contraseña": "Create your password",
  "Contraseña nueva": "New password", "Repite la contraseña": "Repeat the password", "Guardar y entrar": "Save and sign in",
  "Las contraseñas no coinciden.": "The passwords do not match.", "Usa al menos 8 caracteres.": "Use at least 8 characters.",
  "Escribe tu email y vuelve a pulsar.": "Type your email and press again.",
  "Si el email tiene cuenta, recibirás un enlace para crear una contraseña nueva.": "If the email has an account, you will receive a link to create a new password.",
  "El enlace no es válido o ha caducado. Pide uno nuevo.": "The link is not valid or has expired. Ask for a new one.",
  "Tu email aún no está confirmado. Revisa la invitación que recibiste.": "Your email is not confirmed yet. Check the invitation you received.",
  // Common
  "Sí": "Yes", "No": "No", "sí": "yes", "Sin datos": "No data", "sin datos": "no data", "Valoración": "Rating", "Imágenes": "Images",
  "Vídeo": "Video", "Sin A+": "No A+", "Sin Brand Story": "No Brand Story", "Viñetas": "Bullets", "Precio (EUR)": "Price (EUR)", "Valoración media": "Average rating",
  "Vendedor Buy Box": "Buy Box seller", "Envío Buy Box": "Buy Box ships from", "Cupón": "Coupon", "Último intento": "Last attempt",
  "Última visita": "Last visit", "Primera vez": "First seen", "Previsión": "Forecast", "Conversión": "Conversion",
  "Ventas pedidas": "Ordered revenue", "Unidades pedidas": "Ordered units", "Stock vendible": "Sellable stock", "Tráfico": "Traffic",
  "Modelo": "Model", "Nombre": "Name", "Más ofertas": "More offers", "Ver en Amazon.es ↗": "View on Amazon.es ↗",
  "Lista de enlaces": "Link list", "Por qué faltan datos": "Why data is missing", "Fichas de tienda": "Retailer pages",
  "Fichas leídas": "Pages read", "Datos leídos": "Data read", "Estado de la ficha": "Page status",
  "Estado de la última visita": "Last visit status", "Tipo de enlace": "Link type", "Con huecos": "With gaps",
  "Sin ningún dato": "No data at all", "Con enlace oficial": "With official link", "Solo no oficial": "Unofficial only",
  "Enlaces oficiales": "Official links", "Enlaces no oficiales": "Unofficial links", "Sin mapear": "Unmapped",
  // Alertas
  "Avisos": "Notifications", "Preferencias": "Preferences", "Sin leer": "Unread", "Todos los temas": "All topics",
  "Solo sin leer": "Unread only", "Marcar todo como leído": "Mark all as read", "Marcar leído": "Mark read",
  "Ver producto": "View product", "Abrir tienda": "Open retailer page", "Crítico": "Critical", "Atención": "Warning", "Info": "Info",
  "Precio y stock": "Price and stock", "Sistema": "System",
  "Bajadas de precio": "Price drops", "Subidas de precio": "Price increases", "Sin stock": "Out of stock",
  "Vuelve a haber stock": "Back in stock", "Promoción nueva": "New promotion", "Fin de promoción": "Promotion ended",
  "Enlace de compra nuevo": "New purchase link", "Enlace de compra retirado": "Purchase link removed", "Enlace roto": "Broken link",
  "Cambio de Buy Box en Amazon": "Amazon Buy Box change", "Fallo de una extracción": "Extraction failure",
  "El precio de una oferta baja respecto a la lectura anterior.": "An offer's price falls compared with the previous reading.",
  "El precio de una oferta sube respecto a la lectura anterior.": "An offer's price rises compared with the previous reading.",
  "Una oferta pasa a agotada o la tienda deja de listarla.": "An offer goes out of stock or the retailer stops listing it.",
  "Una oferta agotada vuelve a estar disponible.": "An out-of-stock offer is available again.",
  "La tienda muestra un precio tachado o una etiqueta de oferta.": "The retailer shows a struck-through price or a deal label.",
  "Desaparece la promoción de una oferta.": "An offer's promotion ends.",
  "La web oficial publica un enlace de Dónde comprar nuevo.": "The official site publishes a new Where to Buy link.",
  "La web oficial deja de publicar un enlace.": "The official site stops publishing a link.",
  "La página de la tienda responde que no existe (404).": "The retailer page says it does not exist (404).",
  "Cambia quién tiene la oferta destacada de una ficha de Amazon.es.": "The holder of an Amazon.es page's featured offer changes.",
  "Una ejecución de TRI termina con error.": "A TRI run ends with an error.",
  "Al momento": "Instantly", "Resumen diario": "Daily digest", "Resumen semanal": "Weekly digest",
  "Activo": "On", "Aviso": "Notification", "Tema del aviso": "Topic", "Plataforma": "Platform", "Email": "Email", "Cuándo": "When", "Activar": "Turn on",
  "Filtros": "Filters", "activos": "on", "Marcas": "Brands", "Todas": "All", "Cambio mínimo (%)": "Minimum change (%)",
  "cualquiera": "any", "Cuándo y dónde": "When and where", "Email de envío": "Sending to", "El de tu cuenta de TRI.": "Your TRI account email.",
  "Hora de los resúmenes (Madrid)": "Digest time (Madrid)", "Día del resumen semanal": "Weekly digest day",
  "Pausar todos los avisos": "Pause all notifications", "Guardar preferencias": "Save preferences",
  "Preferencias guardadas.": "Preferences saved.", "No se pudieron guardar: ": "Could not save: ",
  "No se pudieron cargar los avisos: ": "Could not load notifications: ",
  "No se pudieron cargar tus preferencias: ": "Could not load your preferences: ",
  "El envío por email aún no está activado: de momento los avisos solo llegan a la plataforma. Si marcas Email, se enviarán cuando se active (los de más de 3 días no se envían).":
    "Email sending is not switched on yet: for now notifications only reach the platform. If you tick Email, they will be sent once it is on (those older than 3 days are not sent).",
  "Lunes": "Monday", "Martes": "Tuesday", "Miércoles": "Wednesday", "Jueves": "Thursday", "Viernes": "Friday",
  "Sábado": "Saturday", "Domingo": "Sunday",
  "No hay avisos con estos filtros.": "No notifications match these filters.",
  "Aún no tienes avisos. Elige temas en Preferencias: los cambios se comprueban cada hora.":
    "No notifications yet. Choose topics in Preferences: changes are checked every hour.",
  "Los avisos se ven en la plataforma con sesión iniciada (datos en vivo).": "Notifications are shown on the signed-in platform (live data).",
  "Avisos de cambios de precio, stock, promociones, enlaces y Buy Box, a tu medida.": "Your own alerts on price, stock, promotions, links and Buy Box changes.",
  "Elige de qué temas quieres avisos, cuándo (al momento o en resumen) y dónde (aquí o por email).":
    "Choose which topics you get notified about, when (instantly or as a digest) and where (here or by email).",
  "Las preferencias se guardan por usuario en la plataforma con sesión iniciada. En la copia local puedes verlas, pero no guardarlas.":
    "Preferences are saved per user on the signed-in platform. In the local copy you can see them but not save them.",
  "Aún no has guardado tus preferencias: no recibirás avisos hasta que lo hagas. Te proponemos todo en la plataforma y nada por email.":
    "You have not saved your preferences yet: you will get no notifications until you do. Suggested: everything on the platform, nothing by email.",
  "«Al momento» llega en la siguiente comprobación (cada hora). Los resúmenes agrupan todos los avisos del día o de la semana en un solo email y aparecen en Avisos a esa hora.":
    "“Instantly” arrives with the next check (every hour). Digests group the day's or week's notifications into one email and appear under Notifications at that time.",
};

for (const p of PILLARS) {
  if (PILLAR_HOW_EN[p.id]) EXACT[p.how] = PILLAR_HOW_EN[p.id];
  if (PILLAR_HOW_ZH[p.id]) EXACT_ZH[p.how] = PILLAR_HOW_ZH[p.id];
}
for (const [dict, labels] of [[EXACT, INDICATOR_EN], [EXACT_ZH, INDICATOR_ZH]]) {
  for (const [k, [label, how]] of Object.entries(labels)) {
    if (INDICATORS[k]) { dict[INDICATORS[k].label] = label; dict[INDICATORS[k].how] = how; }
  }
}

// Texts with numbers or names inside. `$n` = captured group.
const PATTERNS = [
  [/^guardado como (.+)\.$/, "saved as $1."],
  [/^(.+) de las ventas de 28 días$/, "$1 of the 28-day sales"],
  [/^Producto de (B0\w+)$/, "Product of $1"],



  [/^(\d+) de (\d+)$/, "$1 of $2"],
  [/^No se pudo guardar: (.+)$/, "Could not save: $1"],
  [/^Quitar (.+)$/, "Remove $1"],
  [/^En el surtido objetivo de (.+), sin ficha conocida en la tienda$/, "In the target assortment of $1, no known page at the retailer"],
  [/^Paquete de (\d+)$/, "Pack of $1"],
  [/^(\d+) de 30$/, "$1 of 30"],
  [/^Histórico de precio de (.+)$/, "Price history of $1"],
  [/^Se muestran (\d+) de (.+)\. El Excel incluye todos\.$/, "Showing $1 of $2. The Excel file includes all."],
  [/^Otros (.+) cambios fueron pequeños o volvieron a su valor inicial\.$/, "Another $1 changes were small or went back to their initial value."],
  [/^(.+) productos del catálogo aplican a esta tienda$/, "$1 catalogue products apply to this retailer"],
  [/^Abrir (.+) ↗$/, "Open $1 ↗"],
  [/^Nota de cada bloque en (.+), con sus indicadores\.$/, "Score of each block at $1, with its indicators."],
  [/^Se muestran (\d+) de (.+)\.$/, "Showing $1 of $2."],
  [/^Motivo principal sin datos: (.+)$/, "Main reason for missing data: $1"],
  [/^(Todos|Con ficha|Genérico|Sin enlace) \((.+)\)$/, (m, t, n) => `${({ Todos: "All", "Con ficha": "With page", "Genérico": "Generic", "Sin enlace": "No link" })[t]} (${n})`],
  [/^(Precio|Reputación|Calidad de ficha): con datos$/, (m, t) => `${({ Precio: "Price", "Reputación": "Reputation", "Calidad de ficha": "Page quality" })[t]}: with data`],
  [/^(Riesgos|Oportunidades|Insights) (.+)$/, (m, t, n) => `${({ Riesgos: "Risks", Oportunidades: "Opportunities", Insights: "Insights" })[t]} ${n}`],
  [/^(.+) productos · (.+) variantes · puntuación en todas las tiendas$/, "$1 products · $2 variants · scored at all retailers"],
  [/^(.+) productos · (.+) variantes · puntuación en (.+)$/, "$1 products · $2 variants · scored at $3"],
  [/^(.+) tiendas · (.+) productos en el filtro$/, "$1 retailers · $2 products in the filter"],
  [/^(.+) categorías · (.+) productos · puntuación en (.+)$/, "$1 categories · $2 products · scored at $3"],
  [/^(.+) categorías · (.+) productos$/, "$1 categories · $2 products"],
  [/^ · (\d+) de (\d+) bloques con datos$/, " · $1 of $2 blocks with data"],
  [/^(\d+) de (\d+) bloques con datos$/, "$1 of $2 blocks with data"],
  [/^([\d.]+) variantes$/, "$1 variants"],
  [/^▲ (\d+) sobre 70$/, "▲ $1 above 70"], [/^▼ (\d+) bajo 70$/, "▼ $1 below 70"],
  [/^(\d+)\/(\d+) bloques$/, "$1/$2 blocks"],
  [/^Media ponderada de los bloques con datos \((\d+) de (\d+)\)\.$/, "Weighted average of the blocks with data ($1 of $2)."],
  [/^Página (\d+) de (\d+)$/, "Page $1 of $2"],
  [/^(\d+) de (\d+) fichas$/, "$1 of $2 pages"],
  [/^(\d+) fichas?$/, (m, n) => `${n} page${n === "1" ? "" : "s"}`],
  [/^(.+) ofertas$/, "$1 offers"], [/^ · desde (.+)$/, " · from $1"], [/^desde (.+)$/, "from $1"],
  [/^(\d+) img$/, "$1 img"], [/^(\d+) viñetas$/, "$1 bullets"], [/^(.+) car\.$/, "$1 chars"], [/^(.+) imágenes$/, "$1 images"],
  [/^Variantes y enlaces de compra \((\d+)\)$/, "Variants and purchase links ($1)"],
  [/^(.+) \(retail\)$/, "$1 (retail)"], [/^ID web (.+)$/, "Web ID $1"], [/^Leída (.+)$/, "Read $1"],
  [/^Nota de precio (\d+)$/, "Price score $1"], [/^Sin datos: (.+)$/, "No data: $1"], [/^Sin datos en (.+?): (.+)$/, "No data at $1: $2"],
  [/^(.+) de 5 estrellas$/, "$1 of 5 stars"], [/^ · PVPR (.+)$/, " · RRP $1"],
  [/^Incluye (.+): modelos? retail equivalentes? con su propia ficha y enlaces\.$/, "Includes $1: equivalent retail model(s) with their own page and links."],
  [/^(\d+) sin leer$/, "$1 unread"],
  [/^(.+) · TRI$/, (m, t) => `${EXACT[t] || t} · TRI`],
];
PATTERNS_ZH.push([/^(.+) · TRI$/, (m, t) => `${EXACT_ZH[t] || t} · TRI`]);
PATTERNS.push([/^Ver detalle: (.+)$/, (m, t) => `View details: ${EXACT[t] || t}`]);
PATTERNS_ZH.push([/^Ver detalle: (.+)$/, (m, t) => `查看详情：${EXACT_ZH[t] || t}`]);

for (const [es, en, zh] of [...MORE, ...MARKETING]) {
  EXACT[es] ??= en;
  EXACT_ZH[es] ??= zh;
}
/** Text with its variable parts: the part is a string with $1… or a function (translate, match, groups…). */
const more = (i) => [...MORE_PATTERNS, ...MARKETING_PATTERNS].map((row) => [row[0], typeof row[i] === "string" ? row[i]
  : (...m) => row[i](translate, ...m.slice(0, -2))]);
PATTERNS.unshift(...more(1));
PATTERNS_ZH.unshift(...more(2));

const DICTS = { en: [EXACT, PATTERNS], zh: [EXACT_ZH, PATTERNS_ZH] };

export function translate(text) {
  const d = DICTS[getLang()];
  if (!d || !text) return text;
  const [EXACT, PATTERNS] = d;
  const lead = text.match(/^\s*/)[0], trail = text.match(/\s*$/)[0];
  const core = text.slice(lead.length, text.length - trail.length);
  if (!core) return text;
  if (EXACT[text] !== undefined) return EXACT[text];
  if (EXACT[core] !== undefined) return lead + EXACT[core] + trail;
  for (const [re, to] of PATTERNS) {
    if (re.test(text)) return text.replace(re, to);
    if (re.test(core)) return lead + core.replace(re, to) + trail;
  }
  // "8 img · 5 viñetas · vídeo": each part on its own
  if (text.includes("·")) {
    const parts = text.split("·");
    const done = parts.map((p) => (p.trim() ? translate(p) : p));
    if (done.some((p, i) => p !== parts[i])) return done.join("·");
  }
  return text;
}

const ATTRS = ["title", "placeholder", "aria-label"];

/** Translates the texts and attributes under `root` in place (no-op in Spanish). */
export function translateTree(root) {
  if (getLang() === "es" || !root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    const t = translate(root.nodeValue);
    if (t !== root.nodeValue) root.nodeValue = t;
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n = root;
  do {
    if (n.nodeType === Node.TEXT_NODE) {
      if (n.parentElement?.closest("[data-no-i18n]")) continue;
      const t = translate(n.nodeValue);
      if (t !== n.nodeValue) n.nodeValue = t;
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      if (n.closest?.("[data-no-i18n]")) continue;
      for (const a of ATTRS) {
        const v = n.getAttribute?.(a);
        if (v) { const t = translate(v); if (t !== v) n.setAttribute(a, t); }
      }
    }
  } while ((n = walk.nextNode()));
}

let observer = null;

/** Keeps everything rendered under `root` translated while English or Chinese is on. */
export function watch(root) {
  document.documentElement.lang = HTML_LANG[getLang()];
  if (observer) observer.disconnect();
  translateTree(root);
  observer = new MutationObserver((records) => {
    if (getLang() === "es") return;
    for (const r of records) {
      if (r.type === "characterData") translateTree(r.target);
      else if (r.type === "attributes") translateTree(r.target.nodeType === 1 ? r.target : null);
      else r.addedNodes.forEach(translateTree);
    }
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
