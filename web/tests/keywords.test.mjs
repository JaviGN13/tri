// Run: node --test web/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalogue } from "../js/data/model.js";
import { titleHasKeyword, normaliseKeywords, keywordHealth, healthSummary, weightedCoverage, isBrandKeyword } from "../js/data/keywords.js";

test("title matching ignores accents, Wi-Fi/TP-Link spelling, stop words and simple plurals", () => {
  assert.ok(titleHasKeyword("TP-Link Archer AX55 Router Wi-Fi 6 AX3000", "router wifi 6"));
  assert.ok(titleHasKeyword("Tapo C230 Cámara de vigilancia WiFi exterior", "camaras vigilancia exterior"));
  assert.ok(titleHasKeyword("Router TP Link AX1500", "tp link router"));
  assert.ok(!titleHasKeyword("Router Wi-Fi 6 AX1500", "router wifi 7"));
  assert.ok(!titleHasKeyword(null, "router"));
});

test("health per retailer only checks titles of the keyword's categories; competitor keywords are dropped", () => {
  const cat = buildCatalogue({
    variants: [
      { variant_id: 1, product_id: 1, canonical_product_id: 1, brand: "TP-Link", section: "Redes", category: "Routers", model: "Archer AX55", web_model: "Archer AX55" },
      { variant_id: 2, product_id: 2, canonical_product_id: 2, brand: "Tapo", section: "Smart Home", category: "Cámara de Vigilancia", model: "Tapo C230", web_model: "Tapo C230" },
    ],
    listings: [
      { listing_id: 1, variant_id: 1, retailer: "Amazon", found_on: "both", link_type: "product", original_url: "https://a/1" },
      { listing_id: 2, variant_id: 1, retailer: "Alcampo", found_on: "both", link_type: "product", original_url: "https://a/2" },
      { listing_id: 3, variant_id: 2, retailer: "Amazon", found_on: "both", link_type: "product", original_url: "https://a/3" },
    ],
    observations: [
      { listing_id: 1, last_status: "ok", title: "TP-Link Archer AX55 Router WiFi 6" },
      { listing_id: 2, last_status: "ok", title: "Router TP-Link AX3000" },
      { listing_id: 3, last_status: "ok", title: "Tapo C230 router wifi 6" },
    ],
  });
  const kws = normaliseKeywords([
    { keyword: "router wifi 6", subcategory: "Routers WiFi", priority: "A", keyword_type: "Genérica" },
    { keyword: "router xiaomi", subcategory: "Routers WiFi", priority: "A", keyword_type: "Competidor" },
    { keyword: "termostato wifi", subcategory: "Termostatos inteligentes", priority: "B", keyword_type: "Genérica" },
  ]);
  assert.equal(kws.length, 2);
  const rows = keywordHealth(kws, cat.products, ["Amazon", "Alcampo", "FNAC"]);
  const r6 = rows.find((r) => r.keyword === "router wifi 6");
  assert.deepEqual(r6.cells, { Amazon: { pages: 1, hits: 1 }, Alcampo: { pages: 1, hits: 0 }, FNAC: null });
  assert.equal(rows.find((r) => r.keyword === "termostato wifi").mapped, false);
  const s = healthSummary(rows, ["Amazon", "Alcampo"]);
  assert.deepEqual([s.checked, s.missing, s.per.Alcampo.missing, s.generic, s.per.Amazon.generic, s.brand], [1, 0, 1, 0.5, 1, null]);
});

test("plurals of words ending in -e match both ways", () => {
  assert.ok(titleHasKeyword("Enchufes Inteligentes Tapo P110", "enchufe inteligente"));
  assert.ok(titleHasKeyword("Enchufe Inteligente Tapo P110", "enchufes inteligentes"));
  assert.ok(titleHasKeyword("Repetidores WiFi", "repetidor wifi"));
});

test("coverage weighs demand, and brand keywords are recognised", () => {
  const cell = (hits, pages) => ({ hits, pages });
  assert.equal(weightedCoverage([[{ score: 90 }, cell(1, 10)], [{ score: 10 }, cell(10, 10)], [{ score: 50 }, null]]), 0.19);
  assert.equal(weightedCoverage([]), null);
  assert.deepEqual(["router tp-link", "Deco X50", "router wifi 6"].map(isBrandKeyword), [true, true, false]);
});
