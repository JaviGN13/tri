import test from "node:test";
import assert from "node:assert/strict";
import { normaliseSearchTerms, visibility } from "../js/data/searchTerms.js";
import { setScoringKeywords, setScoringSearch, retailerIndicators } from "../js/data/scoring.js";

const row = (search_term, search_rank, click_rank, asin, keyword = search_term) => ({ keyword, search_term, search_rank, click_rank, asin, click_share: 0.1, week_start: "2026-12-06", week_end: "2026-12-12" });
const terms = normaliseSearchTerms([row("router wifi", 1, 2, "OURS"), row("router wifi", 1, 1, "OTHER"), row("router wi-fi", 90, 1, "OTHER", "router wifi"), row("repetidor", 7, 1, "OTHER")], new Set(["OURS"]));

test("our best product in each search, and the most searched spelling of a keyword", () => {
  assert.deepEqual([terms.get("router wifi").rank, terms.get("router wifi").best.position, terms.get("repetidor").best], [1, 2, null]);
});

test("visibility weighs demand and ignores keywords Amazon does not report", () => {
  const v = visibility([{ keyword: "router wifi" }, { keyword: "repetidor" }, { keyword: "unknown" }], terms);
  assert.deepEqual([v.value, v.found, v.present], [0.75, 2, 1]);   // weights 1 and 1/3
  assert.equal(visibility([{ keyword: "unknown" }], terms).value, null);
});

test("only Amazon has the indicator, for the categories in scope", () => {
  setScoringKeywords([{ keyword: "router wifi", priority: "A", categories: ["Routers"] }, { keyword: "repetidor", priority: "A", categories: ["Repetidores"] }]);
  setScoringSearch(terms);
  const p = [{ id: 1, brand: "TP-Link", category: "Routers", variants: [] }];
  assert.equal(retailerIndicators(p, "Amazon").search, 1);
  assert.equal(retailerIndicators(p, "FNAC").search, null);
  setScoringSearch(null); setScoringKeywords([]);
  assert.equal(retailerIndicators(p, "Amazon").search, null);
});
