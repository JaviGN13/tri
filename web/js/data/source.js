// Single entry point for data: modules never know whether rows come from the snapshot or Supabase.

import { buildCatalogue } from "./model.js";
import { loadLocal } from "./local.js";
import { loadSupabase, loadAmazonSupabase, loadAmazonDailySupabase, loadKeywordsSupabase, loadTargetsSupabase, loadSearchTermsSupabase, loadAsinLinksSupabase, fetchMarketing } from "./supabase.js";
import { normaliseKeywords } from "./keywords.js";
import { normaliseSearchTerms, ourAsins } from "./searchTerms.js";
import { applyAsinLinks } from "./asinLinks.js";
import { normaliseTargets } from "./assortment.js";
import { loadMarketing } from "./marketing.js";
import { can } from "./access.js";
import { setScoringKeywords, setScoringCatalogue, setScoringSearch } from "./scoring.js";
import { normaliseAmazon, attachAmazonVendor, attachAmazonPricing } from "./amazon.js";
import { normalisePages, attachAmazonPages } from "./amazonPages.js";

const THUMBS = "img/products/";

/** Manifest of thumbnails downloaded from the official sites (`python -m tri.cli export-images`). Optional. */
async function loadThumbnails() {
  try {
    const res = await fetch(THUMBS + "index.json", { cache: "no-cache" });
    return res.ok ? await res.json() : {};
  } catch {
    return {};
  }
}

/** Use the local thumbnail when there is one; the official image URL stays available as `*SourceUrl`. */
export function applyThumbnails(cat, manifest) {
  const local = (url) => (url && manifest[url] ? THUMBS + manifest[url] : url);
  for (const p of cat.products) {
    p.imageSourceUrl = p.imageUrl;
    p.imageUrl = local(p.imageUrl);
    for (const v of p.variants) {
      v.imageSourceUrl = v.imageUrl;
      v.imageUrl = local(v.imageUrl);
    }
  }
  return cat;
}

/** Amazon data (Vendor SP-API + Amazon.es product pages) is optional: missing views or snapshot just leave the section empty. */
async function loadAmazon(auth) {
  try {
    if (auth.mode === "supabase") return await loadAmazonSupabase(auth.client);
    const res = await fetch("data/amazon.json", { cache: "no-cache" });
    return res.ok ? await res.json() : null;
  } catch (err) {
    console.warn("Amazon Vendor:", err.message || err);
    return null;
  }
}

/**
 * The catalogue, ready to show. With Supabase the daily Vendor figures are still on their way: `cat.amazonDaily`
 * is a promise that adds them to `cat` (Amazon Vendor, Radar, 1P stock); it never rejects.
 * `access` = sections of the user: data of the others is not asked for (the database would return no rows).
 */
export async function loadCatalogue(auth, access) {
  const live = auth.mode === "supabase", shop = can(access, "intelligence") || can(access, "amazon"), vendor = can(access, "amazon");
  const dailyRows = live && vendor
    ? loadAmazonDailySupabase(auth.client).catch((err) => { console.warn("Amazon Vendor:", err.message || err); return null; })
    : null;
  const [raw, thumbs, amazon, keywords, targets, searchRows, asinLinks, marketing] = await Promise.all([
    auth.mode === "supabase" ? loadSupabase(auth.client) : loadLocal(),
    loadThumbnails(),
    shop ? loadAmazon(auth) : null,
    // The keyword repository lives only in Supabase (the repository is public): nothing in local mode.
    live && shop ? loadKeywordsSupabase(auth.client) : [],
    live && shop ? loadTargetsSupabase(auth.client) : [],
    live && shop ? loadSearchTermsSupabase(auth.client) : [],
    live && shop ? loadAsinLinksSupabase(auth.client) : [],
    live && can(access, "marketing") ? loadMarketing(fetchMarketing(auth.client)) : null,
  ]);
  const cat = applyThumbnails(buildCatalogue(raw), thumbs);
  cat.mode = auth.mode;
  cat.access = access;
  if (!vendor) cat.sources = (cat.sources || []).filter((s) => s.source_id !== "amazon_vendor");   // its date cannot be read: not "never read"
  cat.keywords = normaliseKeywords(keywords);
  cat.targets = normaliseTargets(targets);
  cat.marketing = marketing;
  setScoringKeywords(cat.keywords);
  setScoringCatalogue(cat.products);
  applyAsinLinks(amazon?.items, asinLinks, cat.products);   // until the next Amazon sync stores them
  cat.amazon = normaliseAmazon(amazon);
  cat.amazonPages = normalisePages(amazon);
  cat.searchTerms = normaliseSearchTerms(searchRows, ourAsins(cat));
  setScoringSearch(cat.searchTerms);
  attachAmazonPages(cat.listings, cat.amazonPages);
  attachAmazonVendor(cat.listings, cat.amazon);   // after page data, which wins
  attachAmazonPricing(cat.listings);   // hourly Buy Box (Seller Pricing API) unless a page read is newer
  cat.amazonDaily = dailyRows && dailyRows.then((daily) => {
    cat.amazonDaily = null;
    if (!daily?.length) return;
    cat.amazon = normaliseAmazon({ ...amazon, daily });
    attachAmazonVendor(cat.listings, cat.amazon);
  });
  return cat;
}

/** Retail Marketing changes while people work: its pages read it again before and after saving. */
export async function reloadMarketing(cat) {
  cat.marketing = await loadMarketing(fetchMarketing(cat.auth.client));
}
