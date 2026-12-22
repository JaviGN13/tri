// Retail scorecard: four pillars and an overall score, per product × retailer, aggregated by product,
// retailer and category. A pillar is only scored where there is real data; elsewhere it stays null
// ("sin datos") and the coverage tracker says why. Nothing is estimated or invented.
//
// Price, Trust and Content use the latest retailer page observation of each listing (listing.obs, from the
// web_observations view). Their rules are PROVISIONAL and kept here, in one place, so they are easy to tune.

import { isForeign } from "./language.js";
import { fold } from "../core/format.js";
import { visibility } from "./searchTerms.js";
import { titleHasKeyword, weightedCoverage } from "./keywords.js";

// Priority-A keywords of the repository (Supabase only), set once the catalogue is loaded. Empty = no indicator.
let KEYWORDS_A = [];
export function setScoringKeywords(keywords) {
  KEYWORDS_A = (keywords || []).filter((k) => k.priority === "A" && !k.brand && k.categories?.length);
}

// Amazon search terms (data/searchTerms.js) of the last week read. Empty = no indicator.
let SEARCH_TERMS = new Map();
export function setScoringSearch(terms) { SEARCH_TERMS = terms || new Map(); }

/** «Buscador» of a retailer: only Amazon has a source. Generic priority-A keywords of the categories in scope. */
function searchVisibility(products, retailer) {
  if (retailer !== "Amazon" || !SEARCH_TERMS.size) return { search: null, searchBase: 0 };
  const cats = new Set(products.map((p) => p.category));
  const v = visibility(KEYWORDS_A.filter((k) => k.categories.some((c) => cats.has(c))), SEARCH_TERMS);
  return { search: v.value, searchBase: v.found };
}

// The whole catalogue, set once loaded: whether a retailer has enough pages read is judged on all its pages, so a
// filter never changes which retailers have a score. Empty = judged on the products given.
let ALL_PRODUCTS = null;
export function setScoringCatalogue(products) {
  ALL_PRODUCTS = products?.length ? products : null;
}

/** Average share of the titles read that carry each generic priority-A keyword of their category, weighted by demand.
 *  null without keywords or titles. */
function keywordCoverage(pages) {
  if (!KEYWORDS_A.length) return { value: null, checked: 0 };
  const titled = pages.filter((l) => l.obs?.title && l.product?.category);
  const cells = [];
  for (const k of KEYWORDS_A) {
    const ts = titled.filter((l) => k.categories.includes(l.product.category));
    if (ts.length) cells.push([k, { pages: ts.length, hits: ts.filter((l) => titleHasKeyword(l.obs.title, k.keyword)).length }]);
  }
  return { value: weightedCoverage(cells), checked: cells.length };
}

export const PILLARS = [
  {
    id: "presence", label: "Presencia", short: "Presencia", status: "live", color: "presence",
    how: "Presencia comercial de cada producto en cada tienda: ficha de producto = 100, venga de la web oficial, de una " +
      "búsqueda web o añadida a mano; solo enlace genérico (búsqueda o categoría de la tienda) = 30; sin enlace = 0. " +
      "La calidad de los enlaces de la web oficial (Dónde comprar) se mide aparte, en el indicador WTB oficial. " +
      "La posición en el buscador de cada tienda aún no se mide.",
  },
  {
    id: "price", label: "Precio", short: "Precio", status: "partial", color: "price",
    how: "Provisional. Precio actual frente al PVPR de la misma variante: el de la Tienda Oficial Tapo o, si no hay, el que " +
      "muestran las tiendas; si nadie lo muestra, el precio de la tienda oficial. Igual o por debajo = 100; cada 1 % por " +
      "encima resta 4 puntos (25 % o más = 0). No cuentan los precios de vendedores externos (Buy Box de un tercero), los " +
      "de fichas agotadas ni los leídos hace más de 7 días. Sin PVPR ni precio oficial: sin datos.",
  },
  {
    id: "trust", label: "Reputación", short: "Reputación", status: "partial", color: "trust",
    how: "Provisional. 60 % valoración media (3★ o menos = 0, 5★ = 100) y 40 % número de opiniones " +
      "(escala logarítmica, 100 opiniones o más = 100). Ficha sin opiniones = 0. Si la tienda no muestra opiniones: sin datos. " +
      "Debajo de la nota: estrellas y valoración media de las fichas (ponderada por nº de opiniones) y total de opiniones.",
  },
  {
    id: "content", label: "Calidad de ficha", short: "Ficha", status: "partial", color: "content",
    how: "Provisional. Título con el modelo 15; imágenes 25 (6 o más = 25); descripción 20 (500+ caracteres = 20, " +
      "150+ = 10; en Amazon el A+ cuenta como descripción); especificaciones 15 (en Amazon, 5+ viñetas); vídeo 10. " +
      "Contenido de marca solo donde la tienda lo muestra: A+ 15 (Amazon; en la Tienda Oficial Tapo, la pestaña Detalles " +
      "con la página oficial) y Brand Story 10 (Amazon). Sobre 85 puntos (100 en la Tienda Tapo, 110 en Amazon) y " +
      "llevado a 0-100: las demás tiendas no pierden puntos por no tenerlo. La disponibilidad no cuenta aquí: " +
      "se mide aparte (indicador En stock).",
  },
];

