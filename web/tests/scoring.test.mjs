// Run: node --test web/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalogue } from "../js/data/model.js";
import { productScore, retailerScores, summaryScores, setScoringCatalogue, priceOutlier, reviewStats, priceScore, trustScore, contentScore, referencePrice, titleHasModel, priceRatio, indicators, isAvailable, presenceFor, PRESENCE_POINTS } from "../js/data/scoring.js";
import { coverageByRetailer, hasData, reasonOf, statusOf } from "../js/data/coverage.js";

const variant = (o) => ({ brand: "Tapo", section: "Smart Home", category: "Cámaras", pack_size: 1, wtb_status: "has_links",
  product_id: 1, canonical_product_id: 1, model: "Tapo C230", web_model: "Tapo C230", ...o });
const listing = (id, retailer, o = {}) => ({ listing_id: id, variant_id: 1, retailer, found_on: "both", link_type: "product",
  original_url: `https://x/${id}`, is_official_store: retailer === "Tienda Oficial Tapo", ...o });

const at = (cat, r) => cat.listings.find((l) => l.retailer === r);

function catalogue(observations) {
  return buildCatalogue({
    variants: [variant({ variant_id: 1 })],
    listings: [listing(1, "Tienda Oficial Tapo"), listing(2, "Alcampo"), listing(3, "MediaMarkt"), listing(4, "FNAC")],
    observations,
  });
}

const OBS = [
  { listing_id: 1, last_status: "ok", price: 32.99, regular_price: 34.99, recommended_price: 46.99, availability: "in_stock",
    rating: 4.67, review_count: 12, title: "Tapo C230 - Cámara Wi-Fi", image_count: 9, description_chars: 1279, has_specs: true, has_video: false },
  { listing_id: 2, last_status: "ok", price: 51.7, availability: "out_of_stock", rating: null, review_count: 0,
    title: "Cámara TP-LINK Tapo C230", image_count: 3, description_chars: 200, has_specs: true, has_video: false },
  { listing_id: 3, last_status: "no_source", last_status_detail: "Bloquea el acceso automatizado. Siguiente paso: KAM." },
  { listing_id: 4, last_status: "blocked", last_status_detail: "HTTP 403" },
];

test("price: PVPR is the reference; at or below = 100, 4 points per 1 % above", () => {
  const cat = catalogue(OBS.map((o) => ({ ...o, availability: o.availability && "in_stock" })));
  const tapo = at(cat, "Tienda Oficial Tapo"), alcampo = at(cat, "Alcampo");
  assert.deepEqual(referencePrice(tapo.variant), { value: 46.99, basis: "PVPR de la tienda oficial" });
  assert.equal(priceScore(tapo), 100);
  const pct = (51.7 / 46.99 - 1) * 100;
  assert.ok(Math.abs(priceScore(alcampo) - (100 - pct * 4)) < 1e-9);
  assert.equal(priceScore(at(cat, "MediaMarkt")), null, "no price read = no score");
});

test("price: without PVPR or another retailer there is no reference", () => {
  const cat = catalogue([{ listing_id: 2, last_status: "ok", price: 50, review_count: 0, title: "x", image_count: 1, description_chars: 1 }]);
  assert.equal(priceScore(cat.listings.find((l) => l.retailer === "Alcampo")), null);
});

test("trust: rating and volume, zero reviews = 0, unknown = null", () => {
  const cat = catalogue(OBS);
  const t = trustScore(at(cat, "Tienda Oficial Tapo"));
  const expected = 100 * (0.6 * ((4.67 - 3) / 2) + 0.4 * (Math.log10(13) / Math.log10(101)));
  assert.ok(Math.abs(t - expected) < 1e-9);
  assert.equal(trustScore(at(cat, "Alcampo")), 0);
  assert.equal(trustScore(at(cat, "MediaMarkt")), null);
});

test("content: points per signal", () => {
  const cat = catalogue(OBS);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  near(contentScore(at(cat, "Tienda Oficial Tapo")), (100 * (15 + 25 * (6 / 6) + 20 + 15 + 0)) / 85);
  near(contentScore(at(cat, "Alcampo")), (100 * (15 + 25 * (3 / 6) + 10 + 15 + 0)) / 85);
  assert.equal(contentScore(at(cat, "FNAC")), null);
  assert.ok(titleHasModel("Deco BE65(Pack de 3) | Wi-Fi 7", "Deco BE65"));
  assert.ok(!titleHasModel("Repetidor RE200", "RE450"));
});

