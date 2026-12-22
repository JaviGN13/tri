// Amazon Vendor data (SP-API): per-ASIN summaries for a period, compared with the previous period.
// Pure functions (no DOM) so they can be tested with node.

import { parseDate } from "../core/format.js";
import { BRAND_SELLERS } from "./amazonPages.js";

export const MAPPING_ES = {
  manual: { label: "Manual", tone: "ok" },
  wtb_link: { label: "Enlace oficial", tone: "ok" },
  ean: { label: "EAN", tone: "ok" },
  model_number: { label: "Modelo", tone: "warn" },
  no_product: { label: "Fuera de catálogo", tone: "neutral" },
  unmapped: { label: "Sin mapear", tone: "bad" },
};

export const ACCESS_ES = {
  DONE: { label: "Autorizado", tone: "ok" },
  FATAL: { label: "Autorizado, sin informe", tone: "warn" },
  CANCELLED: { label: "Autorizado, sin datos", tone: "warn" },
  TIMEOUT: { label: "No terminó", tone: "warn" },
  IN_QUEUE: { label: "En cola", tone: "neutral" },
  unauthorised: { label: "Sin permiso", tone: "bad" },
  auth_failed: { label: "Login fallido", tone: "bad" },
  error: { label: "Error", tone: "bad" },
};

export const REPORT_ES = {
  sales_manufacturing: "Ventas (manufacturing)", sales_sourcing: "Ventas (sourcing)", traffic: "Tráfico",
  inventory_manufacturing: "Inventario (manufacturing)", inventory_sourcing: "Inventario (sourcing)", net_ppm: "Net PPM",
  forecast: "Previsión", realtime_sales: "Ventas tiempo real", realtime_traffic: "Tráfico tiempo real",
  realtime_inventory: "Inventario tiempo real", promotions: "Promociones", coupons: "Cupones",
  ba_search_terms: "Brand Analytics: búsquedas", ba_market_basket: "Brand Analytics: cesta", ba_repeat_purchase: "Brand Analytics: recompra",
  "API:searchCatalogItems": "Catalog Items API", "API:getItemOffers": "Pricing API", LWA_TOKEN: "Login (LWA)",
};

const DAY = 86400000;
const dayKey = (v) => { const d = parseDate(v); return d ? Math.floor(d.getTime() / DAY) : null; };
const sum = (xs) => xs.reduce((a, b) => a + (Number(b) || 0), 0);
const has = (xs) => xs.some((x) => x !== null && x !== undefined);

export function normaliseAmazon(raw) {
  if (!raw) return null;
  const daily = (raw.daily || []).map((r) => ({ ...r, dayN: dayKey(r.day) })).filter((r) => r.dayN !== null);
  return { daily, items: raw.items || [], access: raw.access || [],
    accounts: [...new Set([...daily.map((r) => r.account), ...(raw.access || []).map((r) => r.account)])].sort(),
    newest: daily.length ? Math.max(...daily.map((r) => r.dayN)) : null };
}

/** Accounts whose two periods hold about the same number of days with sales data. Vendor history starts when the
 *  module was switched on and some daily reports time out: comparing 28 days with 3 gives false jumps. */
function comparableAccounts(rows, prevFrom, from, to) {
  const days = new Map();   // account -> [days with sales now, before]
  for (const r of rows) {
    if (r.ordered_revenue === null || r.ordered_revenue === undefined || r.dayN < prevFrom || r.dayN > to) continue;
    if (!days.has(r.account)) days.set(r.account, [new Set(), new Set()]);
    days.get(r.account)[r.dayN >= from ? 0 : 1].add(r.dayN);
  }
  return new Set([...days].filter(([, [a, b]]) => Math.min(a.size, b.size) >= 0.9 * Math.max(a.size, b.size)).map(([k]) => k));
}

/** Per-ASIN figures for the last `days` days (ending on the newest day with data) and the `days` before.
 *  `prevRevenue` is null when the previous period is not comparable (see comparableAccounts). */