/** Equal weights for now; the overall score uses only the pillars that have data. */
export const WEIGHTS = { presence: 0.25, price: 0.25, trust: 0.25, content: 0.25 };

export const PRESENCE_POINTS = { officialProduct: 100, unofficialProduct: 100, generic: 30, none: 0 };

/** Methodology version of the scores and the Índice TRI. Change it whenever points, weights or rules change. */
export const METHOD_VERSION = { id: "1.3", date: "2026-12-22",
  notes: "Precio solo frente al PVPR o el precio oficial, sin terceros, agotados ni lecturas de más de 7 días. " +
    "Un bloque puntúa en una tienda con 10 fichas o más y el 30 % de sus fichas leídas; el Índice TRI de una tienda necesita " +
    "3 bloques. Nuevo indicador Erosión de precio. Las fichas de Amazon con solo datos de Vendor no puntúan en Calidad de ficha." };

/** A block scores at a retailer only with this many pages scored and this share of its linked pages read. */
export const SAMPLE_RULES = { minPages: 10, minShare: 0.3 };
/** A retailer has an Índice TRI only with this many blocks. */
export const MIN_RETAILER_BLOCKS = 3;
/** Prices read longer ago than this do not count. */
export const PRICE_MAX_AGE_DAYS = 7;
/** Below the PVPR by more than this = eroded price. */
export const EROSION_PCT = 15;

export const PRICE_RULES = { pointsPerPctAbove: 4 };
export const TRUST_RULES = { ratingWeight: 0.6, volumeWeight: 0.4, ratingFloor: 3, fullVolume: 100 };
export const CONTENT_POINTS = { title: 15, images: 25, fullImages: 6, description: 20, descriptionFull: 500,
  descriptionMin: 150, specs: 15, video: 10, aplus: 15, brandStory: 10 };
const CONTENT_MAX = CONTENT_POINTS.title + CONTENT_POINTS.images + CONTENT_POINTS.description + CONTENT_POINTS.specs + CONTENT_POINTS.video;

/** Stock states that mean "can be bought online now". The PC reader writes "limited" for LimitedAvailability. */
export const AVAILABLE = new Set(["in_stock", "limited"]);
export const isAvailable = (a) => AVAILABLE.has(a);

/** A price more than this many times the reference (or less than its inverse) is almost always a wrong
 *  association (another variant, a pack, a third-party seller): it is kept out of scores and indexes and
 *  flagged in the Radar instead. */
export const PRICE_OUTLIER_FACTOR = 3;

/** Retailers that only sell some brands. */
const RETAILER_BRANDS = { "Tienda Oficial Tapo": ["Tapo"] };

export function retailerApplies(retailer, product) {
  const only = RETAILER_BRANDS[retailer];
  return !only || only.includes(product.brand);
}

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const isNum = (x) => typeof x === "number" && Number.isFinite(x);