test("product and retailer scores only average pillars with data and count coverage", () => {
  const cat = catalogue(OBS);
  const p = cat.products[0];
  const all = productScore(p, cat.retailers);
  assert.notEqual(all.price, null);
  assert.equal(all.basis, 4);
  const mm = productScore(p, cat.retailers, "MediaMarkt");
  assert.equal(mm.price, null);
  assert.equal(mm.trust, null);
  assert.equal(mm.basis, 1);
  const rows = Object.fromEntries(retailerScores(cat.products, cat.retailers).map((r) => [r.retailer, r]));
  assert.equal(rows["Tienda Oficial Tapo"].withData.trust, 1);
  assert.equal(rows.MediaMarkt.withData.price, 0);
});

test("coverage: data per pillar and why it is missing", () => {
  const cat = catalogue(OBS);
  const rows = Object.fromEntries(coverageByRetailer(cat.listings, cat.retailers).map((r) => [r.retailer, r]));
  assert.equal(rows.Alcampo.price, 1);
  assert.equal(rows.MediaMarkt.price, 0);
  assert.match(rows.MediaMarkt.mainGap, /Bloquea/);
  assert.equal(rows.FNAC.statuses.blocked, 1);
  const noObs = buildCatalogue({ variants: [variant({ variant_id: 1 })], listings: [listing(9, "Carrefour")] }).listings[0];
  assert.equal(hasData(noObs, "price"), false);
  assert.match(reasonOf(noObs), /no visitada/i);
});

test("trust stars: rating weighted by reviews, total reviews, a page counted once, null without reviews", () => {
  const l = (id, url, rating, review_count) => ({ listing_id: id, obs: { page_url: url, rating, review_count } });
  const s = reviewStats([l(1, "a", 5, 10), l(2, "b", 4, 30), l(3, "a", 5, 10), l(4, "c", null, 0)]);
  assert.equal(s.count, 40);
  assert.ok(Math.abs(s.rating - 4.25) < 1e-9);
  assert.deepEqual(reviewStats([l(1, "a", null, 0)]), { rating: null, count: 0 });
  assert.equal(reviewStats([{ listing_id: 1, obs: null }]), null);

  const cat = catalogue(OBS);
  const p = cat.products[0];
  const tapo = productScore(p, cat.retailers, "Tienda Oficial Tapo").reviews;
  assert.deepEqual(tapo, { rating: 4.67, count: 12 });
  const fnac = productScore(p, cat.retailers, "FNAC").reviews;
  assert.equal(fnac, null, "blocked page: no stars, not zero");
  const rows = retailerScores(cat.products, cat.retailers);
  assert.deepEqual(rows.find((r) => r.retailer === "Alcampo").reviews, { rating: null, count: 0 });
});

test("indicators: assortment, price index, stock, content, reviews per scope; search stays pending", async () => {
  const { productIndicators, retailerIndicators, isCompletePage } = await import("../js/data/scoring.js");
  const cat = catalogue(OBS);
  const p = cat.products[0];
  const m = productIndicators(p, cat.retailers);
  assert.equal(m.assortment, 1, "every retailer has a product page");
  assert.equal(m.search, null);
  // Tapo at PVPR reference: 32.99/46.99; Alcampo is out of stock: its price does not count
  assert.ok(Math.abs(m.priceIndex - (32.99 / 46.99) * 100) < 1e-9);
  assert.equal(m.erosion, 1);
  assert.equal(m.stock, 0.5);
  assert.equal(m.video, 0);
  assert.equal(m.complete, 0.5, "Tapo page complete, Alcampo too few images");
  assert.equal(m.reviews, 12);
  assert.equal(m.buybox, null, "no Amazon page read = no Buy Box value");
  assert.ok(isCompletePage(at(cat, "Tienda Oficial Tapo")));
  const mm = retailerIndicators(cat.products, "MediaMarkt");
  assert.equal(mm.priceIndex, null);
  assert.equal(mm.stock, null);
  assert.equal(mm.assortment, 1);
});

