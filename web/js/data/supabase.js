// Live mode: reads the web views from Supabase with the signed-in user's session (RLS applies).

const PAGE = 1000; // PostgREST default max rows per request

/** All rows of a view. `parallel` > 1 asks for several pages at once after the first (views with many pages). */
async function fetchAll(client, view, orderBy, parallel = 1) {
  const page = async (n) => {
    let query = client.from(view).select("*");
    for (const col of [orderBy].flat()) query = query.order(col);
    const { data, error } = await query.range(n * PAGE, (n + 1) * PAGE - 1);
    if (error?.code === "PGRST103") return [];   // page past the end (asked for in parallel)
    if (error) throw new Error(`Supabase (${view}): ${error.message}`);
    return data;
  };
  const rows = await page(0);
  let last = rows.length;
  for (let n = 1; last === PAGE; n += parallel) {
    const pages = await Promise.all(Array.from({ length: parallel }, (_, i) => page(n + i)));
    for (const p of pages) rows.push(...p);
    last = pages.at(-1).length;
  }
  return rows;
}

export async function loadSupabase(client) {
  const [variants, listings, runs, observations, sources] = await Promise.all([
    fetchAll(client, "web_variants", "variant_id"),
    fetchAll(client, "web_listings", "listing_id"),
    fetchAll(client, "web_runs", "run_id"),
    fetchAll(client, "web_observations", "listing_id"),
    optional(fetchAll(client, "web_source_health", "position")),
  ]);
  return { variants, listings, runs, observations, sources, generated_at: new Date().toISOString() };
}

/** A view that does not exist yet (module not run on this database) gives no rows instead of an error. */
const optional = (p) => p.catch((err) => { console.warn(err.message || err); return []; });

export async function loadAmazonSupabase(client) {
  const [items, access, pages, offers, reviews, history] = await Promise.all([
    optional(fetchAll(client, "web_amazon_items", "asin")),
    optional(fetchAll(client, "web_amazon_access", ["account", "report_key"])),
    optional(fetchAll(client, "web_amazon_pages", "asin")),
    optional(fetchAll(client, "web_amazon_offers", ["asin", "position"])),
    optional(fetchAll(client, "web_amazon_reviews", ["asin", "review_id"])),
    optional(fetchAll(client, "web_amazon_page_history", ["asin", "observed_at"])),
  ]);
  return { daily: [], items, access, pages, offers, reviews, history };
}

/** Changes recorded by the notifications job in the last days (same for every user). */
export async function loadRecentEvents(client, days) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from("notification_events").select("*").gte("occurred_at", since).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/** Price intervals of the given retailer pages in the last days. Asked for when a product page opens. */
export async function loadPriceHistory(client, listingIds, days) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const rows = [];
  for (let from = 0; listingIds.length; from += PAGE) {
    const { data, error } = await client.from("web_price_history").select("*").in("listing_id", listingIds).gte("last_seen_at", since)
      .order("listing_id").order("observation_id").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

/** Keyword repository (table `keywords`). Optional: an empty list until the Excel has been imported. */
export async function loadKeywordsSupabase(client) {
  return optional(fetchAll(client, "keywords", "id"));
}

/** Target assortment saved by the team (table `target_assortment`). Empty until somebody saves one. */
export async function loadTargetsSupabase(client) {
  return optional(fetchAll(client, "target_assortment", ["product_id", "retailer"]));
}

/** Every row of a table of Retail Marketing (few hundred rows). Errors are for the caller: an empty list would look like "no data". */
export const fetchMarketing = (client) => (table) => fetchAll(client, table, "id");

/** Products chosen by the team for ASINs that TRI could not link (table `amazon_asin_links`). */
export async function loadAsinLinksSupabase(client) {
  return optional(fetchAll(client, "amazon_asin_links", "asin"));
}

/** Amazon search terms of the last week read (Brand Analytics). Empty until the report has been read. */
export async function loadSearchTermsSupabase(client) {
  try {
    const last = await client.from("amazon_search_terms").select("week_start").order("week_start", { ascending: false }).limit(1);
    if (last.error) throw new Error(last.error.message);
    if (!last.data.length) return [];
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from("amazon_search_terms").select("*").eq("week_start", last.data[0].week_start).order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      rows.push(...data);
      if (data.length < PAGE) return rows;
    }
  } catch (err) {
    console.warn("Amazon search terms:", err.message || err);
    return [];
  }
}

/** Vendor figures per ASIN and day: by far the largest view (tens of thousands of rows), so the app shows the
 * rest first and adds these when they arrive. */
export const loadAmazonDailySupabase = (client) => fetchAll(client, "web_amazon_daily", ["day", "account", "asin"], 5);