function mean(values) {
  const v = values.filter((x) => x !== null && x !== undefined);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

const listingsAt = (product, retailer) =>
  product.variants.flatMap((v) => v.listings).filter((l) => l.retailer === retailer);

// ---------------------------------------------------------------- Presence

export function presenceFor(product, retailer) {
  const ls = listingsAt(product, retailer);
  if (ls.some((l) => l.origin === "official" && l.link_type === "product")) return PRESENCE_POINTS.officialProduct;
  if (ls.some((l) => l.link_type === "product")) return PRESENCE_POINTS.unofficialProduct;
  if (ls.length) return PRESENCE_POINTS.generic;
  return PRESENCE_POINTS.none;
}

// ---------------------------------------------------------------- Price

const median = (xs) => {
  const v = [...xs].sort((a, b) => a - b);
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};

/** Listings that sell the same item as a variant: its own and those of its retail remodel (TC70 = C200, see
 *  config/model_equivalences.csv) with the same pack size. Only when that match is unambiguous. */
function sameItemListings(variant) {
  const all = variant.listings[0]?.product?.variants || [];
  const twins = all.filter((v) => v !== variant && v.packSize === variant.packSize && Boolean(v.retailModel) !== Boolean(variant.retailModel));
  const originals = all.filter((v) => !v.retailModel && v.packSize === variant.packSize);
  return originals.length === 1 ? [variant, ...twins].flatMap((v) => v.listings) : variant.listings;
}

/** Reference price of a variant: PVPR (the official store's, else the median of the PVPRs shown), else the official
 *  store's price. null without either: a price elsewhere is not a target. */
export function referencePrice(variant, excludeListing = null) {
  const obs = sameItemListings(variant).map((l) => [l, l.obs]).filter(([, o]) => o && isNum(o.price));
  const officialPvpr = obs.filter(([l]) => l.is_official_store).map(([, o]) => o.recommended_price).filter(isNum);
  if (officialPvpr.length) return { value: Math.max(...officialPvpr), basis: "PVPR de la tienda oficial" };
  const pvpr = obs.map(([, o]) => o.recommended_price).filter(isNum);
  if (pvpr.length) return { value: median(pvpr), basis: pvpr.length > 1 ? "PVPR (mediana de las tiendas)" : "PVPR" };
  const official = obs.filter(([l]) => l.is_official_store).map(([, o]) => (isNum(o.regular_price) ? o.regular_price : o.price));
  if (official.length && !(excludeListing && excludeListing.is_official_store)) {
    return { value: Math.max(...official), basis: "precio de la tienda oficial" };
  }
  return null;
}

/** Why a price does not count in the score and the indicators: null when it counts. */
export function priceExclusion(listing, now = Date.now()) {
  const o = listing.obs;
  if (listing.amazon?.buybox === "third_party") return "third_party";
  if (o.availability === "out_of_stock" || o.availability === "not_listed") return "out_of_stock";
  const at = Date.parse(String(o.data_observed_at || "").replace(" ", "T"));
  return now - at > PRICE_MAX_AGE_DAYS * 86400000 ? "stale" : null;
}

const ratioTo = (listing, ref) => {
  if (!ref || !(ref.value > 0)) return null;
  const ratio = listing.obs.price / ref.value;
  return { ratio, ref, outlier: ratio > PRICE_OUTLIER_FACTOR || ratio < 1 / PRICE_OUTLIER_FACTOR };
};

/** Price / reference of one listing: { ratio, ref, outlier, excluded }, or null without price or reference. */
export function priceRatio(listing) {
  if (!isNum(listing.obs?.price) || !listing.variant) return null;
  const r = ratioTo(listing, referencePrice(listing.variant, listing));
  return r && { ...r, excluded: priceExclusion(listing) };
}

/** A price so far from the others that the link is probably another item: { ratio, ref } or null. Without PVPR or
 *  official price it is compared with the lowest price at another retailer, only for this check. */
export function priceOutlier(listing) {
  if (!isNum(listing.obs?.price) || !listing.variant) return null;
  let r = priceRatio(listing);
  if (!r) {
    const others = sameItemListings(listing.variant).filter((l) => l.retailer !== listing.retailer && isNum(l.obs?.price)).map((l) => l.obs.price);
    r = others.length ? ratioTo(listing, { value: Math.min(...others), basis: "precio más bajo en otra tienda" }) : null;
  }
  return r?.outlier ? r : null;
}

export function priceScore(listing) {
  const r = priceRatio(listing);
  if (!r || r.outlier || r.excluded) return null;
  const pctAbove = (r.ratio - 1) * 100;
  return pctAbove <= 0 ? 100 : clamp(100 - pctAbove * PRICE_RULES.pointsPerPctAbove, 0, 100);
}

// ---------------------------------------------------------------- Trust

export function trustScore(listing) {
  const o = listing.obs;
  if (!o || !isNum(o.review_count)) return null;
  if (o.review_count === 0) return 0;
  if (!isNum(o.rating)) return null;   // reviews seen but the average was not read: unknown, not bad
  const r = clamp((o.rating - TRUST_RULES.ratingFloor) / (5 - TRUST_RULES.ratingFloor));
  const vol = clamp(Math.log10(1 + o.review_count) / Math.log10(1 + TRUST_RULES.fullVolume));
  return 100 * (TRUST_RULES.ratingWeight * r + TRUST_RULES.volumeWeight * vol);
}

/** Identity of a retailer page: its product id at that retailer (ASIN, SKU…), or its URL when the id is unknown.
 *  The same page can be linked with different URLs or from several variants. */
export function pageKey(l) {
  const id = l.asin ? String(l.asin).toUpperCase() : l.retailer_product_id;
  return `${l.retailer}|${id || l.obs?.page_url || l.final_url || l.clean_url || l.listing_id}`;
}

/**
 * Star rating shown next to the Trust score, like Amazon or MediaMarkt: average rating (weighted by number of
 * reviews) and total reviews over the given listings. A page linked from several variants counts once.
 * null when no listing shows reviews.
 */
export function reviewStats(listings) {
  const pages = new Map();
  for (const l of listings) {
    const o = l.obs;
    if (o && isNum(o.review_count)) pages.set(pageKey(l), o);
  }
  if (!pages.size) return null;
  let count = 0, rated = 0, sum = 0;
  for (const o of pages.values()) {
    count += o.review_count;
    if (o.review_count > 0 && isNum(o.rating)) { rated += o.review_count; sum += o.rating * o.review_count; }
  }
  return { rating: rated ? sum / rated : null, count };
}

// ---------------------------------------------------------------- Content

/**
 * The retailer's title names the model: its code (C230, BE65, WPA4220…) as a whole word, plus the words that tell it
 * apart (Pro, Plus, Outdoor…). Brand and family words before the code ("Tapo", "Archer", "TL-") and "Kit" are optional.
 * `aliases`: other names of the same product (retail remodels: TC70 = C200).
 */
export function titleHasModel(title, model, aliases = []) {
  if (!title || !model) return false;
  const t = fold(title);
  return [model, ...aliases].some((m) => {
    const all = fold(m).split(/[^a-z0-9]+/).filter(Boolean);
    const code = all.findIndex((w) => /\d/.test(w));
    const parts = (code < 0 ? all : all.slice(code)).filter((w) => w !== "kit");
    return parts.length > 0 && parts.every((w) => (/\d/.test(w)
      ? new RegExp(`(?<![a-z0-9])(?:tl)?${[...w].join("[\\s-]?")}(?:kit)?(?![a-z0-9])`)
      : new RegExp(`(?<![a-z])${w}(?![a-z])`)).test(t));
  });
}

/** titleHasModel for a listing, with the model names of its product. */
export const listingNamesModel = (l) => titleHasModel(l.obs?.title, l.product?.model, l.product?.aliases);

export function contentScore(listing) {
  const o = listing.obs;
  if (!o || (o.title == null && o.image_count == null && o.description_chars == null)) return null;
  // Vendor catalogue data is not the page: without a page read there is nothing to judge.
  if (o.content_from === "amazon_vendor" && o.description_chars == null && o.has_aplus == null) return null;
  const P = CONTENT_POINTS;
  let s = 0;
  if (listingNamesModel(listing) && !isForeign(o.title)) s += P.title;   // title in another language: no points
  if (isNum(o.image_count)) s += P.images * clamp(o.image_count / P.fullImages);
  if (o.has_aplus || isNum(o.description_chars)) s += hasFullDescription(o) ? P.description : o.description_chars >= P.descriptionMin ? P.description / 2 : 0;
  if (o.has_specs || (listing.retailer === "Amazon" && (o.bullet_count ?? 0) >= 5)) s += P.specs;
  // Brand content counts only where the retailer can show it, so other retailers are not penalised.
  // Video likewise: a page whose video could not be told apart from "no video" (null) is not penalised.
  let max = CONTENT_MAX;
  const video = videoOf(listing);
  if (video == null) max -= P.video;
  else if (video) s += P.video;
  const aplus = aplusOf(listing), story = brandStoryOf(listing);
  if (aplus != null) { max += P.aplus; if (aplus) s += P.aplus; }
  if (story != null) { max += P.brandStory; if (story) s += P.brandStory; }
  return (100 * s) / max;
}

const LISTING_SCORERS = { price: priceScore, trust: trustScore, content: contentScore };

/** Pillar value of one product at one retailer: mean over its listings there that have data. */
function dataPillarFor(product, retailer, pillar) {
  return mean(listingsAt(product, retailer).map(LISTING_SCORERS[pillar]));
}

// ---------------------------------------------------------------- Aggregation

export function overall(scores) {
  const live = PILLARS.filter((p) => scores[p.id] !== null && scores[p.id] !== undefined);
  if (!live.length) return { value: null, basis: 0 };
  const w = live.reduce((s, p) => s + WEIGHTS[p.id], 0);
  return { value: live.reduce((s, p) => s + scores[p.id] * WEIGHTS[p.id], 0) / w, basis: live.length };
}

/** Scores plus the Índice TRI. At one retailer (`minBlocks`) the index needs enough blocks to be comparable. */
function card(values, minBlocks = 1) {
  const scores = { presence: null, price: null, trust: null, content: null, ...values };
  const o = overall(scores);
  return { ...scores, overall: o.basis >= minBlocks ? o.value : null, basis: o.basis };
}

const DATA_PILLARS = ["price", "trust", "content"];

/** Whether the block was read on a page. A price that counts but has no PVPR to compare with was read all the same. */
const BLOCK_READ = {
  price: (l) => isNum(l.obs?.price) && !priceExclusion(l),
  trust: (l) => trustScore(l) !== null,
  content: (l) => contentScore(l) !== null,
};

/**
 * Sample behind each data block at a retailer, over the whole catalogue: pages linked, read and scored, and whether
 * they are enough to speak for the retailer (SAMPLE_RULES).
 */
export function retailerSample(products, retailer) {
  const pages = pagesOf((ALL_PRODUCTS || products).filter((p) => retailerApplies(retailer, p)).flatMap((p) => listingsAt(p, retailer))
    .filter((l) => l.link_type === "product"));
  return Object.fromEntries(DATA_PILLARS.map((k) => {
    const scored = pages.filter((l) => LISTING_SCORERS[k](l) !== null).length;
    const read = pages.filter(BLOCK_READ[k]).length;
    return [k, { linked: pages.length, read, scored,
      enough: scored >= SAMPLE_RULES.minPages && read >= SAMPLE_RULES.minShare * pages.length }];
  }));
}

/** Card of an aggregate at one retailer: blocks without enough sample stay without a score. */
function retailerCard(values, sample) {
  const kept = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, sample[k] && !sample[k].enough ? null : v]));
  return { ...card(kept, MIN_RETAILER_BLOCKS), sample };
}

