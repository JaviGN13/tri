import { test } from "node:test";
import assert from "node:assert/strict";
import { normalisePages, pageTotals, buyboxOf, contentGaps, attachAmazonPages } from "../js/data/amazonPages.js";

const base = { data_observed_at: "2026-12-04T10:00:00+00:00", last_status: "ok", has_buybox: true, has_aplus: true,
  image_count: 7, bullet_count: 5, has_video: true };
const raw = {
  pages: [
    { ...base, asin: "A1", price: "49.99", sold_by_amazon: true, buybox_seller: "Amazon", rating: 4.6, rating_count: 100,
      rating_histogram: '{"5":80,"4":10,"3":5,"2":2,"1":3}', other_offers_count: 13 },
    { ...base, asin: "A2", price: 927.99, sold_by_amazon: false, buybox_seller: "TP-Link España Oficial", rating: 4.0, rating_count: 300 },
    { ...base, asin: "A3", price: 20, sold_by_amazon: false, buybox_seller: "MegaMobile", has_aplus: false, image_count: 3 },
    { ...base, asin: "A4", has_buybox: false, availability_status: "out_of_stock" },
    { asin: "A5", last_status: "captcha", data_observed_at: null },
  ],
  offers: [{ asin: "A1", position: 1, price: "47.99", seller: "X" }, { asin: "A1", position: 0, price: "49.99", is_buybox: true }],
  reviews: [{ asin: "A1", review_id: "R1", rating: 1, review_date: new Date().toISOString().slice(0, 10) },
            { asin: "A1", review_id: "R2", rating: 5, review_date: "2024-01-01" }],
  history: [{ asin: "A1", observed_at: "2026-12-01T10:00:00+00:00", price: 59.99 },
            { asin: "A1", observed_at: "2026-12-04T10:00:00+00:00", price: 49.99 }],
};

test("Buy Box owner and content gaps", () => {
  assert.equal(buyboxOf(raw.pages[0]), "amazon");
  assert.equal(buyboxOf(raw.pages[1]), "brand");
  assert.equal(buyboxOf(raw.pages[2]), "third_party");
  assert.equal(buyboxOf(raw.pages[3]), "none");
  assert.equal(buyboxOf(raw.pages[4]), "unread");
  assert.deepEqual(contentGaps(raw.pages[2]), ["Sin A+", "3 imágenes"]);
  assert.deepEqual(contentGaps(raw.pages[4]), []);
});

test("normalise joins offers, reviews and history; price change vs previous read", () => {
  const ap = normalisePages(raw);
  const a1 = ap.rows.find((r) => r.asin === "A1");
  assert.equal(a1.price, 49.99);
  assert.deepEqual(a1.offers.map((o) => o.position), [0, 1]);
  assert.equal(a1.offers[1].price, 47.99);
  assert.equal(a1.rating_histogram["5"], 80);
  assert.equal(a1.reviews[0].review_id, "R1");
  assert.ok(Math.abs(a1.priceChange - (49.99 - 59.99) / 59.99) < 1e-9);
  assert.equal(normalisePages({ pages: [] }), null);
});

test("totals count only pages that were read", () => {
  const t = pageTotals(normalisePages(raw).rows);
  assert.equal(t.asins, 5);
  assert.equal(t.read, 4);
  assert.deepEqual([t.amazon, t.brand, t.thirdParty, t.noBuybox, t.outOfStock], [1, 1, 1, 1, 1]);
  assert.equal(t.badRecent, 1);
  assert.ok(Math.abs(t.rating - (4.6 * 100 + 4.0 * 300) / 400) < 1e-9);
});

test("Amazon A+ content counts as the description for a complete page", async () => {
  const { isCompletePage, contentScore } = await import("../js/data/scoring.js");
  const page = { asin: "B0CS6TWC4C", dataAt: 1, data_observed_at: "2026-12-17T22:10:51Z", title: "Mercusys Halo H1500X (2-Pack) Sistema WiFi 6 Mesh",
    image_count: 7, bullet_count: 6, description_chars: 0, has_aplus: true, has_video: false };
  const listing = () => ({ retailer: "Amazon", asin: "B0CS6TWC4C", listing_id: 1, product: { model: "Halo H1500X" } });
  // Page read only (no other source).
  const a = listing();
  attachAmazonPages([a], { rows: [page] });
  assert.equal(a.obs.has_aplus, true);
  assert.ok(isCompletePage(a));
  // Title 15 + 7 images 25 + A+ as description 20 + 6 bullets as specs 15 + A+ 15, out of 85 + A+ 15 (no Brand Story read).
  assert.equal(contentScore(a), (100 * (15 + 25 + 20 + 15 + 15)) / 100);
  // Hourly price already there: the page read fills content, A+ included.
  const b = { ...listing(), obs: { price: 74.19 } };
  attachAmazonPages([b], { rows: [page] });
  assert.ok(isCompletePage(b));
  // Without A+ an empty description still fails.
  const c = listing();
  attachAmazonPages([c], { rows: [{ ...page, has_aplus: false }] });
  assert.equal(isCompletePage(c), false);
});

