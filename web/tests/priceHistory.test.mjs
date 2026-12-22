import test from "node:test";
import assert from "node:assert/strict";
import { pageHistory, productHistory, chartSeries, byPack, valueAt } from "../js/data/priceHistory.js";
import { niceTicks, spread } from "../js/core/lineChart.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const ago = (d) => new Date(NOW - d * 86400000).toISOString();
const row = (from, to, price, extra = {}) => ({ listing_id: 1, source: "pc", observation_id: 100 - from, price, availability: "in_stock", seller: null, first_seen_at: ago(from), last_seen_at: ago(to), ...extra });
const listing = { listing_id: 1, retailer: "MediaMarkt", obs: null, variant: null };

test("a wait longer than 36 h breaks the line and those days are not read", () => {
  const x = pageHistory(listing, [row(10, 8, 50), row(7.9, 7, 45), row(2, 0, 45)], NOW);
  assert.equal(x.segments.length, 2);
  assert.equal(valueAt(x, NOW - 9 * 86400000).price, 50);
  assert.equal(valueAt(x, NOW - 5 * 86400000), null);
  assert.equal(x.daysRead, 7);   // 12-15 December and 20-22 December
  assert.equal(x.complete, false);
});

test("the minimum of 30 days needs 27 read days, and ignores older and sold-out prices", () => {
  const x = pageHistory(listing, [row(60, 40, 10), row(39.9, 20, 50, { seller: "Tercero" }), row(19.9, 10, 20, { availability: "out_of_stock" }), row(9.9, 0, 55)], NOW);
  assert.deepEqual([x.min.price, x.min.seller, x.complete, x.daysRead], [50, "Tercero", true, 30]);
});

test("a price far off the reference is left out and counted", () => {
  const variant = { packSize: 1, listings: [] };
  const l = { ...listing, variant, obs: { price: 50, recommended_price: 60 } };
  variant.listings.push(l);
  const x = pageHistory(l, [row(5, 3, 947), row(2.9, 0, 50)], NOW);
  assert.deepEqual([x.outliers, x.current.price, x.segments.length], [1, 50, 1]);
});

test("each page uses the source read last; the chart takes one page per retailer", () => {
  const other = { ...listing, listing_id: 2 };
  const rows = [row(9, 8, 70, { source: "old" }), row(3, 0, 50), row(1, 0, 60, { listing_id: 2 })];
  const all = productHistory([listing, other, { ...listing, listing_id: 3 }], rows, NOW);
  assert.deepEqual(all.map((x) => x.current.price), [50, 60]);
  assert.deepEqual(chartSeries(all).map((x) => x.listing.listing_id), [1]);
});

test("axis steps are round and labels never overlap", () => {
  assert.deepEqual(niceTicks(23, 58), [20, 30, 40, 50, 60]);
  const ys = spread([100, 102, 101], 15, 0, 110);
  const sorted = [...ys].sort((a, b) => a - b);
  assert.ok(sorted[1] - sorted[0] >= 15 && sorted[2] - sorted[1] >= 15 && sorted[2] <= 110);
});

test("packs of different sizes are never drawn together", () => {
  const two = (id, retailer, packSize) => ({ listing: { listing_id: id, variant: { packSize } }, retailer, daysRead: 1, segments: [[{ t: 0, price: 1 }]] });
  const groups = byPack([two(1, "Amazon", 1), two(2, "Amazon", 2), two(3, "MediaMarkt", 2)]);
  assert.deepEqual(groups.map((g) => [g.pack, g.lines.length]), [[2, 2], [1, 1]]);
});