function cellsFor(product, retailer) {
  return {
    presence: presenceFor(product, retailer),
    ...Object.fromEntries(DATA_PILLARS.map((k) => [k, dataPillarFor(product, retailer, k)])),
  };
}

/** Listings of a product at the retailers that apply to it (or only at `retailer`). */
function scopeListings(product, retailers, retailer = "") {
  return (retailer ? [retailer] : retailers).filter((r) => retailerApplies(r, product)).flatMap((r) => listingsAt(product, r));
}

/** Scores of one product, optionally restricted to one retailer. */
export function productScore(product, retailers, retailer = "") {
  const rs = (retailer ? [retailer] : retailers).filter((r) => retailerApplies(r, product));
  if (!rs.length) return { ...card({}), reviews: null, m: indicators([], []) };
  const cells = rs.map((r) => cellsFor(product, r));
  return { ...card(Object.fromEntries(["presence", ...DATA_PILLARS].map((k) => [k, mean(cells.map((c) => c[k]))])), retailer ? MIN_RETAILER_BLOCKS : 1),
    reviews: reviewStats(rs.flatMap((r) => listingsAt(product, r))), m: productIndicators(product, retailers, retailer) };
}

/** One row per retailer, over the given products. `withData` counts products with a value per pillar. */
export function retailerScores(products, retailers) {
  return retailers.map((r) => {
    const ps = products.filter((p) => retailerApplies(r, p));
    const cells = ps.map((p) => cellsFor(p, r));
    const values = cells.map((c) => c.presence);
    return {
      retailer: r,
      products: ps.length,
      listed: values.filter((v) => v > 0).length,
      direct: values.filter((v) => v >= PRESENCE_POINTS.unofficialProduct).length,
      withData: Object.fromEntries(DATA_PILLARS.map((k) => [k, cells.filter((c) => c[k] !== null).length])),
      reviews: reviewStats(ps.flatMap((p) => listingsAt(p, r))),
      m: retailerIndicators(products, r),
      ...retailerCard(Object.fromEntries(["presence", ...DATA_PILLARS].map((k) => [k, mean(cells.map((c) => c[k]))])), retailerSample(products, r)),
    };
  });
}

