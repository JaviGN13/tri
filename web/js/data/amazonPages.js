// Amazon.es product pages (module amazon_pages): what each ASIN's public page showed at the last read.
// Pure functions (no DOM) so they can be tested with node.

import { parseDate } from "../core/format.js";
import { LANGS } from "./language.js";
import { CONTENT_POINTS } from "./scoring.js";

/** Who holds the featured offer ("Buy Box"). */
export const BUYBOX_ES = {
  amazon: { label: "Amazon", tone: "ok" },
  brand: { label: "Tienda oficial TP-Link", tone: "ok" },
  third_party: { label: "Tercero", tone: "warn" },
  none: { label: "Sin Buy Box", tone: "bad" },
  unread: { label: "Sin leer", tone: "neutral" },
};

export const STOCK_ES = {
  in_stock: { label: "En stock", tone: "ok" },
  limited: { label: "Pocas unidades", tone: "warn" },
  preorder: { label: "Reserva", tone: "neutral" },
  out_of_stock: { label: "Agotado", tone: "bad" },
  other: { label: "Otro", tone: "neutral" },
};

export const READ_ES = {
  ok: { label: "Leída", tone: "ok" },
  captcha: { label: "Captcha (pendiente)", tone: "warn" },
  not_found: { label: "Ficha no existe", tone: "bad" },
  error: { label: "Error de lectura", tone: "bad" },
};

const BRAND_STORE = /tp-?link|tapo|mercusys/i;

/** Official brand stores on Amazon.es by seller id (same list as BRAND_SELLERS in amazon_vendor/pricing.py). */
export const BRAND_SELLERS = { A3PETVL2VD28UK: "TP-Link España Oficial" };

export function buyboxOf(p) {
  if (!p.data_observed_at) return "unread";
  if (!p.has_buybox) return "none";
  if (p.sold_by_amazon) return "amazon";
  if (BRAND_STORE.test(p.buybox_seller || "")) return "brand";
  return "third_party";
}

/** Content checks: what a complete Amazon page should have. Thresholds are TRI defaults, not Amazon rules. */
export const CONTENT_RULES = { images: CONTENT_POINTS.fullImages, bullets: 5 };

/** Content blocks whose language is checked (tri/modules/amazon_pages/content_lang.py). */
export const LANG_SECTIONS = { aplus: "A+", brand_story: "Brand Story", images: "Imágenes" };

/** Language of one block: { verdict, label, tone, checked, total, imagesRead, imagesTotal, foreign } or null when the
 *  block was not on the page or not checked yet. verdict: es | <lang> | mixed | unknown. */
export function langOf(p, section) {
  const v = p[`${section}_lang`];
  if (!v) return null;
  const foreign = json(p[`${section}_lang_foreign`]) || [];
  const others = [...new Set(foreign.map((f) => LANGS[f.lang] || f.lang))];
  const label = v === "es" ? "Español" : v === "unknown" ? "Sin verificar"
    : v === "mixed" ? `Mezcla: español y ${others.join(", ") || "otro idioma"}` : (LANGS[v] || v).replace(/^./, (c) => c.toUpperCase());
  return { verdict: v, label, tone: v === "es" ? "ok" : v === "unknown" ? "neutral" : "bad",
    checked: p[`${section}_lang_checked`] ?? 0, total: p[`${section}_lang_total`] ?? 0,
    imagesRead: p[`${section}_images_read`] ?? 0, imagesTotal: p[`${section}_images_total`] ?? 0, foreign };
}

/** "A+ en inglés", "Imágenes en español y italiano"… for every block with content in another language. */
export function langIssues(p) {
  const out = [];
  for (const [k, name] of Object.entries(LANG_SECTIONS)) {
    const l = langOf(p, k);
    if (!l || l.tone !== "bad") continue;
    const langs = [...new Set(l.foreign.map((f) => LANGS[f.lang] || f.lang))];
    out.push(`${name} en ${langs.join(" y ") || LANGS[l.verdict] || l.verdict}`);
  }
  return out;
}

export function contentGaps(p) {
  if (!p.data_observed_at) return [];
  const gaps = [];
  if (!p.has_aplus) gaps.push("Sin A+");
  if ((p.image_count ?? 0) < CONTENT_RULES.images) gaps.push(`${p.image_count ?? 0} imágenes`);
  if ((p.bullet_count ?? 0) < CONTENT_RULES.bullets) gaps.push(`${p.bullet_count ?? 0} viñetas`);
  if (!p.has_video) gaps.push("Sin vídeo");
  gaps.push(...langIssues(p));
  return gaps;
}

const byAsin = (rows) => {
  const m = new Map();
  for (const r of rows || []) {
    if (!m.has(r.asin)) m.set(r.asin, []);
    m.get(r.asin).push(r);
  }
  return m;
};

const json = (v) => {
  if (v == null || typeof v === "object") return v ?? null;
  try { return JSON.parse(v); } catch { return null; }
};

