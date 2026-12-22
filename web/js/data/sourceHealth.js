// Health of the data sources (view web_source_health): is each one still bringing data? And, per retailer, whether
// its product pages can be monitored at all. Pure functions, covered by tests.

import { STALE_DAYS, coverageByRetailer } from "./coverage.js";
import { parseDate } from "../core/format.js";

const HOUR = 3600000;
const madridDay = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", weekday: "short" });
const isWeekend = (ms) => ["Sat", "Sun"].includes(madridDay.format(ms));

/** Hours between two times. For the PC, Saturday and Sunday (Madrid) do not count: it may be switched off.
 *  Same rule as age_hours in tri/core/source_health.py (steps of one hour are precise enough here). */
export function ageHours(last, now, skipWeekends) {
  if (now <= last) return 0;
  if (!skipWeekends) return (now - last) / HOUR;
  let total = 0;
  for (let t = last; t < now; t += HOUR) if (!isWeekend(t)) total += Math.min(HOUR, now - t) / HOUR;
  return total;
}

export const SOURCE_STATE = {
  ok: { label: "Al día", tone: "ok" },
  stopped: { label: "Parada", tone: "bad" },
  never: { label: "Sin lecturas", tone: "neutral" },
};

/** Sources in order, each with `last` (Date or null) and `state`. */
export function sourceHealth(rows, now = Date.now()) {
  return [...(rows || [])].sort((a, b) => a.position - b.position).map((r) => {
    const last = parseDate(r.last_data_at);
    const pc = r.runs_on === "pc";
    const state = !last ? "never" : ageHours(last.getTime(), now, pc) > r.max_age_hours ? "stopped" : "ok";
    return { ...r, last, pc, state };
  });
}

export const stoppedSources = (rows, now) => sourceHealth(rows, now).filter((s) => s.state === "stopped");

export const MONITOR = {
  ok: { label: "Se lee", tone: "ok" },
  partial: { label: "Se lee en parte", tone: "warn" },
  stale: { label: "Sin lecturas recientes", tone: "warn" },
  blocked: { label: "No monitorizable", tone: "neutral" },
};

/**
 * Can this retailer be monitored? By its product pages (generic links do not count) with price, stock or reviews read
 * in the last days: more than half = read, some = in part. With almost none, "No monitorizable" when the reason is that the
 * retailer refuses automated visits (or there is no allowed source), otherwise just no recent reading.
 */
export function monitorState(listings, retailer, now = Date.now()) {
  const ls = listings.filter((l) => l.retailer === retailer && l.link_type === "product");
  if (!ls.length) return null;
  const fresh = ls.filter((l) => {
    const o = l.obs, at = parseDate(o?.data_observed_at);
    return at && now - at.getTime() <= STALE_DAYS * 24 * HOUR && (o.price != null || o.availability != null || o.review_count != null);
  }).length;
  const share = fresh / ls.length;
  const refused = ls.filter((l) => ["blocked", "robots", "no_source"].includes(l.obs?.last_status)).length;
  const state = share > 0.5 ? "ok" : share >= 0.1 ? "partial" : refused > ls.length / 2 ? "blocked" : "stale";
  return { state, fresh, pages: ls.length, reason: state === "ok" ? "" : coverageByRetailer(ls, [retailer])[0].mainGap };
}