test("Amazon page reads attach to Amazon listings: Buy Box and, when the page reader had nothing, its values", async () => {
  const { attachAmazonPages, normalisePages } = await import("../js/data/amazonPages.js");
  const { productIndicators, priceScore } = await import("../js/data/scoring.js");
  const cat = buildCatalogue({
    variants: [variant({ variant_id: 1 })],
    listings: [listing(1, "Tienda Oficial Tapo"), listing(5, "Amazon", { asin: "B0TEST" })],
    observations: [OBS[0], { listing_id: 5, last_status: "no_source", last_status_detail: "captcha" }],
  });
  const pages = normalisePages({ pages: [{ asin: "B0TEST", data_observed_at: "2026-12-10 10:00:00", has_buybox: true,
    sold_by_amazon: false, buybox_seller: "Otra Tienda SL", price: 40, rating: 4.5, rating_count: 300, image_count: 8,
    has_video: true, availability_status: "in_stock", title: "TP-Link Tapo C230" }] });
  assert.equal(attachAmazonPages(cat.listings, pages), 1);
  const az = cat.listings.find((l) => l.retailer === "Amazon");
  assert.equal(az.amazon.buybox, "third_party");
  assert.equal(az.obs.price, 40);
  assert.equal(az.obs.method, "amazon_pages");
  assert.equal(priceScore(az), null, "a third-party seller's price is not ours");
  const m = productIndicators(cat.products[0], cat.retailers);
  assert.equal(m.buybox, 0);
  assert.equal(m.buyboxBase, 1);
  assert.equal(m.reviews, 312);
});

test("stock: limited availability counts as in stock (PC reader writes 'limited')", () => {
  assert.ok(isAvailable("limited") && isAvailable("in_stock"));
  assert.ok(!isAvailable("in_store_only") && !isAvailable("out_of_stock"));
  const cat = catalogue([{ listing_id: 2, last_status: "ok", price: 40, availability: "limited" },
    { listing_id: 3, last_status: "ok", price: 41, availability: "out_of_stock" }]);
  const m = indicators([], cat.listings);
  assert.equal(m.stock, 0.5);
});

test("price: a price far from the reference is an outlier, kept out of score and index", () => {
  const cat = catalogue([{ listing_id: 1, last_status: "ok", price: 30, recommended_price: 30 },
    { listing_id: 2, last_status: "ok", price: 284 }, { listing_id: 3, last_status: "ok", price: 33 }]);
  const lm = at(cat, "Alcampo");
  assert.ok(priceRatio(lm).outlier);
  assert.equal(priceScore(lm), null);
  const m = indicators([], cat.listings);
  assert.equal(m.priceOutliers, 1);
  assert.equal(m.priceIndexBase, 2);
  assert.ok(m.priceIndex < 120);
});

test("price: without the official store's PVPR, the median PVPR is used (one wrong PVPR does not move it)", () => {
  const cat = catalogue([{ listing_id: 2, last_status: "ok", price: 40, recommended_price: 45 },
    { listing_id: 3, last_status: "ok", price: 41, recommended_price: 46 }, { listing_id: 4, last_status: "ok", price: 42, recommended_price: 400 }]);
  assert.deepEqual(referencePrice(at(cat, "Alcampo").variant), { value: 46, basis: "PVPR (mediana de las tiendas)" });
});

test("coverage: data older than 7 days is stale", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const cat = catalogue([{ listing_id: 2, last_status: "ok", price: 40, data_observed_at: "2026-12-01T10:00:00Z" },
    { listing_id: 3, last_status: "ok", price: 40, data_observed_at: "2026-12-16T10:00:00Z" }]);
  assert.equal(statusOf(at(cat, "Alcampo"), now), "stale");
  assert.equal(statusOf(at(cat, "MediaMarkt"), now), "ok");
});

test("presence: a product page found by search counts like an official one; WTB quality is separate", () => {
  const cat = buildCatalogue({
    variants: [variant({ variant_id: 1 })],
    listings: [listing(1, "Alcampo", { found_on: "both", link_type: "product" }),
      listing(2, "MediaMarkt", { found_on: "search", link_type: "product" }),
      listing(3, "FNAC", { found_on: "both", link_type: "search" })],
    observations: [],
  });
  const m = indicators([], cat.listings);
  assert.equal(m.wtb, 0.5, "1 of 2 official links goes to a product page");
  const p = cat.products[0];
  assert.equal(presenceFor(p, "MediaMarkt"), presenceFor(p, "Alcampo"));
  assert.equal(presenceFor(p, "FNAC"), PRESENCE_POINTS.generic);
});