function aggregate(per, sample) {
  const values = Object.fromEntries(["presence", ...DATA_PILLARS].map((k) => [k, mean(per.map((s) => s[k]))]));
  return sample ? retailerCard(values, sample) : card(values);
}

/** One row per category, over the given products and retailers. */
export function categoryScores(products, retailers, retailer = "") {
  const groups = new Map();
  for (const p of products) {
    const key = `${p.section || ""}\u0000${p.category || "Sin categoría"}`;
    if (!groups.has(key)) groups.set(key, { section: p.section, category: p.category || "Sin categoría", products: [] });
    groups.get(key).products.push(p);
  }
  const sample = retailer && retailerSample(products, retailer);
  return [...groups.values()].map((g) => {
    const per = g.products.map((p) => productScore(p, retailers, retailer));
    return { ...g, count: g.products.length,
      ...aggregate(per, sample),
      reviews: reviewStats(g.products.flatMap((p) => scopeListings(p, retailers, retailer))),
      m: groupIndicators(g.products, retailers, retailer) };
  });
}

export function summaryScores(products, retailers, retailer = "") {
  const per = products.map((p) => productScore(p, retailers, retailer));
  return { ...aggregate(per, retailer && retailerSample(products, retailer)),
    reviews: reviewStats(products.flatMap((p) => scopeListings(p, retailers, retailer))),
    m: groupIndicators(products, retailers, retailer) };
}

