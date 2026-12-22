// Opportunity Radar v1: rules over the data TRI already loads (purchase links, retailer pages, Amazon pages and
// Amazon Vendor). Each finding is a Risk, an Opportunity or an Insight, with the numbers that triggered it, its
// source and the date of that data. Pure functions (no DOM) so they can be tested with node.
//
// Plain code, no AI: a finding exists only while the data meets the rule. There are no owners, tasks or
// approvals. Thresholds are editable in the Radar page and kept in the browser (localStorage).

import { cellState, LISTED } from "./assortment.js";
import { asinSummary } from "./amazon.js";
import { priceRatio, priceOutlier, priceExclusion, CONTENT_POINTS, isAvailable, retailerApplies, listingNamesModel, pageKey, PRICE_OUTLIER_FACTOR } from "./scoring.js";
import { RETAILER_ORDER } from "./model.js";
import { detectLanguage, LANGS } from "./language.js";
import { keywordHealth } from "./keywords.js";

export const TYPES = {
  risk: { label: "Riesgo", plural: "Riesgos", tone: "bad" },
  opportunity: { label: "Oportunidad", plural: "Oportunidades", tone: "ok" },
  insight: { label: "Insight", plural: "Insights", tone: "neutral" },
};

/** Rules and their default thresholds. `params` keys are the editable thresholds (number inputs in the UI). */
export const RULES = [
  { id: "no_links", type: "risk", label: "Sin disponibilidad comercial",
    how: "Producto activo del catálogo oficial sin ningún enlace de compra.", params: {} },
  { id: "out_of_stock", type: "risk", label: "Agotado en tienda",
    how: "La última lectura de la ficha (o el stock 1P de Amazon Vendor) dice agotado.", params: {} },
  { id: "price_above", type: "risk", label: "Precio por encima de la referencia",
    how: "Precio actual por encima del precio de referencia de la misma variante (PVPR o, si no hay, precio de la tienda oficial). No cuentan vendedores externos, fichas agotadas ni lecturas de más de 7 días.",
    params: { pct: { label: "% por encima", value: 10 } } },
  { id: "price_outlier", type: "risk", label: "Precio fuera de rango: revisar asociación",
    how: `Precio más de ${PRICE_OUTLIER_FACTOR} veces por encima o por debajo de la referencia de la variante. Casi siempre ` +
      "es un enlace a otra variante, a un pack o a un vendedor externo. No cuenta en el índice de precio hasta revisarlo.", params: {} },
  { id: "buybox_lost", type: "risk", label: "Buy Box en manos de un tercero o sin Buy Box",
    how: "Ficha de Amazon.es leída donde la oferta destacada no es de Amazon ni de la tienda oficial.", params: {} },
  { id: "low_rating", type: "risk", label: "Valoración baja",
    how: "Valoración media por debajo del umbral con suficientes opiniones para ser representativa.",
    params: { rating: { label: "Valoración menor que", value: 4 }, reviews: { label: "Mínimo de opiniones", value: 10 } } },
  { id: "content_gaps", type: "risk", label: "Ficha incompleta",
    how: "Ficha leída con pocas imágenes, descripción corta o un título sin el modelo.",
    params: { images: { label: "Imágenes mínimas", value: CONTENT_POINTS.fullImages }, chars: { label: "Caracteres mínimos de descripción", value: CONTENT_POINTS.descriptionFull } } },
  { id: "content_language", type: "risk", label: "Contenido en otro idioma",
    how: "El título de la ficha está claramente en otro idioma (detector local por palabras; títulos dudosos no se marcan).",
    params: {} },
  { id: "target_missing", type: "risk", label: "Falta en el surtido objetivo",
    how: "Producto de tu surtido objetivo sin ficha en una tienda donde debería estar. Solo cuenta la lista guardada, no el borrador.",
    params: {} },
  { id: "missing_retailer", type: "opportunity", label: "Sin enlace en una tienda principal",
    how: "El producto tiene ficha en varias tiendas principales y en esta no hay ningún enlace de compra. La tienda puede " +
      "venderlo igualmente: TRI solo sabe que no hay enlace (oficial, manual ni de búsqueda).",
    params: { min: { label: "Presente en al menos N tiendas", value: 3 } } },
  { id: "keyword_missing", type: "opportunity", label: "Keyword prioritaria ausente de los títulos",
    how: "Keyword de prioridad A del repositorio que no aparece en ningún título leído de su categoría en esa tienda.",
    params: { pages: { label: "Mínimo de títulos leídos", value: 3 } } },
  { id: "traffic_conversion", type: "opportunity", label: "Mucho tráfico, poca conversión (Amazon)",
    how: "Glance views de Amazon Vendor en el periodo por encima del umbral y conversión (unidades / glance views) por debajo de " +
      "una fracción de la mediana de los ASIN con tráfico.",
    params: { views: { label: "Glance views mínimas (28 días)", value: 500 }, ratio: { label: "% de la conversión mediana", value: 50 } } },
  { id: "few_reviews", type: "opportunity", label: "Buena valoración con pocas opiniones",
    how: "Producto en stock, bien valorado y con pocas opiniones: margen para campañas de reseñas o visibilidad.",
    params: { rating: { label: "Valoración mínima", value: 4.3 }, reviews: { label: "Menos de N opiniones", value: 10 } } },
  { id: "sales_change", type: "insight", label: "Cambio fuerte de ventas (Amazon)",
    how: "Ingresos de Amazon Vendor en los últimos 28 días frente a los 28 anteriores.",
    params: { pct: { label: "Cambio mínimo %", value: 30 }, min: { label: "Ingresos mínimos (€)", value: 1000 } } },
  { id: "price_spread", type: "insight", label: "Precios muy distintos entre tiendas",
    how: "La misma variante con precios leídos en dos o más tiendas y una diferencia entre el más caro y el más barato por encima del umbral.",
    params: { pct: { label: "Diferencia mínima %", value: 15 } } },
];

