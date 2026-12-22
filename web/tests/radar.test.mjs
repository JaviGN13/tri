// Run: node --test web/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalogue } from "../js/data/model.js";
import { radarFindings, defaultConfig, mergeConfig, sortFindings } from "../js/data/radar.js";

const variant = (o) => ({ brand: "Tapo", section: "Smart Home", category: "Cámaras", pack_size: 1, wtb_status: "has_links", ...o });
const listing = (id, variant_id, retailer, o = {}) => ({ listing_id: id, variant_id, retailer, found_on: "both", link_type: "product",
  original_url: `https://x/${id}`, clean_url: `https://x/${id}`, is_official_store: retailer === "Tienda Oficial Tapo", ...o });

const READ_AT = new Date(Date.now() - 86400000).toISOString();   // recent: old prices do not count

function cat() {
  const c = buildCatalogue({
    variants: [
      variant({ variant_id: 1, product_id: 1, canonical_product_id: 1, model: "Tapo C230", web_model: "Tapo C230" }),
      variant({ variant_id: 2, product_id: 2, canonical_product_id: 2, model: "Tapo C100", web_model: "Tapo C100" }),
    ],
    listings: [listing(1, 1, "Amazon", { asin: "B0TEST0001" }), listing(2, 1, "MediaMarkt"), listing(3, 1, "PcComponentes"),
      listing(4, 1, "Alcampo")],
    observations: [
      { listing_id: 1, last_status: "ok", data_observed_at: READ_AT, price: 40, availability: "in_stock",
        rating: 4.6, review_count: 4, title: "Tapo C230 cámara", image_count: 8, description_chars: 900 },
      { listing_id: 4, last_status: "ok", data_observed_at: READ_AT, price: 52, recommended_price: 45,
        availability: "in_stock", rating: 3.2, review_count: 30, title: "Cámara Wi-Fi", image_count: 2, description_chars: 100 },
      { listing_id: 2, last_status: "ok", data_observed_at: READ_AT, availability: "out_of_stock" },
    ],
  });
  c.amazon = null;
  return c;
}

const rules = (fs) => fs.map((f) => `${f.rule}:${f.retailer || f.product?.model}`).sort();

test("rules fire on the data that meets them, with evidence and source", () => {
  const c = cat();
  const fs = radarFindings(c, c.products, defaultConfig());
  assert.deepEqual(rules(fs), [
    "content_gaps:Alcampo", "few_reviews:Amazon", "low_rating:Alcampo", "missing_retailer:El Corte Inglés",
    "no_links:Tapo C100", "out_of_stock:MediaMarkt", "price_above:Alcampo", "price_spread:Tapo C230",
  ].filter((x) => !x.startsWith("missing_retailer") || c.retailers.includes("El Corte Inglés")).sort());
  const price = fs.find((f) => f.rule === "price_above");
  assert.match(price.evidence, /52,00 € frente a 45,00 €/);
  assert.equal(price.source.at, READ_AT);
  assert.equal(price.type, "risk");
});

test("missing retailer: only main retailers in the catalogue, only when present in enough of them", () => {
  const c = cat();
  c.retailers = [...c.retailers, "El Corte Inglés"];
  const fs = radarFindings(c, c.products, defaultConfig()).filter((f) => f.rule === "missing_retailer");
  assert.deepEqual(fs.map((f) => f.retailer), ["El Corte Inglés"]);
  const strict = mergeConfig({ missing_retailer: { min: 5 } });
  assert.equal(radarFindings(c, c.products, strict).filter((f) => f.rule === "missing_retailer").length, 0);
});

test("disabled rules and thresholds come from the config; bad values fall back to defaults", () => {
  const c = cat();
  const cfg = mergeConfig({ price_above: { pct: 20 }, out_of_stock: { enabled: false }, low_rating: { rating: "x" } });
  assert.equal(cfg.low_rating.rating, 4);
  const fs = radarFindings(c, c.products, cfg);
  assert.ok(!fs.some((f) => f.rule === "out_of_stock"));
  assert.ok(!fs.some((f) => f.rule === "price_above"));   // +15.6 % < 20 %
});

test("Amazon Vendor: low conversion and strong sales change", () => {
  const c = cat();
  const day = (d) => new Date(Date.UTC(2026, 11, d)).toISOString().slice(0, 10);
  const DAY = 86400000;
  const daily = [];
  for (let d = 1; d <= 56; d++) {
    const date = new Date(Date.UTC(2026, 9, 21) + d * DAY).toISOString().slice(0, 10);
    const cur = d > 28;
    daily.push({ day: date, account: "es", asin: "B0TEST0001", ordered_units: cur ? 1 : 1, glance_views: 100, ordered_revenue: cur ? 100 : 40 });
    daily.push({ day: date, account: "es", asin: "B0OTHER001", ordered_units: 10, glance_views: 100, ordered_revenue: 10 });
    daily.push({ day: date, account: "es", asin: "B0OTHER002", ordered_units: 10, glance_views: 100, ordered_revenue: 10 });
  }
  const dayN = (s) => Math.floor(Date.parse(s) / DAY);
  c.amazon = { daily: daily.map((r) => ({ ...r, dayN: dayN(r.day) })), items: [], access: [], accounts: ["es"],
    newest: Math.max(...daily.map((r) => dayN(r.day))) };
  void day;
  const fs = radarFindings(c, c.products, defaultConfig());
  const conv = fs.filter((f) => f.rule === "traffic_conversion");
  assert.deepEqual(conv.map((f) => f.product?.model), ["Tapo C230"]);
  const sales = fs.filter((f) => f.rule === "sales_change");
  assert.deepEqual(sales.map((f) => f.product?.model), ["Tapo C230"]);
  assert.match(sales[0].evidence, /\+150 %/);
});

test("sort: risks, then opportunities, then insights", () => {
  const c = cat();
  const types = sortFindings(radarFindings(c, c.products)).map((f) => f.type);
  assert.deepEqual(types, [...types].sort((a, b) => ["risk", "opportunity", "insight"].indexOf(a) - ["risk", "opportunity", "insight"].indexOf(b)));
});

test("the most serious case comes first: lowest rating, furthest price", () => {
  const f = (rule, value, model) => ({ type: "risk", rule, value, product: { model } });
  const order = (l) => sortFindings(l).map((x) => x.product.model);
  assert.deepEqual(order([f("low_rating", 3.9, "a"), f("low_rating", 2.1, "b")]), ["b", "a"]);
  assert.deepEqual(order([f("price_outlier", 310, "a"), f("price_outlier", 10, "b")]), ["b", "a"]);
  assert.deepEqual(order([f("price_above", 12, "a"), f("price_above", 40, "b")]), ["b", "a"]);
});
