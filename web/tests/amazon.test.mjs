import { test } from "node:test";
import assert from "node:assert/strict";
import { normaliseAmazon, asinSummary, totals, delta } from "../js/data/amazon.js";

const day = (d) => `2026-11-${String(d).padStart(2, "0")}T00:00:00+00:00`;
const raw = {
  daily: [
    ...[22, 23, 24, 25, 26, 27, 28].map((d) => ({ account: "spain", asin: "B1", day: day(d), ordered_revenue: 10, ordered_units: 1, glance_views: 10, net_ppm: 0.2, sellable_on_hand_units: d })),
    ...[15, 16, 17, 18, 19, 20, 21].map((d) => ({ account: "spain", asin: "B1", day: day(d), ordered_revenue: 5, ordered_units: 1, glance_views: 10 })),
    { account: "es", asin: "B2", day: day(28), ordered_revenue: 100, ordered_units: 2, glance_views: null },
  ],
  items: [{ asin: "B1", model: "Tapo C200", brand: "Tapo", mapping_method: "wtb_link", sales_rank: 12 }],
  access: [{ account: "spain", report_key: "traffic", status: "DONE" }],
};

test("summary per ASIN over the last 7 days vs previous 7", () => {
  const az = normaliseAmazon(raw);
  assert.deepEqual(az.accounts, ["es", "spain"]);
  const { rows } = asinSummary(az, { days: 7 });
  assert.equal(rows[0].asin, "B2");
  const b1 = rows.find((r) => r.asin === "B1");
  assert.equal(b1.revenue, 70); assert.equal(b1.prevRevenue, 35); assert.equal(b1.onHand, 28);
  assert.equal(b1.conversion, 0.1); assert.equal(b1.model, "Tapo C200");
  assert.equal(rows.find((r) => r.asin === "B2").mapping, "unmapped");
  const t = totals(rows);
  assert.equal(t.revenue, 170); assert.equal(delta(70, 35), 1);
  assert.equal(asinSummary(az, { days: 7, account: "es" }).rows.length, 1);
});

test("no data", () => {
  assert.equal(normaliseAmazon(null), null);
  assert.deepEqual(asinSummary(normaliseAmazon({}), {}).rows, []);
});

test("vendor catalog + stock fill Amazon listings without page data", async () => {
  const { attachAmazonVendor } = await import("../js/data/amazon.js");
  const { contentScore, retailerIndicators } = await import("../js/data/scoring.js");
  const az = normaliseAmazon({
    daily: [
      { account: "spain", asin: "B1", day: day(27), sellable_on_hand_units: 0 },
      { account: "spain", asin: "B1", day: day(28), sellable_on_hand_units: 0 },
      { account: "es", asin: "B1", day: day(28), sellable_on_hand_units: 5 },
      { account: "es", asin: "B2", day: day(28), sellable_on_hand_units: 0 },
    ],
    items: [{ asin: "B1", title: "TP-Link Tapo C200 cámara", image_count: 7, bullet_count: 5 }],
  });
  const product = { model: "Tapo C200" };
  const l1 = { retailer: "Amazon", asin: "b1", listing_id: 1, product, obs: null };
  const l2 = { retailer: "Amazon", asin: "B2", listing_id: 2, product, obs: null };
  const own = { retailer: "Amazon", asin: "B1", listing_id: 3, product, obs: { price: 30, title: "x" } };
  const other = { retailer: "PcComponentes", asin: "B1", listing_id: 4, product, obs: null };
  assert.equal(attachAmazonVendor([l1, l2, own, other], az), 3);
  assert.equal(own.obs.title, "x"); assert.equal(own.obs.availability, "in_stock");   // own data kept, gaps filled
  assert.equal(l1.obs.availability, "in_stock"); assert.equal(l1.obs.image_count, 7);
  assert.equal(l1.obs.method, "amazon_vendor"); assert.equal(l1.obs.price, undefined);
  assert.equal(l2.obs.availability, "out_of_stock"); assert.equal(l2.obs.title, null);
  assert.equal(own.obs.method, undefined); assert.equal(other.obs, null);
  assert.equal(contentScore(l1), null);   // Vendor data is not the page
});