export function asinSummary(az, { account = "", days = 28 } = {}) {
  if (!az || az.newest === null) return { rows: [], from: null, to: null };
  const to = az.newest, from = to - days + 1, prevFrom = from - days;
  const items = new Map(az.items.map((i) => [i.asin, i]));
  const by = new Map();
  for (const r of az.daily) {
    if (account && r.account !== account) continue;
    if (r.dayN < prevFrom || r.dayN > to) continue;
    if (!by.has(r.asin)) by.set(r.asin, { cur: [], prev: [] });
    by.get(r.asin)[r.dayN >= from ? "cur" : "prev"].push(r);
  }
  const accounts = comparableAccounts(az.daily, prevFrom, from, to);
  const rows = [];
  for (const [asin, { cur, prev }] of by) {
    const last = [...cur].sort((a, b) => b.dayN - a.dayN);
    const latest = (k) => (last.find((r) => r[k] !== null && r[k] !== undefined) || {})[k] ?? null;
    const units = sum(cur.map((r) => r.ordered_units)), gv = sum(cur.map((r) => r.glance_views));
    const ppm = cur.filter((r) => r.net_ppm !== null && r.net_ppm !== undefined);
    const it = items.get(asin) || {};
    const comparable = [...cur, ...prev].filter((r) => r.ordered_revenue != null).every((r) => accounts.has(r.account));
    rows.push({
      asin, comparable, item: it, model: it.model || null, brand: it.brand || null, title: it.title || null,
      mapping: it.mapping_method || "unmapped",
      revenue: has(cur.map((r) => r.ordered_revenue)) ? sum(cur.map((r) => r.ordered_revenue)) : null,
      prevRevenue: comparable && has(prev.map((r) => r.ordered_revenue)) ? sum(prev.map((r) => r.ordered_revenue)) : null,
      units: has(cur.map((r) => r.ordered_units)) ? units : null,
      shippedUnits: has(cur.map((r) => r.shipped_units)) ? sum(cur.map((r) => r.shipped_units)) : null,
      glanceViews: has(cur.map((r) => r.glance_views)) ? gv : null,
      conversion: gv ? units / gv : null,
      netPpm: ppm.length ? ppm.reduce((a, r) => a + r.net_ppm, 0) / ppm.length : null,
      onHand: latest("sellable_on_hand_units"), openPo: latest("open_po_units"),
      oosRate: latest("sourceable_oos_rate"), salesRank: it.sales_rank ?? null,
      currency: latest("currency") || "EUR",
    });
  }
  rows.sort((a, b) => (b.revenue ?? -1) - (a.revenue ?? -1));
  return { rows, from: new Date(from * DAY), to: new Date(to * DAY) };
}

/** One figure of the last 28 days added up per product (id → value, only above 0). An ASIN belongs to the product it is
 *  linked to, or else to the product whose Amazon listing it is. */
export function amazonByProduct(cat, key) {
  const out = new Map();
  if (cat.amazon?.newest === null || cat.amazon?.newest === undefined) return out;
  const product = new Map(cat.products.flatMap((p) => p.variants.flatMap((v) => v.listings)
    .filter((l) => l.retailer === "Amazon" && l.asin).map((l) => [String(l.asin).toUpperCase(), p.id])));
  for (const i of cat.amazon.items) if (i.product_id != null) product.set(String(i.asin).toUpperCase(), i.product_id);
  for (const r of asinSummary(cat.amazon, { days: 28 }).rows) {
    const id = product.get(String(r.asin).toUpperCase());
    if (id != null && r[key] > 0) out.set(id, (out.get(id) || 0) + r[key]);
  }
  return out;
}

export function totals(rows) {
  const v = (k) => (has(rows.map((r) => r[k])) ? sum(rows.map((r) => r[k])) : null);
  const units = v("units"), gv = v("glanceViews");
  const ppm = rows.filter((r) => r.netPpm !== null && r.revenue);
  const rev = sum(ppm.map((r) => r.revenue));
  return { revenue: v("revenue"), prevRevenue: rows.every((r) => r.comparable !== false) ? v("prevRevenue") : null, units, glanceViews: gv,
    conversion: gv ? units / gv : null, onHand: v("onHand"),
    netPpm: rev ? sum(ppm.map((r) => r.netPpm * r.revenue)) / rev : null };
}

