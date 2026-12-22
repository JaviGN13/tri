import test from "node:test";
import assert from "node:assert/strict";
import { unmappedAsins, applyAsinLinks, saveAsinLink } from "../js/data/asinLinks.js";
import { normaliseAmazon, amazonByProduct } from "../js/data/amazon.js";

const product = (id, model, aliases = []) => ({ id, model, brand: "TP-Link", aliases, variants: [] });
const products = [product(1, "Archer AX55"), product(2, "Archer AX55 Pro"), product(3, "Tapo C200", ["TC70"]), product(4, "Deco X50"), product(5, "Archer AX5500X")];
const item = (asin, title, o = {}) => ({ asin, title, mapping_method: "unmapped", product_id: null, ...o });
const make = () => ({ products, amazon: normaliseAmazon({ items: [
  item("B01", "TP-Link Archer AX55 Pro, Router WiFi 6"), item("B02", "TP-Link AX55 Router"), item("B03", "Cámara Tapo TC70", { model_number: "TC70(EU)" }),
  item("B04", "TP-Link Deco X50 Outdoor"), item("B05", "Funda genérica"), item("B06", "x", { mapping_method: "wtb_link", product_id: 4 })],
  daily: [["B01", 10], ["B02", 90], ["B06", 100]].map(([asin, ordered_revenue]) => ({ asin, ordered_revenue, account: "a", day: "2026-12-10" })) }) });

test("suggestions use whole model names, the longest one, and warn about other versions", () => {
  const { rows, revenue, share } = unmappedAsins(make());
  const got = Object.fromEntries(rows.map((r) => [r.asin, r.suggestion && [r.suggestion.product.id, r.suggestion.from, r.suggestion.doubt]]));
  assert.deepEqual(got, { B01: [2, "título", null], B02: [1, "título", null], B03: [3, "modelo", null], B04: [4, "título", "outdoor"], B05: null });
  assert.deepEqual([rows[0].asin, rows[1].asin, revenue, share], ["B02", "B01", 100, 0.5]);
});

test("a decision links the ASIN, moves its sales to the product and can be 'none'", () => {
  const cat = make();
  applyAsinLinks(cat.amazon.items, [{ asin: "B02", product_id: 1 }, { asin: "B05", product_id: null }], products);
  assert.deepEqual(unmappedAsins(cat).rows.map((r) => r.asin), ["B01", "B03", "B04"]);
  assert.deepEqual([...amazonByProduct(cat, "revenue")].sort(), [[1, 90], [4, 100]]);
});

test("saving is one upsert by ASIN", async () => {
  let got;
  await saveAsinLink({ from: (t) => ({ upsert: async (r, o) => { got = [t, r.asin, r.product_id, o.onConflict]; return { error: null }; } }) }, "b02", 1);
  assert.deepEqual(got, ["amazon_asin_links", "B02", 1, "asin"]);
});
