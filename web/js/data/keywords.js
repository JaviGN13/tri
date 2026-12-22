// Keyword health: are the keywords of the keyword repository (table `keywords`, imported from J's Excel) present in
// the titles of our product pages at each retailer? Pure functions (no DOM) so they can be tested with node.
//
// A keyword is checked against the titles of products in the TRI categories that match its subcategory
// (SUBCATEGORY_MAP). A title "contains" a keyword when every meaningful word of the keyword is in the title
// (accents, case, "Wi-Fi"/"WiFi", "TP-Link"/"TP Link" and simple plurals ignored). Competitor and compatibility
// keywords are not expected in our titles and are left out.

import { fold } from "../core/format.js";

/** Keyword repository subcategory → TRI product categories (from the official site). Missing = not checked. */
export const SUBCATEGORY_MAP = {
  "Routers WiFi": ["Routers"],
  "Routers 4G/5G": ["Routers 5G/4G"],
  "Routers VPN": ["Routers"],
  "Wi-Fi Mesh (Deco)": ["Deco Wi-Fi Mesh IA", "Wi-Fi Mesh Halo"],
  "EasyMesh": ["Routers", "Extensión de Red", "Repetidores y Amplificador Wi-Fi"],
  "Repetidores y extensores": ["Extensión de Red", "Repetidores y Amplificador Wi-Fi"],
  "PLC / Powerline": ["Extensión de Red", "Adaptadores Powerline"],
  "Puntos de acceso": ["Extensión de Red"],
  "Wi-Fi portátil / MiFi": ["Wi-Fi Portátil"],
  "Switches": ["Switches"],
  "Adaptadores Wi-Fi USB y antenas": ["Adaptadores"],
  "Adaptadores PCIe": ["Adaptadores"],
  "Adaptadores USB-Ethernet": ["Adaptadores"],
  "Adaptadores Bluetooth": ["Adaptadores"],
  "Accesorios (Hub USB-C)": ["Accesorios"],
  "Cámaras de vigilancia": ["Cámara de Vigilancia", "Cámaras Inteligentes"],
  "Timbres con vídeo": ["Timbres con Video"],
  "Iluminación inteligente": ["Iluminación Inteligente"],
  "Enchufes inteligentes": ["Enchufe Inteligente"],
  "Interruptores y botones": ["Interruptores y Botones"],
  "Sensores inteligentes": ["Sensores Inteligentes"],
  "Hub inteligente": ["Hub Inteligente"],
  "Robot aspirador": ["Robot Aspirador"],
};

/** Keyword types that are not expected in our own titles. */
const SKIP_TYPES = new Set(["Competidor", "Compatibilidad / plataforma"]);
const STOP = new Set(["de", "del", "la", "el", "los", "las", "para", "con", "y", "en", "a", "por", "sin", "un", "una", "o"]);

/** Words of a text, normalised for matching. */
export function words(text) {
  const t = fold(text || "")
    .replace(/wi[\s-]?fi/g, "wifi")
    .replace(/tp[\s-]?link/g, "tplink")
    .replace(/(\d)\s+(k|tb|gb|mbps|gbps)\b/g, "$1$2");
  return t.split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
}

/** Forms a word can share with its plural: "enchufes" -> enchufes, enchufe, enchuf ("enchufe" is one of them). */
const forms = (w) => [w, ...(w.length > 3 && w.endsWith("s") ? [w.slice(0, -1)] : []),
  ...(w.length > 4 && w.endsWith("es") ? [w.slice(0, -2)] : [])];

/** Every meaningful word of the keyword appears in the title (simple plurals ignored). */
export function titleHasKeyword(title, keyword) {
  const kw = words(keyword);
  if (!kw.length || !title) return false;
  const have = new Set(words(title).flatMap(forms));
  return kw.every((w) => forms(w).some((f) => have.has(f)));
}

/** Words of our own brands and ranges. Keywords with one of them are nearly always in our titles, so they are kept
 *  apart: mixed with the generic ones they would hide what is missing. */