test("content: Keywords = average share of titles with each generic priority-A keyword", async () => {
  const { setScoringKeywords } = await import("../js/data/scoring.js");
  setScoringKeywords([
    { keyword: "cámara wifi", priority: "A", categories: ["Cámaras"] },
    { keyword: "cámara exterior", priority: "A", categories: ["Cámaras"] },
    { keyword: "router wifi 7", priority: "A", categories: ["Routers"] },
    { keyword: "cámara tapo", priority: "A", brand: true, categories: ["Cámaras"] },
    { keyword: "cámara bebé", priority: "B", categories: ["Cámaras"] },
  ]);
  const cat = catalogue(OBS);
  const m = indicators([], cat.listings);
  assert.equal(m.keywordsBase, 2, "the router keyword has no titles to check; B keywords do not count");
  assert.equal(m.keywords, 0.25, "«cámara wifi» in half of the titles, «cámara exterior» in none; the brand keyword does not count");
  setScoringKeywords([]);
  assert.equal(indicators([], cat.listings).keywords, null);
});

test("video: MediaMarkt readings only say 'yes', so they stay out of the % and are not scored", async () => {
  const { productIndicators } = await import("../js/data/scoring.js");
  const mm = { listing_id: 3, last_status: "ok", title: "Cámara Tapo C230", image_count: 6, description_chars: 900, has_specs: true };
  const withVideo = catalogue([OBS[0], OBS[1], { ...mm, has_video: true }, OBS[3]]);
  const without = catalogue([OBS[0], OBS[1], { ...mm, has_video: null }, OBS[3]]);
  assert.equal(productIndicators(withVideo.products[0], withVideo.retailers).video, 0, "Tapo and Alcampo have no video");
  assert.equal(productIndicators(withVideo.products[0], withVideo.retailers, "MediaMarkt").video, null, "not 100 %");
  assert.equal(contentScore(at(withVideo, "MediaMarkt")), contentScore(at(without, "MediaMarkt")),
    "seen or not seen, MediaMarkt's video does not move the score");
  assert.equal(contentScore(at(without, "MediaMarkt")), 100, "complete page, unknown video: not penalised");
});

test("model in title: whole code, distinguishing words, TL- and Kit optional, retail remodel names", () => {
  assert.ok(titleHasModel("Amplificador WiFi - TP-Link WA850RE, 300 Mbps", "TL-WA850RE"));
  assert.ok(titleHasModel("TP-Link TL-PA7027PKIT, Plug and Play", "TL-PA7027P KIT"));
  assert.ok(!titleHasModel("TP-Link AV600 Kit Nano Powerline, 500Mbps", "TL-PA4010 KIT"), "'kit' alone is not the model");
  assert.ok(!titleHasModel("Switch TP-Link TL-SG108, 8 puertos", "TL-SG108S"));
  assert.ok(!titleHasModel("Tapo C2000 cámara", "Tapo C200"));
  assert.ok(!titleHasModel("Deco XE75 con protección", "Deco XE75 Pro"));
  assert.ok(titleHasModel("Deco XE75 Pro (3-pack)", "Deco XE75 Pro"));
  assert.ok(!titleHasModel("Cámara TP-Link Tapo TC70", "Tapo C200"));
  assert.ok(titleHasModel("Cámara TP-Link Tapo TC70", "Tapo C200", ["TC70"]));
});

test("price: 'another store' is never the same store, and a retail remodel shares its original's reference", () => {
  const variants = [variant({ variant_id: 1, model: "Tapo C200", web_model: "Tapo C200" }),
    variant({ variant_id: 2, product_id: 2, model: "Tapo C200", web_model: "TC70", retail_equivalent_of: "Tapo C200" })];
  const same = buildCatalogue({ variants: variants.slice(0, 1), listings: [listing(1, "MediaMarkt"), listing(2, "MediaMarkt")],
    observations: [{ listing_id: 1, price: 30 }, { listing_id: 2, price: 30 }] });
  assert.equal(priceScore(same.listings[0]), null);
  const cat = buildCatalogue({ variants, listings: [listing(1, "Tienda Oficial Tapo"), listing(2, "MediaMarkt", { variant_id: 2 })],
    observations: [{ listing_id: 1, price: 27, recommended_price: 40 }, { listing_id: 2, price: 30 }] });
  assert.equal(priceRatio(at(cat, "MediaMarkt")).ratio, 0.75);
});

