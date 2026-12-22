import test from "node:test";
import assert from "node:assert/strict";
import { normaliseTargets, draftTargets, cellState, assortmentSummary, changedRows, saveTargets } from "../js/data/assortment.js";
import { radarFindings, defaultConfig } from "../js/data/radar.js";

const listing = (retailer, o = {}) => ({ retailer, link_type: "product", obs: null, ...o });
const product = (id, listings, o = {}) => ({ id, model: `M${id}`, brand: "TP-Link", category: "Routers", variants: [{ packSize: 1, listings }], ...o });
const a = product(1, [listing("Amazon", { obs: { availability: "in_stock" } }), listing("MediaMarkt", { obs: { availability: "out_of_stock" } }), listing("FNAC")]);
const b = product(2, [listing("Amazon"), listing("MediaMarkt", { link_type: "search" })]);
const cat = { products: [a, b], retailers: ["Amazon", "MediaMarkt", "FNAC", "Tienda Oficial Tapo"], amazon: null };

test("states: on sale, sold out, listed without data, generic link and missing", () => {
  assert.deepEqual([cellState(a, "Amazon"), cellState(a, "MediaMarkt"), cellState(a, "FNAC"), cellState(b, "MediaMarkt"), cellState(b, "FNAC")],
    ["ok", "out", "read", "link", "missing"]);
});

test("the draft takes products in three retailers, only where their category is sold", () => {
  const d = draftTargets(cat);
  assert.deepEqual([...d.keys()], [1]);
  assert.deepEqual([...d.get(1)], ["Amazon", "MediaMarkt", "FNAC"]);   // the Tapo store does not apply to TP-Link
});

test("summary and Radar count what is missing from the saved list", () => {
  const targets = normaliseTargets([{ product_id: 2, retailer: "MediaMarkt" }, { product_id: 2, retailer: "Amazon", active: true }, { product_id: 2, retailer: "FNAC", active: false }]);
  assert.deepEqual(assortmentSummary(cat, targets).get("MediaMarkt"), { target: 1, listed: 0, out: 0 });
  const f = radarFindings({ ...cat, targets, listings: [] }, cat.products, defaultConfig()).filter((x) => x.rule === "target_missing");
  assert.deepEqual(f.map((x) => [x.product.id, x.retailer]), [[2, "MediaMarkt"]]);
});

test("saving writes only the changes and never deletes", async () => {
  const prev = new Map([[1, new Set(["Amazon", "FNAC"])]]), next = new Map([[2, new Set(["Amazon"])], [1, new Set(["Amazon"])]]);
  assert.deepEqual(changedRows(prev, next, "t"), [{ product_id: 1, retailer: "FNAC", active: false, updated_at: "t" }, { product_id: 2, retailer: "Amazon", active: true, updated_at: "t" }]);
  const calls = [];
  const client = { from: (t) => ({ upsert: async (rows, o) => { calls.push([t, rows.length, o.onConflict]); return { error: null }; } }) };
  await saveTargets(client, prev, next);
  await saveTargets(client, next, next);
  assert.deepEqual(calls, [["target_assortment", 2, "product_id,retailer"]]);
});
