// Target assortment: which key products each retailer should list, and whether it does. The list belongs to the team
// (table `target_assortment`); while nobody has saved one, TRI proposes a draft from its own data. Pure functions.

import { asinSummary } from "./amazon.js";
import { retailerApplies, isAvailable } from "./scoring.js";

export const DRAFT_SIZE = 30;
const DRAFT_SELLERS = 20;     // best sellers first, the rest by number of retailers
const DRAFT_MIN_RETAILERS = 3;

const listingsOf = (p) => p.variants.flatMap((v) => v.listings);
const withPage = (p) => new Set(listingsOf(p).filter((l) => l.link_type === "product").map((l) => l.retailer));

/** Table rows → Map(product id → Set of retailers), active rows only. */
export function normaliseTargets(rows) {
  const out = new Map();
  for (const r of rows || []) {
    if (r.active === false) continue;
    if (!out.has(r.product_id)) out.set(r.product_id, new Set());
    out.get(r.product_id).add(r.retailer);
  }
  return out;
}

/** Amazon revenue of the last 28 days per product. */
export function salesByProduct(cat) {
  const out = new Map();
  if (cat.amazon?.newest === null || cat.amazon?.newest === undefined) return out;
  const rev = new Map(asinSummary(cat.amazon, { days: 28 }).rows.map((r) => [String(r.asin).toUpperCase(), r.revenue || 0]));
  for (const p of cat.products) {
    const asins = new Set(listingsOf(p).filter((l) => l.retailer === "Amazon" && l.asin).map((l) => String(l.asin).toUpperCase()));
    const v = [...asins].reduce((s, a) => s + (rev.get(a) || 0), 0);
    if (v > 0) out.set(p.id, v);
  }
  return out;
}

/** Retailers where a product makes sense: they already sell another product of ours of the same category. */
export function likelyRetailers(cat, p) {
  return cat.retailers.filter((r) => retailerApplies(r, p) && cat.products.some((x) => x.category === p.category && withPage(x).has(r)));
}

/** Draft list: the best sellers on Amazon, completed with the products that are already in three retailers or more. */
export function draftTargets(cat, size = DRAFT_SIZE) {
  const sales = salesByProduct(cat);
  const reach = new Map(cat.products.map((p) => [p.id, withPage(p).size]));
  const picked = [...cat.products].filter((p) => sales.has(p.id)).sort((a, b) => sales.get(b.id) - sales.get(a.id)).slice(0, Math.min(size, DRAFT_SELLERS));
  const chosen = new Set(picked.map((p) => p.id));
  const wide = cat.products.filter((p) => !chosen.has(p.id) && reach.get(p.id) >= DRAFT_MIN_RETAILERS)
    .sort((a, b) => reach.get(b.id) - reach.get(a.id) || (sales.get(b.id) || 0) - (sales.get(a.id) || 0));
  return new Map([...picked, ...wide].slice(0, size).map((p) => [p.id, new Set(likelyRetailers(cat, p))]));
}

/** State of a product at a retailer: "ok" on sale, "out" listed but sold out, "read" listed with no stock data,
 *  "link" only a generic link, "missing" no link known (the retailer may still sell it). */
export function cellState(p, retailer) {
  const ls = listingsOf(p).filter((l) => l.retailer === retailer);
  const pages = ls.filter((l) => l.link_type === "product");
  if (!pages.length) return ls.length ? "link" : "missing";
  const stock = pages.map((l) => l.obs?.availability).filter((a) => a && a !== "unknown");
  if (!stock.length) return "read";
  return stock.some(isAvailable) ? "ok" : "out";
}

export const LISTED = new Set(["ok", "out", "read"]);

/** Per retailer: { target, listed, out }. */
export function assortmentSummary(cat, targets) {
  const byId = new Map(cat.products.map((p) => [p.id, p]));
  const out = new Map(cat.retailers.map((r) => [r, { target: 0, listed: 0, out: 0 }]));
  for (const [id, rets] of targets) {
    const p = byId.get(id);
    if (!p) continue;
    for (const r of rets) {
      const s = out.get(r);
      if (!s) continue;
      const st = cellState(p, r);
      s.target++;
      s.listed += LISTED.has(st);
      s.out += st === "out";
    }
  }
  return out;
}

/** Rows to write so that the table matches `next`: only what changed; removed pairs become inactive. */
export function changedRows(prev, next, now = new Date().toISOString()) {
  const rows = [];
  for (const id of new Set([...prev.keys(), ...next.keys()])) {
    const a = prev.get(id) || new Set(), b = next.get(id) || new Set();
    for (const r of b) if (!a.has(r)) rows.push({ product_id: id, retailer: r, active: true, updated_at: now });
    for (const r of a) if (!b.has(r)) rows.push({ product_id: id, retailer: r, active: false, updated_at: now });
  }
  return rows;
}

export async function saveTargets(client, prev, next) {
  const rows = changedRows(prev, next);
  if (!rows.length) return;
  const { error } = await client.from("target_assortment").upsert(rows, { onConflict: "product_id,retailer" });
  if (error) throw new Error(error.message);
}