test("reviews: one page linked with two URLs counts once; an unread rating is unknown", () => {
  const o = { review_count: 10, rating: 4 };
  assert.equal(reviewStats([{ retailer: "X", retailer_product_id: "7", obs: { ...o, page_url: "a" } },
    { retailer: "X", retailer_product_id: "7", obs: { ...o, page_url: "a?x=1" } }]).count, 10);
  assert.equal(trustScore({ obs: { review_count: 10, rating: null } }), null);
});

test("price v1.3: no PVPR or official price = no score; third-party, sold-out and old prices do not count", () => {
  const recent = new Date(Date.now() - 86400000).toISOString(), old = new Date(Date.now() - 8 * 86400000).toISOString();
  const o = (listing_id, more) => ({ listing_id, last_status: "ok", price: 40, availability: "in_stock", data_observed_at: recent, ...more });
  const none = catalogue([o(2), o(3)]);
  assert.equal(priceRatio(at(none, "Alcampo")), null, "the price at another retailer is not a target");
  const cat = catalogue([o(1, { recommended_price: 50 }), o(2, { data_observed_at: old }), o(3, { availability: "out_of_stock" }), o(4)]);
  at(cat, "FNAC").amazon = { buybox: "third_party" };
  assert.deepEqual(["Tienda Oficial Tapo", "Alcampo", "MediaMarkt", "FNAC"].map((r) => priceRatio(at(cat, r)).excluded),
    [null, "stale", "out_of_stock", "third_party"]);
  assert.equal(priceScore(at(cat, "Tienda Oficial Tapo")), 100);
  for (const r of ["Alcampo", "MediaMarkt", "FNAC"]) assert.equal(priceScore(at(cat, r)), null);
  assert.equal(indicators([], cat.listings).priceIndexBase, 1);
});

test("price: without PVPR a wild price is still flagged for review", () => {
  const cat = catalogue([{ listing_id: 2, last_status: "ok", price: 947 }, { listing_id: 3, last_status: "ok", price: 60 },
    { listing_id: 4, last_status: "ok", price: 62 }]);
  assert.equal(priceRatio(at(cat, "Alcampo")), null);
  assert.ok(priceOutlier(at(cat, "Alcampo")));
  assert.equal(indicators([], cat.listings).priceOutliers, 1);
});

test("erosion: share of pages more than 15 % under the PVPR", () => {
  const p = (listing_id, price, more) => ({ listing_id, last_status: "ok", price, ...more });
  const cat = catalogue([p(1, 100, { recommended_price: 100 }), p(2, 84), p(3, 86), p(4, 85)]);
  const m = indicators([], cat.listings);
  assert.equal(m.erosion, 0.25);
  assert.equal(m.erosionBase, 4);
});

/** `n` products linked at one retailer; the first `read` have a full page read. */
function retailerWith(n, read) {
  const ids = Array.from({ length: n }, (_, i) => i + 1);
  return buildCatalogue({
    variants: ids.map((i) => variant({ variant_id: i, product_id: i, canonical_product_id: i, model: `Tapo C${100 + i}`, web_model: `Tapo C${100 + i}` })),
    listings: ids.map((i) => listing(i, "MediaMarkt", { variant_id: i })),
    observations: ids.slice(0, read).map((i) => ({ listing_id: i, last_status: "ok", price: 40, recommended_price: 40, availability: "in_stock",
      rating: 5, review_count: 200, title: `Tapo C${100 + i}`, image_count: 6, description_chars: 600, has_specs: true })),
  });
}

test("sample: a retailer is scored with 10+ pages and 30 % of its pages read; its index needs 3 blocks", () => {
  const row = (n, read) => { const c = retailerWith(n, read); return retailerScores(c.products, ["MediaMarkt"])[0]; };
  assert.equal(row(20, 10).overall, 100);
  const few = row(20, 9);
  assert.equal(few.price, null); assert.equal(few.overall, null); assert.equal(few.presence, 100);
  assert.deepEqual(few.sample.price, { linked: 20, read: 9, scored: 9, enough: false });
  assert.equal(row(40, 11).price, null, "11 of 40 pages is under 30 %");
});

test("sample: judged on the whole catalogue, so a filter keeps the retailer's scores", () => {
  const cat = retailerWith(20, 10);
  setScoringCatalogue(cat.products);
  try {
    assert.equal(retailerScores(cat.products.slice(0, 2), ["MediaMarkt"])[0].overall, 100);
    assert.equal(summaryScores(cat.products.slice(0, 2), ["MediaMarkt"], "MediaMarkt").overall, 100);
  } finally { setScoringCatalogue(null); }
});
