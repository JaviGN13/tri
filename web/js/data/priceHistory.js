// Price history of a product's retailer pages, from the intervals of web_price_history. Pure functions.
//
// Each row says "this value was seen from … to …". Rows are joined into one line while the wait between them is short;
// a longer wait is a gap: nobody looked, so nothing is drawn and those days do not count as read.

import { priceRatio, PRICE_OUTLIER_FACTOR } from "./scoring.js";

export const HISTORY_DAYS = 90;
export const MIN_WINDOW = 30;       // days of the "minimum price" (same window as the EU rule for discounts)
export const MIN_COVERED = 27;      // read days needed to call it the 30-day minimum
const DAY = 86400000;
const GAP = 36 * 3600000;           // same limit as the monitor (tri/modules/price_monitor/pipeline.py, MAX_GAP)
const BUYABLE = new Set(["in_stock", "limited", "preorder", "in_store_only", null, undefined]);

const madridDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });

/** Days (Madrid) touched by the intervals, within the window. */
function daysRead(rows, from, now) {
  const days = new Set();
  for (const r of rows) {
    for (let t = Math.max(r.from, from); t < Math.min(r.to, now); t += DAY) days.add(madridDay.format(t));
    if (r.to >= from) days.add(madridDay.format(Math.min(r.to, now)));
  }
  return days.size;
}

/**
 * History of one retailer page: { listing, rows, segments, current, min, daysRead, complete, outliers }.
 * segments = [[{ t, price }…]…], one list per stretch without gaps; min = { price, seller, from } of the last 30 days,
 * counting only offers that could be bought. Prices far off the reference are left out and counted in `outliers`.
 */
export function pageHistory(listing, raw, now = Date.now()) {
  const ref = priceRatio(listing)?.ref?.value ?? null;
  const far = (p) => ref !== null && (p > ref * PRICE_OUTLIER_FACTOR || p < ref / PRICE_OUTLIER_FACTOR);
  const rows = raw.map((r) => ({ ...r, price: r.price === null || r.price === undefined ? null : Number(r.price),
    from: new Date(r.first_seen_at).getTime(), to: new Date(r.last_seen_at).getTime() })).sort((a, b) => a.from - b.from);
  const priced = rows.filter((r) => r.price !== null);
  const good = priced.filter((r) => !far(r.price));
  const segments = [];
  let prev = null;
  for (const r of rows) {
    const usable = r.price !== null && !far(r.price);
    if (usable) {
      if (!prev || r.from - prev.to > GAP) segments.push([]);
      segments.at(-1).push({ t: r.from, price: r.price, seller: r.seller || null, stock: r.availability || null }, { t: r.to, price: r.price, seller: r.seller || null, stock: r.availability || null });
    }
    prev = usable ? r : null;
  }
  const since = now - MIN_WINDOW * DAY;
  const best = good.filter((r) => r.to >= since && BUYABLE.has(r.availability)).reduce((m, r) => (!m || r.price < m.price ? r : m), null);
  const read = daysRead(rows, since, now);
  const last = good.at(-1) || null;
  return { listing, retailer: listing.retailer, rows, segments, current: last, min: best && { price: best.price, seller: best.seller || null, at: best.to },
    daysRead: Math.min(read, MIN_WINDOW), complete: read >= MIN_COVERED && rows.length > 0 && rows[0].from <= since + 3 * DAY, outliers: priced.length - good.length };
}

/** Histories of the pages that have one. Each retailer source keeps its own rows: the one read last is used. */
export function productHistory(listings, rows, now = Date.now()) {
  const byPage = new Map();
  for (const r of rows || []) {
    if (!byPage.has(r.listing_id)) byPage.set(r.listing_id, new Map());
    const sources = byPage.get(r.listing_id);
    if (!sources.has(r.source)) sources.set(r.source, []);
    sources.get(r.source).push(r);
  }
  const newest = (list) => Math.max(...list.map((r) => new Date(r.last_seen_at).getTime()));
  return listings.filter((l) => byPage.has(l.listing_id)).map((l) => {
    const lists = [...byPage.get(l.listing_id).values()].sort((a, b) => newest(b) - newest(a));
    return pageHistory(l, lists[0], now);
  });
}

/** One line per retailer for the chart: of several pages of a retailer, the one with most read days. */
export function chartSeries(histories) {
  const best = new Map();
  for (const x of histories) {
    if (!x.segments.length) continue;
    const y = best.get(x.retailer);
    if (!y || x.daysRead > y.daysRead) best.set(x.retailer, x);
  }
  return [...best.values()];
}

/** Histories grouped by pack size, as a 1-pack and a 2-pack never share a chart. The size sold in most retailers first. */
export function byPack(histories) {
  const groups = new Map();
  for (const x of histories) {
    const k = x.listing.variant?.packSize || 1;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x);
  }
  return [...groups].map(([pack, list]) => ({ pack, list, lines: chartSeries(list) })).sort((a, b) => b.lines.length - a.lines.length || a.pack - b.pack);
}

/** Value of a history at time t, or null in a gap. */
export function valueAt(history, t) {
  for (const seg of history.segments) {
    if (t < seg[0].t || t > seg.at(-1).t) continue;
    let v = null;
    for (const p of seg) if (p.t <= t) v = p;
    return v;
  }
  return null;
}
