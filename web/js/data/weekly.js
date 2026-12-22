// Weekly review: what changed in the last days, netted, plus the product pages to correct. Built on the change events
// that the notifications job already records (table notification_events) and on the Radar rules. Pure functions.
//
// A week has many small moves. Each offer gives at most one line per subject (price, stock, promotion, Buy Box,
// link): the value at the start against the value at the end. What went back to where it started is only counted.

import { asinSummary } from "./amazon.js";
import { radarFindings, defaultConfig } from "./radar.js";

export const WEEK_DAYS = 7;
export const MIN_PRICE_PCT = 3;
const DAY = 86400000;

/** Kinds of change, in the order they are shown. */
export const CHANGES = {
  out_of_stock: { label: "Se ha agotado", tone: "bad" },
  buybox_lost: { label: "Buy Box perdida", tone: "bad" },
  link_broken: { label: "Enlace roto", tone: "bad" },
  price_up: { label: "Sube de precio", tone: "warn" },
  link_removed: { label: "Enlace retirado", tone: "warn" },
  price_down: { label: "Baja de precio", tone: "warn" },
  promo_start: { label: "Promoción nueva", tone: "neutral" },
  promo_end: { label: "Fin de promoción", tone: "neutral" },
  buybox_change: { label: "Cambio de Buy Box", tone: "neutral" },
  back_in_stock: { label: "Vuelve a haber stock", tone: "ok" },
  link_added: { label: "Enlace nuevo", tone: "ok" },
};
const ORDER = Object.keys(CHANGES);

const SUBJECT = { price_drop: "price", price_rise: "price", out_of_stock: "stock", back_in_stock: "stock", promo_start: "promo",
  promo_end: "promo", buybox_change: "buybox", link_added: "link", link_removed: "link", link_broken: "link" };

const eur = (x) => `${Number(x).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const when = (e) => e.occurred_at || e.detected_at;
const STOCK_ES = { in_stock: "En stock", limited: "Stock limitado", preorder: "Reserva", out_of_stock: "Agotado", not_listed: "Ya no está en la tienda" };

/** Net result of the events of one offer about one subject (oldest first), or null when it ended where it began. */
function net(subject, evs) {
  const first = evs[0], last = evs.at(-1);
  if (subject === "price") {
    const a = Number(first.old_value), b = Number(last.new_value);
    if (!(a > 0) || !(b > 0)) return null;
    const pct = (b / a - 1) * 100;
    if (Math.abs(pct) < MIN_PRICE_PCT) return null;
    return { kind: pct > 0 ? "price_up" : "price_down", before: eur(a), after: eur(b), pct, size: Math.abs(pct) };
  }
  if (subject === "stock") {
    if (evs.length > 1 && first.topic !== last.topic) return null;   // out and back (or the other way round)
    return { kind: last.topic, before: STOCK_ES[first.old_value] || "", after: STOCK_ES[last.new_value] || "", size: 0 };
  }
  if (subject === "promo") {
    if (evs.length > 1 && first.topic !== last.topic) return null;
    return { kind: last.topic, before: "", after: last.body || "", size: Math.abs(last.change_pct || 0) };
  }
  if (subject === "buybox") {
    if ((first.old_value || "").toLowerCase() === (last.new_value || "").toLowerCase()) return null;
    return { kind: last.severity === "warning" ? "buybox_lost" : "buybox_change", before: first.old_value || "", after: last.new_value || "", size: 0 };
  }
  if (evs.length > 1 && first.topic === "link_added" && last.topic === "link_removed") return null;
  if (evs.length > 1 && first.topic === "link_removed" && last.topic === "link_added") return null;
  return { kind: last.topic, before: "", after: "", size: 0 };
}

/** Amazon glance views of the last 28 days per product: how much each product is looked at (0 = no data). */
export function viewsByProduct(cat) {
  const out = new Map();
  if (!cat.amazon || cat.amazon.newest === null || cat.amazon.newest === undefined) return out;
  const byAsin = new Map(asinSummary(cat.amazon, { days: 28 }).rows.map((r) => [String(r.asin).toUpperCase(), r.glanceViews || 0]));
  for (const p of cat.products) {
    const asins = new Set(p.variants.flatMap((v) => v.listings).map((l) => l.asin).filter(Boolean).map((a) => String(a).toUpperCase()));
    out.set(p.id, [...asins].reduce((s, a) => s + (byAsin.get(a) || 0), 0));
  }
  return out;
}

/**
 * Changes of the last `days` days. `products` = products in scope; `all` = no product filter is on, so events of
 * offers without a product in the catalogue are kept too. Worst kind first; within a kind, the most viewed product.
 */
export function weeklyChanges(events, cat, products, { days = WEEK_DAYS, now = Date.now(), retailer = "", all = true } = {}) {
  const inScope = new Map(products.map((p) => [p.id, p]));
  const groups = new Map();
  for (const e of events || []) {
    const subject = SUBJECT[e.topic];
    if (!subject || now - new Date(when(e)).getTime() > days * DAY) continue;
    if (retailer && e.retailer !== retailer) continue;
    if (e.product_id == null ? !all : !inScope.has(e.product_id)) continue;
    const key = [subject, e.retailer, e.listing_id ?? e.url ?? e.title].join("|");
    if (!groups.has(key)) groups.set(key, { subject, evs: [] });
    groups.get(key).evs.push(e);
  }
  const views = viewsByProduct(cat);
  const rows = [];
  let undone = 0;
  for (const { subject, evs } of groups.values()) {
    evs.sort((a, b) => new Date(when(a)) - new Date(when(b)));
    const r = net(subject, evs), last = evs.at(-1);
    if (!r) { undone++; continue; }
    rows.push({ ...r, ...CHANGES[r.kind], product: inScope.get(last.product_id) || null, name: last.model || last.title.split(":")[0],
      retailer: last.retailer, at: when(last), moves: evs.length, url: last.url || null, views: views.get(last.product_id) || 0 });
  }
  rows.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.views - a.views || b.size - a.size ||
    String(a.name).localeCompare(String(b.name), "es", { numeric: true }));
  return { rows, undone };
}

const FIX_RULES = ["price_outlier", "content_language", "content_gaps"];

/** Product pages to correct: one line per page with everything that is wrong on it. The most viewed product first. */
export function pagesToFix(cat, products, { config = defaultConfig(), retailer = "" } = {}) {
  const only = Object.fromEntries(Object.entries(config).map(([k, v]) => [k, { ...v, enabled: v.enabled && FIX_RULES.includes(k) }]));
  const views = viewsByProduct(cat);
  const pages = new Map();
  for (const f of radarFindings(cat, products, only)) {
    if (!f.listing || (retailer && f.retailer !== retailer)) continue;
    const key = f.listing.listing_id;
    if (!pages.has(key)) pages.set(key, { product: f.product, name: f.product?.model || "", retailer: f.retailer, url: f.url, at: f.source?.at,
      views: views.get(f.product?.id) || 0, problems: [], rules: [] });
    pages.get(key).problems.push(f.rule === "price_outlier" ? `revisar el enlace: ${f.evidence}` : f.evidence);
    pages.get(key).rules.push(f.rule);
  }
  return [...pages.values()].sort((a, b) => b.views - a.views || b.problems.length - a.problems.length ||
    String(a.name).localeCompare(String(b.name), "es", { numeric: true }));
}