test("A+ and Brand Story from the PC page read reach the scorecard indicators", async () => {
  const { retailerIndicators } = await import("../js/data/scoring.js");
  const base = { dataAt: 1, data_observed_at: "2026-12-17T22:10:51Z", title: "Tapo C200", image_count: 7, bullet_count: 6, description_chars: 0 };
  const rows = [{ ...base, asin: "A1", has_aplus: true, has_brand_story: true }, { ...base, asin: "A2", has_aplus: true, has_brand_story: false }];
  const product = { model: "Tapo C200", brand: "Tapo" };
  const listings = ["A1", "A2"].map((asin, i) => ({ retailer: "Amazon", asin, listing_id: i, product, clean_url: `https://www.amazon.es/dp/${asin}` }));
  attachAmazonPages(listings, { rows });
  assert.equal(listings[1].obs.has_brand_story, false);
  const m = retailerIndicators([{ ...product, variants: [{ listings }] }], "Amazon");
  assert.equal(m.aplus, 1);
  assert.equal(m.brandStory, 0.5);
});

test("A+ and Brand Story score only where the retailer shows them", async () => {
  const { contentScore, aplusOf } = await import("../js/data/scoring.js");
  const product = { model: "Tapo C200" };
  const obs = { title: "Tapo C200", image_count: 6, description_chars: 600, bullet_count: 0, has_specs: true, has_video: false };
  // Amazon: A+ yes, Brand Story no -> out of 85 + 15 + 10.
  const az = { retailer: "Amazon", product, obs: { ...obs, has_aplus: true, has_brand_story: false } };
  assert.equal(contentScore(az), (100 * (15 + 25 + 20 + 15 + 15)) / 110);
  // Tapo store: A+ = official Detalles page embedded (page read extras).
  const tapo = { retailer: "Tienda Oficial Tapo", product, obs: { ...obs, extra: { official_details_embedded: true } } };
  assert.equal(aplusOf(tapo), true);
  assert.equal(contentScore(tapo), (100 * (15 + 25 + 20 + 15 + 15)) / 100);
  const tapoNo = { retailer: "Tienda Oficial Tapo", product, obs: { ...obs, extra: '{"sku":"X"}' } };
  assert.equal(aplusOf(tapoNo), false);
  assert.equal(contentScore(tapoNo), (100 * 75) / 100);
  // Any other retailer: not applicable, no penalty.
  const pcc = { retailer: "PcComponentes", product, obs: { ...obs, has_aplus: true } };
  assert.equal(aplusOf(pcc), null);
  assert.equal(contentScore(pcc), (100 * 75) / 85);
});

test("content in another language: A+, Brand Story and images", async () => {
  const { langOf, langIssues } = await import("../js/data/amazonPages.js");
  const p = { ...base, asin: "L1", aplus_lang: "en", aplus_lang_checked: 3, aplus_lang_total: 4,
    aplus_lang_foreign: '[{"kind":"image","lang":"en","url":"https://m.media-amazon.com/images/S/x.jpg","sample":"Night vision"}]',
    brand_story_lang: "es", images_lang: "mixed", images_lang_foreign: [{ kind: "image", lang: "it" }] };
  assert.equal(langOf(p, "aplus").label, "Inglés");
  assert.equal(langOf(p, "aplus").foreign.length, 1);
  assert.equal(langOf(p, "brand_story").tone, "ok");
  assert.equal(langOf({ ...base }, "aplus"), null);       // not checked yet: no verdict, no gap
  assert.deepEqual(langIssues(p), ["A+ en inglés", "Imágenes en italiano"]);
  assert.ok(contentGaps(p).includes("A+ en inglés"));
  const t = pageTotals(normalisePages({ pages: [p, { ...base, asin: "L2" }] }).rows);
  assert.equal(t.foreignContent, 1);
});