export const RULE_BY_ID = Object.fromEntries(RULES.map((r) => [r.id, r]));

const MAIN_RETAILERS = RETAILER_ORDER.filter((r) => r !== "Tienda Oficial Tapo");
const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const n = (x) => (x === null || x === undefined || x === "" ? null : Number(x));
const fmt = (x, d = 0) => Number(x).toLocaleString("es-ES", { maximumFractionDigits: d, minimumFractionDigits: d });
const eur = (x) => `${fmt(x, 2)} €`;

/** Default config: every rule on, default thresholds. */
export function defaultConfig() {
  return Object.fromEntries(RULES.map((r) => [r.id, { enabled: true,
    ...Object.fromEntries(Object.entries(r.params).map(([k, p]) => [k, p.value])) }]));
}

/** Saved config merged over the defaults (unknown keys dropped, bad numbers back to default). */
export function mergeConfig(saved) {
  const cfg = defaultConfig();
  for (const r of RULES) {
    const s = saved?.[r.id];
    if (!s) continue;
    if (typeof s.enabled === "boolean") cfg[r.id].enabled = s.enabled;
    for (const k of Object.keys(r.params)) if (isNum(n(s[k]))) cfg[r.id][k] = n(s[k]);
  }
  return cfg;
}

function pageUrl(l) {
  return l.obs?.page_url || l.final_url || l.clean_url || l.original_url || null;
}

/** Source label + date of the data behind a listing finding. */
function obsSource(l) {
  const m = l.obs?.method;
  const label = m === "amazon_vendor" ? "Amazon Vendor (SP-API)" : m === "amazon_pages" ? "Ficha Amazon.es" : "Ficha de la tienda";
  return { label, at: l.obs?.data_observed_at || null };
}

function finding(rule, { product = null, retailer = null, listing = null, evidence, value = null, source, url = null }) {
  const r = RULE_BY_ID[rule];
  const key = [rule, product?.id ?? "", retailer ?? "", listing?.listing_id ?? ""].join("|");
  return { key, rule, type: r.type, label: r.label, product, retailer, listing, evidence, value, source,
    url: url ?? (listing ? pageUrl(listing) : null) };
}

