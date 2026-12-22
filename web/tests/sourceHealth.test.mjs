import { test } from "node:test";
import assert from "node:assert/strict";
import { ageHours, sourceHealth, stoppedSources, monitorState } from "../js/data/sourceHealth.js";

const at = (s) => Date.parse(s);
const src = (o) => ({ position: 0, source_id: "x", label: "X", retailer: "MediaMarkt", runs_on: "pc", max_age_hours: 24, hint: "", last_data_at: null, ...o });

test("weekend hours do not count for the PC", () => {
  const fri = at("2026-12-18T20:00:00Z"), mon = at("2026-12-21T08:00:00Z");   // 21:00 Friday to 09:00 Monday, Madrid
  assert.equal(Math.round(ageHours(fri, mon, true)), 12);
  assert.equal(ageHours(fri, mon, false), 60);
  assert.equal(ageHours(mon, fri, true), 0);
});

test("a source is stopped past its limit; one never read is not an alarm", () => {
  const now = at("2026-12-23T12:00:00Z");
  const rows = [src({ position: 1, source_id: "off", last_data_at: "2026-12-22T09:00:00Z" }),
    src({ source_id: "on", last_data_at: "2026-12-23T09:00:00Z" }), src({ position: 2, source_id: "new" })];
  assert.deepEqual(sourceHealth(rows, now).map((s) => [s.source_id, s.state]), [["on", "ok"], ["off", "stopped"], ["new", "never"]]);
  assert.deepEqual(stoppedSources(rows, now).map((s) => s.source_id), ["off"]);
  assert.deepEqual(stoppedSources(undefined, now), [], "no view yet: no warning");
});

test("a retailer that refuses visits cannot be monitored; one old lucky read does not change it", () => {
  const now = at("2026-12-22T10:00:00Z");
  const page = (obs, link_type = "product") => ({ retailer: "R", link_type, obs });
  const ok = { last_status: "ok", data_observed_at: "2026-12-21T10:00:00Z", price: 10 };
  const no = { last_status: "blocked", last_status_detail: "HTTP 403" };
  const m = monitorState([page(ok), ...Array.from({ length: 19 }, () => page(no))], "R", now);
  assert.deepEqual([m.state, m.fresh, m.pages, m.reason], ["blocked", 1, 20, "HTTP 403"]);
  assert.equal(monitorState([page(ok), page(ok), page(no)], "R", now).state, "ok");
  assert.equal(monitorState([page(ok), page(no), page(no)], "R", now).state, "partial");
  assert.equal(monitorState([page({ ...ok, data_observed_at: "2026-11-01T10:00:00Z" })], "R", now).state, "stale");
  assert.equal(monitorState([page(ok, "generic")], "R", now), null);
});