export const delta = (cur, prev) => (cur === null || prev === null || !prev ? null : (cur - prev) / prev);

/**
 * Fills the scorecard observation of Amazon Where to Buy listings that have no page data yet (the Amazon.es page
 * monitor runs on the PC) with what SP-API gives for the same ASIN: catalog title, image and bullet counts, and
 * Amazon's own (1P) stock from the latest Vendor inventory day. Nothing is guessed: price, reviews, video and
 * description stay null (they are not in Vendor SP-API). Source kept in `method: "amazon_vendor"`.
 */
export function attachAmazonVendor(listings, az) {
  if (!az || (!az.items.length && !az.daily.length)) return 0;
  const items = new Map(az.items.map((i) => [String(i.asin).toUpperCase(), i]));
  const stock = new Map();   // asin -> { dayN, units } summed over vendor accounts on the newest day with data
  for (const r of az.daily) {
    if (r.sellable_on_hand_units === null || r.sellable_on_hand_units === undefined) continue;
    const k = String(r.asin).toUpperCase(), s = stock.get(k);
    if (!s || r.dayN > s.dayN) stock.set(k, { dayN: r.dayN, units: Number(r.sellable_on_hand_units) || 0 });
    else if (r.dayN === s.dayN) s.units += Number(r.sellable_on_hand_units) || 0;
  }
  let n = 0;
  for (const l of listings) {
    if (l.retailer !== "Amazon" || !l.asin) continue;
    const o = l.obs;
    const k = String(l.asin).toUpperCase(), it = items.get(k), st = stock.get(k);
    if (!it && !st) continue;
    if (o && (o.price != null || o.review_count != null || o.title != null || o.availability != null)) {
      // Real page or price data wins; catalog only fills what that source does not have.
      if (it && o.title == null && o.image_count == null && o.description_chars == null) {
        Object.assign(o, { title: it.title ?? null, image_count: it.image_count ?? null,
          bullet_count: o.bullet_count ?? it.bullet_count ?? null, content_from: "amazon_vendor" });
      }
      if (st && o.availability == null) o.availability = st.units > 0 ? "in_stock" : "out_of_stock";
      n++;
      continue;
    }
    l.obs = {
      ...(o || {}), listing_id: l.listing_id, method: "amazon_vendor", data_status: "ok",
      data_observed_at: st ? new Date(st.dayN * DAY).toISOString() : it.fetched_at ?? null,
      page_url: o?.page_url || l.clean_url, content_from: "amazon_vendor", title: it?.title ?? null, image_count: it?.image_count ?? null,
      bullet_count: it?.bullet_count ?? null,
      availability: st ? (st.units > 0 ? "in_stock" : "out_of_stock") : (o?.availability ?? null),
    };
    n++;
  }
  return n;
}

/**
 * Buy Box from the Seller Product Pricing API (hourly, observation method "spapi_pricing"): fills
 * `listing.amazon` like a page read does, unless a page read is newer.
 */
export function attachAmazonPricing(listings) {
  let n = 0;
  for (const l of listings) {
    const o = l.obs, x = o?.extra && typeof o.extra === "string" ? JSON.parse(o.extra) : o?.extra;
    if (l.retailer !== "Amazon" || o?.method !== "spapi_pricing" || !x?.buybox) continue;
    const at = parseDate(o.data_observed_at);
    if (l.amazon?.dataAt && at && l.amazon.dataAt >= at) continue;
    // Readings stored before the official store was known say "third_party" for it: reclassify by seller id.
    const official = BRAND_SELLERS[x.buybox_seller_id];
    const buybox = official && x.buybox === "third_party" ? "brand" : x.buybox;
    l.amazon = { ...(l.amazon || {}), asin: l.asin, buybox, dataAt: at, source: "spapi_pricing",
      other_offers_count: x.offers ?? null, other_offers_from: x.lowest_price != null ? Number(x.lowest_price) : null,
      buybox_seller: official || (buybox === "third_party" ? x.buybox_seller_id || null : null) };
    n++;
  }
  return n;
}
