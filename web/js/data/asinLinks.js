// ASINs of the Vendor accounts that are not linked to a product: a suggestion for each one, and what the team decides
// (table `amazon_asin_links`). A suggestion comes from the model name in Amazon's own title or model number, which is
// not proof, so it is never applied until a person confirms it. Pure functions, except saveAsinLink.

import { asinSummary } from "./amazon.js";
import { fold } from "../core/format.js";

const BRANDS = new Set(["tp", "link", "tplink", "tapo", "mercusys", "kasa"]);
/** Words that, right after a model, usually mean another product ("AX55" is not "AX55 Pro"). */
const OTHER_VERSION = new Set(["pro", "plus", "max", "lite", "mini", "kit", "ultra", "se", "outdoor", "poe"]);

const tokens = (s) => fold(s || "").split(/[^a-z0-9]+/).filter(Boolean);

function modelIndex(products) {
  const out = [];
  for (const p of products) {
    for (const m of [p.model, ...p.aliases]) {
      const all = tokens(m).filter((w) => !BRANDS.has(w));
      if (!all.length) continue;
      const key = all.join("");
      if (key.length >= 3 && /\d/.test(key)) out.push({ p, key });
      const rest = all.slice(1).join("");     // "Archer AX55" is often just "AX55"
      if (all.length > 1 && rest.length >= 4 && /[a-z]/.test(rest) && /\d/.test(rest)) out.push({ p, key: rest });
    }
  }
  return out;
}

/** Whole consecutive words of `words` that spell `key`: the index after them, or -1 ("ax55" is not in "ax5500"). */
function find(words, key) {
  for (let i = 0; i < words.length; i++) {
    let s = "";
    for (let j = i; j < words.length && s.length < key.length; j++) {
      s += words[j];
      if (s === key) return j + 1;
    }
  }
  return -1;
}

/** Suggestion for one catalogue item: { product, from: "modelo" | "título", doubt } or null when nothing or several fit. */
export function suggest(item, index) {
  for (const [from, text] of [["modelo", item.model_number], ["modelo", item.part_number], ["título", item.title]]) {
    const words = tokens(text).filter((w) => !BRANDS.has(w));
    if (!words.length) continue;
    const hits = index.map((x) => ({ ...x, end: find(words, x.key) })).filter((x) => x.end > 0);
    if (!hits.length) continue;
    const longest = Math.max(...hits.map((x) => x.key.length));
    const best = hits.filter((x) => x.key.length === longest);
    if (new Set(best.map((x) => x.p.id)).size > 1) return null;
    const next = words[best[0].end] || "";
    return { product: best[0].p, from, doubt: OTHER_VERSION.has(next) ? next : null };
  }
  return null;
}

/** ASINs without a product, best sellers first: { rows, revenue, share } (share = part of the Vendor sales). */
export function unmappedAsins(cat, days = 28) {
  const sales = asinSummary(cat.amazon, { days }).rows;
  const by = new Map(sales.map((r) => [r.asin, r]));
  const index = modelIndex(cat.products);
  const total = sales.reduce((s, r) => s + (r.revenue || 0), 0);
  const items = new Map(cat.amazon.items.map((i) => [i.asin, i]));
  const asins = new Set([...items.keys(), ...by.keys()]);
  const rows = [...asins].filter((a) => (items.get(a)?.mapping_method || "unmapped") === "unmapped").map((asin) => {
    const it = items.get(asin) || { asin };
    return { asin, item: it, title: it.title || null, brand: it.amazon_brand || null, revenue: by.get(asin)?.revenue ?? null, units: by.get(asin)?.units ?? null,
      suggestion: suggest(it, index) };
  });
  rows.sort((a, b) => (b.revenue ?? -1) - (a.revenue ?? -1) || String(a.title).localeCompare(String(b.title), "es"));
  const revenue = rows.reduce((s, r) => s + (r.revenue || 0), 0);
  return { rows, revenue, share: total ? revenue / total : null };
}

/** Puts the team's decisions on the catalogue items (in place), as the next Amazon sync will. */
export function applyAsinLinks(items, links, products) {
  const by = new Map((links || []).map((l) => [String(l.asin).toUpperCase(), l]));
  const byId = new Map(products.map((p) => [p.id, p]));
  for (const i of items || []) {
    const l = by.get(String(i.asin).toUpperCase());
    if (!l) continue;
    if (l.product_id === null) { Object.assign(i, { product_id: null, variant_id: null, model: null, brand: null, mapping_method: "no_product" }); continue; }
    const p = byId.get(l.product_id);
    if (p) Object.assign(i, { product_id: p.id, model: p.model, brand: p.brand, mapping_method: "manual" });
  }
}

export async function saveAsinLink(client, asin, productId) {
  const { error } = await client.from("amazon_asin_links")
    .upsert({ asin: String(asin).toUpperCase(), product_id: productId, updated_at: new Date().toISOString() }, { onConflict: "asin" });
  if (error) throw new Error(error.message);
}