// ---------------------------------------------------------------- Indicators (detail under each block)
//
// Each block shows its 0-100 score plus a few indicators measured on the same pages. Indicators are facts
// (percentages, counts, an index), not extra points: the block scores above are unchanged by them.

/** Featured offer ("Buy Box") counts as held when Amazon itself or the official TP-Link store has it. */
const BUYBOX_HELD = new Set(["amazon", "brand"]);

export const INDICATORS = {
  assortment: { block: "presence", label: "Surtido", unit: "pct",
    how: "Parte de los pares producto × tienda que tienen ficha de producto (no solo un enlace genérico)." },
  wtb: { block: "presence", label: "WTB oficial", unit: "pct",
    how: "Enlaces de compra de la web oficial (Dónde comprar) que llevan a la ficha del producto y no a una búsqueda o " +
      "categoría de la tienda. Mide la calidad del Dónde comprar, no la presencia en la tienda." },
  search: { block: "presence", label: "Buscador", unit: "pct", pending: true, retailers: ["Amazon"],
    how: "Solo Amazon: keywords genéricas de prioridad A en las que uno de nuestros productos está entre los 3 con más clics, con más " +
      "peso para las más buscadas. Fuente: Brand Analytics, última semana leída. No entra en la nota. Las demás tiendas no tienen fuente. Detalle en Salud de keywords." },
  priceIndex: { block: "price", label: "Índice precio", unit: "index",
    how: "Precio actual / precio de referencia × 100 (PVPR o, si nadie lo muestra, precio de la tienda oficial). " +
      "100 = en referencia; menos de 100 = más barato; más de 100 = más caro. No cuentan vendedores externos, fichas agotadas " +
      "ni lecturas de más de 7 días. Las fichas con un precio más de 3 veces " +
      "por encima o por debajo de la referencia no cuentan (casi siempre son otra variante, un pack o un vendedor externo): " +
      "el Radar las marca para revisar." },
  erosion: { block: "price", label: "Erosión", unit: "pct", lowerIsBetter: true,
    how: "Fichas con el precio más de un 15 % por debajo del PVPR, sobre las que tienen PVPR para comparar. Cuanto más alto, " +
      "más se está rompiendo el precio recomendado. No resta puntos: la nota de precio solo baja por encima del PVPR." },
  buybox: { block: "price", label: "Buy Box", unit: "pct",
    how: "Fichas de Amazon.es leídas en las que la oferta destacada (Buy Box) la tiene Amazon o la tienda oficial " +
      "de la marca, y no un tercero. Solo Amazon muestra Buy Box. Fuente: API de precios de Amazon (cada 6 horas) o lectura de la ficha." },
  rating: { block: "trust", label: "Valoración", unit: "stars",
    how: "Media de estrellas de las fichas, ponderada por número de opiniones." },
  reviews: { block: "trust", label: "Opiniones", unit: "count",
    how: "Total de opiniones en las fichas leídas (una ficha enlazada desde varias variantes cuenta una vez)." },
  images: { block: "content", label: "Imágenes", unit: "avg",
    how: "Media de imágenes por ficha. 6 o más es una galería completa." },
  video: { block: "content", label: "Vídeo", unit: "pct", how: "Fichas leídas que tienen vídeo. " +
    "MediaMarkt no cuenta: su lectura solo detecta el vídeo cuando lo ve y no puede confirmar que falte, así que el % saldría siempre 100 %." },
  aplus: { block: "content", label: "A+", unit: "pct", retailers: ["Amazon", "Tienda Oficial Tapo"],
    how: "Fichas leídas con contenido de marca enriquecido: A+ en Amazon.es (módulos bajo la descripción) y, en la " +
      "Tienda Oficial Tapo, la pestaña Detalles con la página oficial del producto. No aplica a las demás tiendas." },
  brandStory: { block: "content", label: "Brand Story", unit: "pct", retailers: ["Amazon"],
    how: "Fichas de Amazon.es leídas que tienen Brand Story (el carrusel «De la marca»). Solo aplica a Amazon." },
  keywords: { block: "content", label: "Keywords", unit: "pct",
    how: "Porcentaje medio de títulos leídos que llevan cada keyword genérica de prioridad A de su categoría, con más peso para las " +
      "más buscadas. Las de marca no cuentan. No entra en la nota. Detalle en Salud de keywords." },
  complete: { block: "content", label: "Ficha completa", unit: "pct",
    how: "Fichas con todo lo básico: modelo en el título, 6+ imágenes, descripción de 500+ caracteres (en Amazon vale el contenido A+) y especificaciones (o 5+ viñetas en Amazon)." },
  stock: { block: "presence", label: "En stock", unit: "pct", how: "Fichas leídas que muestran el producto disponible para comprar " +
    "(también con disponibilidad limitada). En Amazon, mientras no haya lectura de la ficha, " +
    "se usa el stock propio de Amazon (1P) del último informe de inventario Vendor." },
};