/** One entry per retailer page (several variants can link the same page). */
function uniquePages(listings) {
  const seen = new Map();
  for (const l of listings) {
    const k = pageKey(l);
    if (!seen.has(k)) seen.set(k, l);
  }
  return [...seen.values()];
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};

/**
 * All findings for a catalogue. `products` = products in scope (already filtered); `cat` gives retailers and
 * Amazon data. Amazon Vendor rules only run when Vendor data is loaded.
 */
export function radarFindings(cat, products, config = defaultConfig()) {
  const on = (id) => config[id]?.enabled !== false;
  const c = (id, k) => config[id]?.[k] ?? RULE_BY_ID[id].params[k]?.value;
  const out = [];
  const listings = products.flatMap((p) => p.variants.flatMap((v) => v.listings));
  const pages = uniquePages(listings);

  if (on("no_links")) {
    for (const p of products) {
      if (p.listingCount) continue;
      out.push(finding("no_links", { product: p, evidence: `${p.variants.length} variante(s), 0 enlaces de compra`,
        source: { label: "Catálogo oficial (Dónde comprar)", at: p.extractedAt || null }, url: p.officialUrl }));
    }
  }

  for (const l of pages) {
    const o = l.obs;
    if (!o) continue;
    const src = obsSource(l);
    if (on("out_of_stock") && o.availability === "out_of_stock") {
      out.push(finding("out_of_stock", { product: l.product, retailer: l.retailer, listing: l,
        evidence: o.method === "amazon_vendor" ? "Stock 1P de Amazon = 0 unidades" : "La ficha muestra agotado", source: src }));
    }
    const pr = priceRatio(l);
    const odd = priceOutlier(l);
    if (odd && on("price_outlier")) {
      out.push(finding("price_outlier", { product: l.product, retailer: l.retailer, listing: l, value: odd.ratio * 100,
        evidence: `${eur(o.price)} frente a ${eur(odd.ref.value)} (${odd.ref.basis}): índice ${fmt(odd.ratio * 100)}`, source: src }));
    } else if (pr && !pr.excluded && on("price_above")) {
      const pct = (pr.ratio - 1) * 100;
      if (pct > c("price_above", "pct")) {
        out.push(finding("price_above", { product: l.product, retailer: l.retailer, listing: l, value: pct,
          evidence: `${eur(o.price)} frente a ${eur(pr.ref.value)} (${pr.ref.basis}): +${fmt(pct, 1)} %`, source: src }));
      }
    }
    if (on("low_rating") && isNum(o.rating) && (o.review_count ?? 0) >= c("low_rating", "reviews") && o.rating < c("low_rating", "rating")) {
      out.push(finding("low_rating", { product: l.product, retailer: l.retailer, listing: l, value: o.rating,
        evidence: `${fmt(o.rating, 1)} ★ con ${fmt(o.review_count)} opiniones`, source: src }));
    }
    if (on("few_reviews") && isAvailable(o.availability) && isNum(o.rating) && o.rating >= c("few_reviews", "rating") &&
        isNum(o.review_count) && o.review_count < c("few_reviews", "reviews")) {
      out.push(finding("few_reviews", { product: l.product, retailer: l.retailer, listing: l, value: o.review_count,
        evidence: `${fmt(o.rating, 1)} ★ con solo ${fmt(o.review_count)} opiniones, en stock`, source: src }));
    }
    if (on("content_gaps") && (o.title != null || o.image_count != null || o.description_chars != null)) {
      const gaps = [];
      if (isNum(o.image_count) && o.image_count < c("content_gaps", "images")) gaps.push(`${o.image_count} imágenes`);
      if (!o.has_aplus && isNum(o.description_chars) && o.description_chars < c("content_gaps", "chars")) gaps.push(`descripción de ${fmt(o.description_chars)} caracteres`);
      if (o.title && l.product && !listingNamesModel(l)) gaps.push("título sin el modelo");
      if (gaps.length) {
        out.push(finding("content_gaps", { product: l.product, retailer: l.retailer, listing: l, value: gaps.length,
          evidence: gaps.join(", "), source: src }));
      }
    }
    if (on("content_language") && o.title) {
      const { lang } = detectLanguage(o.title);
      if (lang && lang !== "es") {
        out.push(finding("content_language", { product: l.product, retailer: l.retailer, listing: l,
          evidence: `Título en ${LANGS[lang]}: «${o.title.slice(0, 90)}${o.title.length > 90 ? "…" : ""}»`, source: src }));
      }
    }
    if (on("buybox_lost") && l.amazon?.dataAt && ["third_party", "none"].includes(l.amazon.buybox)) {
      out.push(finding("buybox_lost", { product: l.product, retailer: l.retailer, listing: l,
        evidence: l.amazon.buybox === "none" ? "Sin Buy Box" : `Buy Box de ${l.amazon.buybox_seller || "un tercero"}`,
        source: l.amazon.source === "spapi_pricing" ? { label: "API de precios de Amazon", at: l.amazon.dataAt.toISOString() }
          : { label: "Ficha Amazon.es", at: l.amazon.data_observed_at }, url: l.amazon.page_url || pageUrl(l) }));
    }
  }

  if (on("target_missing") && cat.targets?.size) {
    for (const p of products) {
      for (const r of cat.targets.get(p.id) || []) {
        if (!cat.retailers.includes(r) || LISTED.has(cellState(p, r))) continue;
        out.push(finding("target_missing", { product: p, retailer: r, evidence: `En el surtido objetivo de ${r}, sin ficha conocida en la tienda`,
          source: { label: "Surtido objetivo + Dónde comprar", at: p.extractedAt || null } }));
      }
    }
  }

  if (on("missing_retailer")) {
    const retailers = MAIN_RETAILERS.filter((r) => cat.retailers.includes(r));
    for (const p of products) {
      const withPage = new Set(p.variants.flatMap((v) => v.listings).filter((l) => l.link_type === "product").map((l) => l.retailer));
      const present = retailers.filter((r) => withPage.has(r));
      if (present.length < c("missing_retailer", "min")) continue;
      const any = new Set(p.variants.flatMap((v) => v.listings).map((l) => l.retailer));
      for (const r of retailers) {
        if (any.has(r) || !retailerApplies(r, p) || (on("target_missing") && cat.targets?.get(p.id)?.has(r))) continue;
        out.push(finding("missing_retailer", { product: p, retailer: r, value: present.length,
          evidence: `Con ficha en ${present.length} tiendas principales (${present.join(", ")}); en ${r} no hay enlace`,
          source: { label: "Dónde comprar (enlaces)", at: p.extractedAt || null } }));
      }
    }
  }

  if (on("price_spread")) {
    for (const p of products) {
      for (const v of p.variants) {
        const priced = uniquePages(v.listings).filter((l) => isNum(l.obs?.price) && l.obs.price > 0 && !priceExclusion(l) && !priceOutlier(l));
        if (new Set(priced.map((l) => l.retailer)).size < 2) continue;
        const lo = priced.reduce((a, b) => (b.obs.price < a.obs.price ? b : a));
        const hi = priced.reduce((a, b) => (b.obs.price > a.obs.price ? b : a));
        const pct = (hi.obs.price / lo.obs.price - 1) * 100;
        if (pct < c("price_spread", "pct")) continue;
        out.push(finding("price_spread", { product: p, listing: null, value: pct,
          evidence: `${hi.retailer} ${eur(hi.obs.price)} · ${lo.retailer} ${eur(lo.obs.price)} (+${fmt(pct, 1)} %)` +
            (v.label ? ` · ${v.label}` : ""),
          source: { label: "Fichas de tienda", at: [hi.obs.data_observed_at, lo.obs.data_observed_at].filter(Boolean).sort()[0] || null } }));
      }
    }
  }

  if (on("keyword_missing") && (cat.keywords || []).length) {
    const kws = cat.keywords.filter((k) => k.priority === "A" && k.categories.length);
    const rets = MAIN_RETAILERS.filter((r) => cat.retailers.includes(r)).concat(cat.retailers.includes("Tienda Oficial Tapo") ? ["Tienda Oficial Tapo"] : []);
    for (const k of keywordHealth(kws, products, rets)) {
      for (const [r, cell] of Object.entries(k.cells)) {
        if (!cell || cell.hits > 0 || cell.pages < c("keyword_missing", "pages")) continue;
        out.push({ ...finding("keyword_missing", { retailer: r, value: k.score ?? 0,
          evidence: `«${k.keyword}» (${k.subcategory}) no aparece en ninguno de los ${cell.pages} títulos leídos`,
          source: { label: "Repositorio de keywords + títulos de fichas", at: k.importedAt } }), key: `keyword_missing|${k.keyword}|${r}` });
      }
    }
  }

  const az = cat.amazon;
  if (az && az.newest !== null && (on("traffic_conversion") || on("sales_change"))) {
    const scope = new Set(products.map((p) => p.id));
    const byAsin = new Map();
    for (const l of listings) if (l.retailer === "Amazon" && l.asin) byAsin.set(String(l.asin).toUpperCase(), l);
    const { rows, to } = asinSummary(az, { days: 28 });
    const src = { label: "Amazon Vendor (SP-API), 28 días", at: to ? to.toISOString() : null };
    const inScope = rows.map((r) => ({ r, l: byAsin.get(String(r.asin).toUpperCase()) || null }))
      .filter(({ l }) => l ? scope.has(l.product.id) : products.length === (cat.products || []).length);
    const conv = inScope.map(({ r }) => r).filter((r) => isNum(r.conversion) && (r.glanceViews ?? 0) >= c("traffic_conversion", "views"));
    const med = median(conv.map((r) => r.conversion));
    for (const { r, l } of inScope) {
      const who = l ? { product: l.product, retailer: "Amazon", listing: l } : { retailer: "Amazon" };
      const name = l ? "" : `${r.title || r.asin} (ASIN ${r.asin}, sin producto en TRI) · `;
      if (on("traffic_conversion") && med && isNum(r.conversion) && (r.glanceViews ?? 0) >= c("traffic_conversion", "views") &&
          r.conversion < med * c("traffic_conversion", "ratio") / 100) {
        out.push({ ...finding("traffic_conversion", { ...who, value: r.conversion, source: src,
          evidence: `${name}${fmt(r.glanceViews)} glance views, conversión ${fmt(r.conversion * 100, 1)} % (mediana ${fmt(med * 100, 1)} %)` }),
        key: `traffic_conversion|${r.asin}` });
      }
      if (on("sales_change") && isNum(r.revenue) && isNum(r.prevRevenue) && r.prevRevenue > 0 &&
          Math.max(r.revenue, r.prevRevenue) >= c("sales_change", "min")) {
        const pct = (r.revenue / r.prevRevenue - 1) * 100;
        if (Math.abs(pct) >= c("sales_change", "pct")) {
          out.push({ ...finding("sales_change", { ...who, value: pct, source: src,
            evidence: `${name}${eur(r.revenue)} frente a ${eur(r.prevRevenue)} (${pct > 0 ? "+" : ""}${fmt(pct, 0)} %)` }),
          key: `sales_change|${r.asin}` });
        }
      }
    }
  }
  return out;
}

const TYPE_ORDER = ["risk", "opportunity", "insight"];
const RULE_ORDER = RULES.map((r) => r.id);

/** Rules where a lower value is the more serious case (rating, number of reviews, conversion). */
const LOWEST_FIRST = new Set(["low_rating", "few_reviews", "traffic_conversion"]);
const severity = (f) => (LOWEST_FIRST.has(f.rule) ? -(f.value ?? Infinity)
  : f.rule === "price_outlier" && f.value > 0 ? Math.abs(Math.log(f.value / 100)) : Math.abs(f.value ?? 0));

/** Risks first, then opportunities, then insights; within a rule, the most serious first. */
export function sortFindings(list) {
  return [...list].sort((a, b) =>
    TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
    RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule) ||
    severity(b) - severity(a) ||
    String(a.product?.model || "").localeCompare(String(b.product?.model || ""), "es", { numeric: true }));
}