test("hourly Pricing API fills Buy Box; vendor catalog and page reads add the rest", async () => {
  const { attachAmazonVendor, attachAmazonPricing } = await import("../js/data/amazon.js");
  const { attachAmazonPages } = await import("../js/data/amazonPages.js");
  const { contentScore } = await import("../js/data/scoring.js");
  const obs = (asin, buybox) => ({ method: "spapi_pricing", price: 24.9, availability: "in_stock",
    data_observed_at: "2026-12-16T15:00:00Z", extra: JSON.stringify({ buybox, offers: 3, lowest_price: 22 }) });
  const product = { model: "Tapo C200" };
  const l1 = { retailer: "Amazon", asin: "B1", listing_id: 1, product, obs: obs("B1", "amazon") };
  const l2 = { retailer: "Amazon", asin: "B2", listing_id: 2, product, obs: obs("B2", "third_party") };
  attachAmazonPages([l1, l2], { rows: [{ asin: "B2", dataAt: new Date("2026-12-10"), rating: 4.5, rating_count: 20, buybox: "brand" }] });
  attachAmazonVendor([l1, l2], normaliseAmazon({ items: [{ asin: "B1", title: "Tapo C200", image_count: 6, bullet_count: 5 }] }));
  assert.equal(attachAmazonPricing([l1, l2]), 2);
  assert.equal(l1.amazon.buybox, "amazon"); assert.equal(l2.amazon.buybox, "third_party");   // newer than the page read
  assert.equal(l2.obs.rating, 4.5); assert.equal(l2.obs.review_count, 20); assert.equal(l2.obs.price, 24.9);
  assert.equal(l1.obs.image_count, 6); assert.equal(l1.obs.content_from, "amazon_vendor"); assert.equal(contentScore(l1), null);   // Vendor data is not the page
});

test("Buy Box held by TP-Link España Oficial is the brand's, also in readings stored as third party", async () => {
  const { attachAmazonPricing } = await import("../js/data/amazon.js");
  const obs = (id) => ({ method: "spapi_pricing", data_observed_at: "2026-12-21T08:00:00Z",
    extra: { buybox: "third_party", buybox_seller_id: id, offers: 3, lowest_price: 39.66 } });
  const ls = [{ retailer: "Amazon", asin: "B0DFFPYNC7", obs: obs("A3PETVL2VD28UK") },
              { retailer: "Amazon", asin: "B0X", obs: obs("AOTHER") }];
  assert.equal(attachAmazonPricing(ls), 2);
  assert.equal(ls[0].amazon.buybox, "brand");
  assert.equal(ls[0].amazon.buybox_seller, "TP-Link España Oficial");
  assert.equal(ls[1].amazon.buybox, "third_party");
  assert.equal(ls[1].amazon.buybox_seller, "AOTHER");
});

test("no comparison with a previous period that has fewer days of data", () => {
  const rows = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ account: "es", asin: "B1", day: day(from + i), ordered_revenue: 10 }));
  const { rows: [r] } = asinSummary(normaliseAmazon({ daily: rows(20, 28) }), { days: 7 });
  assert.equal(r.revenue, 70); assert.equal(r.prevRevenue, null); assert.equal(totals([r]).prevRevenue, null);
  assert.equal(asinSummary(normaliseAmazon({ daily: rows(15, 28) }), { days: 7 }).rows[0].prevRevenue, 70);
});

test("a recent 'no offers' from the Pricing API is not replaced by an older page or by 1P stock", async () => {
  const { attachAmazonVendor, attachAmazonPricing } = await import("../js/data/amazon.js");
  const { attachAmazonPages } = await import("../js/data/amazonPages.js");
  const l = { retailer: "Amazon", asin: "B1", obs: { method: "spapi_pricing", price: null, availability: "out_of_stock",
    data_observed_at: "2026-12-21T10:00:00Z", extra: { buybox: "none", offers: 0 } } };
  attachAmazonPages([l], { rows: [{ asin: "B1", dataAt: new Date("2026-12-20T10:00:00Z"), price: 49.99, availability_status: "in_stock",
    title: "Tapo C200", buybox: "amazon" }] });
  attachAmazonVendor([l], normaliseAmazon({ daily: [{ account: "es", asin: "B1", day: day(28), sellable_on_hand_units: 5 }] }));
  attachAmazonPricing([l]);
  assert.equal(l.obs.price, null); assert.equal(l.obs.availability, "out_of_stock"); assert.equal(l.obs.title, "Tapo C200");
  assert.equal(l.amazon.buybox, "none");
});