export const INDICATOR_IDS = Object.keys(INDICATORS);
/** Indicators of a block. With `retailer`, those that do not apply to that retailer (A+, Brand Story) are left out. */
export const indicatorsOf = (block, retailer = "") => INDICATOR_IDS.filter((k) => INDICATORS[k].block === block &&
  (!retailer || indicatorApplies(k, retailer)));
export const indicatorApplies = (id, retailer) => !INDICATORS[id].retailers || INDICATORS[id].retailers.includes(retailer);

const extraOf = (o) => { try { return typeof o.extra === "string" ? JSON.parse(o.extra) : o.extra || {}; } catch { return {}; } };

/** Brand-enriched content: Amazon A+, or the official product page embedded in the Tapo store ("Detalles").
 *  null where it does not apply (other retailers) or was not read. */
export function aplusOf(l) {
  const o = l.obs;
  if (!o) return null;
  if (l.retailer === "Amazon") return o.has_aplus ?? null;
  // The Tapo store page read keeps its extras (sku, tags…); no extras = the page was not read.
  if (l.retailer === "Tienda Oficial Tapo") return o.extra != null && HAS_CONTENT(o) ? Boolean(extraOf(o).official_details_embedded) : null;
  return null;
}
/**
 * Retailers whose page reading only ever records "has video" (seen) and never "no video": MediaMarkt's gallery can
 * show a video the PC monitor does not detect, so not seeing one is unknown. A share over those readings would
 * always be 100 %, so they are left out of the Vídeo indicator and of the content score.
 */
export const VIDEO_YES_ONLY = new Set(["MediaMarkt"]);
/** Video on the page: true / false, or null where it was not read or the reading cannot say "no". */
export const videoOf = (l) => (l.obs?.has_video == null || VIDEO_YES_ONLY.has(l.retailer) ? null : Boolean(l.obs.has_video));
const brandStoryOf = (l) => (l.retailer === "Amazon" ? l.obs?.has_brand_story ?? null : null);

const share = (items, test) => (items.length ? items.filter(test).length / items.length : null);

