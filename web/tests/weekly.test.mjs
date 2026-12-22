import test from "node:test";
import assert from "node:assert/strict";
import { weeklyChanges } from "../js/data/weekly.js";
import { xlsxParts } from "../js/core/xlsx.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const day = (n) => new Date(NOW - n * 86400000).toISOString();
const product = { id: 1, model: "Archer AX55", variants: [] };
const cat = { products: [product], amazon: null };
const ev = (topic, days, extra = {}) => ({ topic, occurred_at: day(days), retailer: "Amazon.es", listing_id: 10, product_id: 1, model: "Archer AX55",
  title: "Archer AX55: x", severity: "info", old_value: null, new_value: null, ...extra });
const run = (events, opts = {}) => weeklyChanges(events, cat, cat.products, { now: NOW, ...opts });

test("several price moves of one offer give one net line", () => {
  const { rows } = run([ev("price_rise", 1, { old_value: "80", new_value: "90" }), ev("price_drop", 4, { old_value: "100", new_value: "80" })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "price_down");
  assert.equal(Math.round(rows[0].pct), -10);
  assert.equal(rows[0].moves, 2);
});

test("small net changes and changes that were undone are only counted", () => {
  const r = run([ev("price_drop", 4, { old_value: "100", new_value: "80" }), ev("price_rise", 1, { old_value: "80", new_value: "99" }),
    ev("out_of_stock", 3), ev("back_in_stock", 2)]);
  assert.deepEqual([r.rows.length, r.undone], [0, 2]);
});

test("events older than a week, other retailers and unknown topics are left out", () => {
  const events = [ev("out_of_stock", 9), ev("out_of_stock", 1, { retailer: "FNAC" }), ev("source_stopped", 1), ev("out_of_stock", 1)];
  assert.equal(run(events, { retailer: "Amazon.es" }).rows.length, 1);
});

test("offers without a product are kept only when no product filter is on", () => {
  const events = [ev("out_of_stock", 1, { product_id: null })];
  assert.equal(run(events).rows.length, 1);
  assert.equal(run(events, { all: false }).rows.length, 0);
});

test("the Excel file keeps text as text, numbers as numbers and valid XML", async () => {
  const parts = xlsxParts([{ name: "Hoja [1]", columns: [{ label: "A", key: "a" }, { label: "B", key: "b" }], rows: [{ a: "=1+1 <&>\u0001", b: 2.5 }] }]);
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 3, 4]);
  assert.ok(text.includes("=1+1 &lt;&amp;&gt;</t>"));
  assert.ok(!text.includes("<f>"));
  assert.ok(text.includes('<c r="B2"><v>2.5</v></c>'));
  assert.ok(text.includes('sheet name="Hoja  1 "'));
});