export function normalisePages(raw) {
  if (!raw || !(raw.pages || []).length) return null;
  const offers = byAsin(raw.offers), reviews = byAsin(raw.reviews), history = byAsin(raw.history);
  const rows = raw.pages.map((p) => {
    const hist = (history.get(p.asin) || []).map((x) => ({ ...x, at: parseDate(x.observed_at) }))
      .filter((x) => x.at).sort((a, b) => a.at - b.at);
    const prices = hist.filter((x) => x.price != null);
    const prev = prices.length > 1 ? prices[prices.length - 2].price : null;
    const price = p.price != null ? Number(p.price) : null;
    return {
      ...p,
      price, list_price: p.list_price != null ? Number(p.list_price) : null,
      other_offers_from: p.other_offers_from != null ? Number(p.other_offers_from) : null,
      rating_histogram: json(p.rating_histogram),
      buybox: buyboxOf(p),
      gaps: contentGaps(p),
      langIssues: langIssues(p),
      priceChange: price != null && prev != null && Number(prev) ? (price - Number(prev)) / Number(prev) : null,
      offers: (offers.get(p.asin) || []).map((o) => ({ ...o, price: o.price != null ? Number(o.price) : null }))
        .sort((a, b) => (a.position ?? 99) - (b.position ?? 99)),
      reviews: (reviews.get(p.asin) || []).sort((a, b) => String(b.review_date || "").localeCompare(String(a.review_date || ""))),
      history: hist,
      lastAttempt: parseDate(p.last_attempt_at),
      dataAt: parseDate(p.data_observed_at),
    };
  });
  return { rows, generatedAt: raw.generated_at || null };
}

/** KPI figures for a set of rows (only rows with a successful read count for page values). */
export function pageTotals(rows) {
  const read = rows.filter((r) => r.dataAt);
  const count = (f) => read.filter(f).length;
  const rated = read.filter((r) => r.rating != null && r.rating_count);
  const votes = rated.reduce((a, r) => a + r.rating_count, 0);
  const since = Date.now() - 30 * 86400000;
  return {
    asins: rows.length, read: read.length,
    amazon: count((r) => r.buybox === "amazon"), brand: count((r) => r.buybox === "brand"),
    thirdParty: count((r) => r.buybox === "third_party"), noBuybox: count((r) => r.buybox === "none"),
    outOfStock: count((r) => r.availability_status === "out_of_stock"),
    withOffers: count((r) => (r.other_offers_count ?? 0) > 1),
    noAplus: count((r) => !r.has_aplus), noBrandStory: count((r) => !r.has_brand_story),
    foreignContent: count((r) => r.langIssues?.length > 0), withGaps: count((r) => r.gaps.length > 0),
    rating: votes ? rated.reduce((a, r) => a + r.rating * r.rating_count, 0) / votes : null, votes,
    badRecent: read.reduce((a, r) => a + r.reviews.filter((v) => v.rating != null && v.rating <= 2
      && v.review_date && Date.parse(v.review_date) >= since).length, 0),
  };
}

const AMAZON_STOCK = { in_stock: "in_stock", limited: "in_stock", preorder: "preorder", out_of_stock: "out_of_stock" };

/**
 * Links each Amazon Where to Buy listing to the last read of its ASIN page (`listing.amazon`), so the scorecard
 * can show the Buy Box. When the generic page reader has no data for that listing (Amazon blocks it from the
 * cloud), the values read on the PC in Spain fill its observation: same page, real data, source kept in `method`.
 */
export function attachAmazonPages(listings, pages) {
  if (!pages?.rows?.length) return 0;
  const byAsin = new Map(pages.rows.map((p) => [String(p.asin).toUpperCase(), p]));
  let n = 0;
  for (const l of listings) {
    if (l.retailer !== "Amazon" || !l.asin) continue;
    const p = byAsin.get(String(l.asin).toUpperCase());
    if (!p) continue;
    l.amazon = p;
    n++;
    const o = l.obs;
    // "No offers / out of stock" from the Pricing API is data too: an older page read must not replace it.
    const obsAt = parseDate(o?.data_observed_at);
    const hasOwn = o && (o.price != null || o.review_count != null || o.title != null ||
      (o.availability != null && obsAt && !(p.dataAt > obsAt)));
    if (!p.dataAt) continue;
    if (hasOwn) {   // e.g. hourly price from the Pricing API: the page read adds what that source lacks
      const add = { recommended_price: p.list_price_type === "recommended" ? p.list_price : null, rating: p.rating, review_count: p.rating_count, title: p.title, image_count: p.image_count,
        description_chars: p.description_chars, bullet_count: p.bullet_count, has_video: p.has_video, has_aplus: p.has_aplus, has_brand_story: p.has_brand_story };
      for (const [k, v] of Object.entries(add)) if (o[k] == null && v != null) o[k] = v;
      continue;
    }
    l.obs = {
      ...(o || {}), listing_id: l.listing_id, last_status: "ok", last_status_detail: null, method: "amazon_pages",
      last_attempt_at: p.last_attempt_at, data_observed_at: p.data_observed_at, data_status: "ok",
      page_url: p.page_url || l.clean_url, currency: "EUR", price: p.price, regular_price: p.list_price_type === "recommended" ? null : p.list_price,
      recommended_price: p.list_price_type === "recommended" ? p.list_price : null,
      availability: AMAZON_STOCK[p.availability_status] || (p.availability_status ? "unknown" : null),
      rating: p.rating ?? null, review_count: p.rating_count ?? null, title: p.title ?? null, image_count: p.image_count ?? null,
      description_chars: p.description_chars ?? null, bullet_count: p.bullet_count ?? null, has_specs: null,
      has_video: p.has_video ?? null, has_aplus: p.has_aplus ?? null, has_brand_story: p.has_brand_story ?? null, gtin: null,
    };
  }
  return n;
}