/** One entry per retailer page (a page linked from several variants counts once). */
function pagesOf(listings) {
  const pages = new Map();
  for (const l of listings) pages.set(pageKey(l), l);
  return [...pages.values()];
}

/** Full description: 500+ characters, or Amazon A+ content (brand pages with A+ usually leave the plain
 *  "Descripción del producto" block empty, because the A+ modules take its place). */
const hasFullDescription = (o) => Boolean(o.has_aplus) || (o.description_chars ?? 0) >= CONTENT_POINTS.descriptionFull;

export function isCompletePage(l) {
  const o = l.obs;
  if (!o) return false;
  return listingNamesModel(l) && !isForeign(o.title) && (o.image_count ?? 0) >= CONTENT_POINTS.fullImages &&
    hasFullDescription(o) && Boolean(o.has_specs || (o.bullet_count ?? 0) >= 5);
}

/**
 * Indicators over a scope: `presence` = presence points of each product × retailer pair in scope,
 * `listings` = the listings in scope. Every value is null when nothing in scope has the data.
 */
export function indicators(presence, listings) {
  const pages = pagesOf(listings);
  const content = pages.filter((l) => HAS_CONTENT(l.obs));
  const ratios = pages.map(priceRatio).filter(Boolean);
  const valid = ratios.filter((r) => !r.outlier && !r.excluded);
  const priced = valid.map((r) => r.ratio * 100);
  const withPvpr = valid.filter((r) => r.ref.basis.startsWith("PVPR"));
  const amazon = pages.filter((l) => l.amazon?.dataAt);
  const stocked = pages.filter((l) => l.obs?.availability && l.obs.availability !== "unknown");
  const reviews = reviewStats(listings);
  const kw = keywordCoverage(pages);
  const imgs = content.map((l) => l.obs.image_count).filter(isNum);
  return {
    assortment: share(presence, (v) => v >= PRESENCE_POINTS.unofficialProduct),
    wtb: share(listings.filter((l) => l.origin === "official"), (l) => l.link_type === "product"),
    search: null,
    priceIndex: mean(priced),
    priceIndexBase: priced.length,
    priceOutliers: pages.filter(priceOutlier).length,
    erosion: share(withPvpr, (r) => r.ratio < 1 - EROSION_PCT / 100),
    erosionBase: withPvpr.length,
    buybox: share(amazon, (l) => BUYBOX_HELD.has(l.amazon.buybox)),
    buyboxBase: amazon.length,
    rating: reviews?.count ? reviews.rating : null,
    reviews: reviews ? reviews.count : null,
    images: mean(imgs),
    video: share(content.filter((l) => videoOf(l) != null), videoOf),
    aplus: share(content.filter((l) => aplusOf(l) != null), aplusOf),
    brandStory: share(content.filter((l) => brandStoryOf(l) != null), brandStoryOf),
    // Vendor catalog data has no description: those pages can't be judged complete or incomplete.
    complete: share(content.filter((l) => l.obs.content_from !== "amazon_vendor" || l.obs.description_chars != null), isCompletePage),
    stock: share(stocked, (l) => isAvailable(l.obs.availability)),
    pages: content.length,
    keywords: kw.value,
    keywordsBase: kw.checked,
  };
}

const HAS_CONTENT = (o) => o != null && (o.title != null || o.image_count != null || o.description_chars != null);

/** Indicators of one product (optionally at one retailer). */
export function productIndicators(product, retailers, retailer = "") {
  const rs = (retailer ? [retailer] : retailers).filter((r) => retailerApplies(r, product));
  return indicators(rs.map((r) => presenceFor(product, r)), rs.flatMap((r) => listingsAt(product, r)));
}

/** Indicators of one retailer over the given products. */
export function retailerIndicators(products, retailer) {
  const ps = products.filter((p) => retailerApplies(retailer, p));
  return { ...indicators(ps.map((p) => presenceFor(p, retailer)), ps.flatMap((p) => listingsAt(p, retailer))), ...searchVisibility(ps, retailer) };
}

/** Indicators over many products (category rows, summary). */
export function groupIndicators(products, retailers, retailer = "") {
  const rs = retailer ? [retailer] : retailers;
  const presence = products.flatMap((p) => rs.filter((r) => retailerApplies(r, p)).map((r) => presenceFor(p, r)));
  return { ...indicators(presence, products.flatMap((p) => scopeListings(p, retailers, retailer))), ...searchVisibility(products, retailer) };
}
