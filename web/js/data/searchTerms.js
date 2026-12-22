// Amazon search visibility: for which of our keywords one of our products is among the 3 most clicked of the search
// (Brand Analytics, last week read; table `amazon_search_terms`). Pure functions.
//
// Visibility = keywords where we are in that top 3, weighted by how much each one is searched (1 / log2(1 + rank)).
// Only keywords that Amazon reports count. Brand keywords are kept apart: we nearly always win them.

const w = (rank) => 1 / Math.log2(1 + Math.max(1, rank));

/** Table rows + our ASINs → Map(keyword → { term, rank, top: [{ asin, name, position, clicks, ours }] }). */
export function normaliseSearchTerms(rows, ourAsins) {
  const terms = new Map();
  for (const r of rows || []) {
    if (!r.search_rank) continue;
    if (!terms.has(r.search_term)) terms.set(r.search_term, { keyword: r.keyword, term: r.search_term, rank: r.search_rank, from: r.week_start, to: r.week_end, top: [] });
    terms.get(r.search_term).top.push({ asin: r.asin, name: r.item_name, position: r.click_rank, clicks: r.click_share, ours: ourAsins.has(r.asin) });
  }
  const out = new Map();
  for (const t of terms.values()) {
    t.top.sort((a, b) => (a.position ?? 9) - (b.position ?? 9));
    t.best = t.top.find((x) => x.ours) || null;
    if (!out.has(t.keyword) || t.rank < out.get(t.keyword).rank) out.set(t.keyword, t);   // "wifi" / "wi-fi": the most searched one
  }
  return out;
}

/** ASINs of ours: those linked to a product and those of the Vendor accounts. */
export function ourAsins(cat) {
  return new Set([...cat.listings.filter((l) => l.retailer === "Amazon").map((l) => l.asin), ...(cat.amazon?.items || []).map((i) => i.asin)]
    .filter(Boolean).map((a) => String(a).toUpperCase()));
}

/** { value, found, present } over the given keywords; value is null when Amazon reports none of them. */
export function visibility(keywords, terms) {
  let sum = 0, total = 0, found = 0, present = 0;
  for (const k of keywords) {
    const t = terms.get(k.keyword);
    if (!t) continue;
    found++;
    total += w(t.rank);
    if (t.best) { present++; sum += w(t.rank); }
  }
  return { value: total ? sum / total : null, found, present };
}