const BRAND_WORDS = new Set(["tplink", "tapo", "mercusys", "kasa", "deco", "archer"]);
export const isBrandKeyword = (keyword) => words(keyword).some((w) => BRAND_WORDS.has(w));

/** Weight of a keyword: its demand score; 1 (the least) when the repository has none. */
const weight = (k) => (k.score > 0 ? k.score : 1);

/** Average share of titles that carry each keyword, weighted by demand. cells = [[keyword, { pages, hits }]…]. */
export function weightedCoverage(cells) {
  let sum = 0, total = 0;
  for (const [k, c] of cells) {
    if (!c?.pages) continue;
    sum += weight(k) * (c.hits / c.pages);
    total += weight(k);
  }
  return total ? sum / total : null;
}

export function normaliseKeywords(rows) {
  return (rows || []).filter((r) => r.active !== false && r.keyword).map((r) => ({
    keyword: r.keyword, category: r.category ?? null, subcategory: r.subcategory ?? null, intent: r.intent ?? null,
    type: r.keyword_type ?? null, priority: r.priority ?? null, score: r.demand_score != null ? Number(r.demand_score) : null,
    use: r.recommended_use ?? null, brand: isBrandKeyword(r.keyword), importedAt: r.imported_at ?? null,
    categories: SUBCATEGORY_MAP[r.subcategory] || [],
  })).filter((k) => !SKIP_TYPES.has(k.type));
}

/** One title per retailer page (several variants can link the same page). */
function titlesByRetailer(products) {
  const out = new Map();
  for (const p of products) {
    for (const l of p.variants.flatMap((v) => v.listings)) {
      const t = l.obs?.title;
      if (!t) continue;
      if (!out.has(l.retailer)) out.set(l.retailer, new Map());
      out.get(l.retailer).set(l.asin || l.retailer_product_id || l.obs.page_url || l.clean_url || l.listing_id, { title: t, product: p, listing: l });
    }
  }
  return new Map([...out].map(([r, m]) => [r, [...m.values()]]));
}

/**
 * Health of each keyword: for each retailer, how many of the titles read for products in the keyword's categories
 * contain it. `pages` = titles checked, `hits` = titles that contain it; `null` cell = no title read there.
 */
export function keywordHealth(keywords, products, retailers) {
  const rows = [];
  const byCat = new Map();
  for (const k of keywords) {
    if (!k.categories.length) { rows.push({ ...k, cells: {}, pages: 0, hits: 0, mapped: false }); continue; }
    const key = k.categories.join("|");
    if (!byCat.has(key)) {
      const set = new Set(k.categories);
      byCat.set(key, titlesByRetailer(products.filter((p) => set.has(p.category))));
    }
    const titles = byCat.get(key);
    const cells = {};
    let pages = 0, hits = 0;
    for (const r of retailers) {
      const ts = titles.get(r) || [];
      if (!ts.length) { cells[r] = null; continue; }
      const h = ts.filter((t) => titleHasKeyword(t.title, k.keyword)).length;
      cells[r] = { pages: ts.length, hits: h };
      pages += ts.length;
      hits += h;
    }
    rows.push({ ...k, cells, pages, hits, mapped: true });
  }
  return rows;
}

/**
 * Summary: per retailer and overall, the demand-weighted share of titles that carry the generic keywords (`generic`)
 * and our brand keywords (`brand`), and how many keywords are in no title at all (`missing`).
 */
export function healthSummary(rows, retailers) {
  const checked = rows.filter((r) => r.pages > 0);
  const of = (cellOf) => {
    const cells = checked.map((r) => [r, cellOf(r)]).filter(([, c]) => c);
    return { keywords: cells.length, missing: cells.filter(([, c]) => !c.hits).length,
      generic: weightedCoverage(cells.filter(([k]) => !k.brand)), brand: weightedCoverage(cells.filter(([k]) => k.brand)) };
  };
  return { ...of((r) => r), keywords: rows.length, checked: checked.length, per: Object.fromEntries(retailers.map((ret) => [ret, of((r) => r.cells[ret])])) };
}
