import { test } from "node:test";
import assert from "node:assert/strict";
import { TOPICS, defaultPrefs, toRows } from "../js/data/notifications.js";

test("default preferences: everything in the platform, nothing by email, failures off", () => {
  const p = defaultPrefs("ana@example.com");
  assert.equal(p.saved, false);
  assert.equal(Object.keys(p.subs).length, TOPICS.length);
  assert.ok(Object.values(p.subs).every((s) => s.in_app && !s.email && s.frequency === "instant"));
  assert.equal(p.subs.job_failed.enabled, false);
});

test("rows to save: one per topic, empty filters stored as null, no channel = off", () => {
  const p = defaultPrefs();
  p.subs.price_drop = { ...p.subs.price_drop, email: true, frequency: "daily", brands: ["Tapo"], min_change_pct: "5" };
  p.subs.link_added = { ...p.subs.link_added, in_app: false, email: false };
  p.subs.out_of_stock.min_change_pct = 10;   // ignored: not a price topic
  p.settings.digest_hour = "18";
  const { settings, subs } = toRows("uid-1", p, "ana@example.com");
  assert.deepEqual([settings.user_id, settings.email, settings.digest_hour, settings.paused], ["uid-1", "ana@example.com", 18, false]);
  assert.equal(subs.length, TOPICS.length);
  const drop = subs.find((s) => s.topic === "price_drop");
  assert.deepEqual([drop.email, drop.frequency, drop.brands, drop.retailers, drop.min_change_pct], [true, "daily", ["Tapo"], null, 5]);
  assert.equal(subs.find((s) => s.topic === "link_added").enabled, false);
  assert.equal(subs.find((s) => s.topic === "out_of_stock").min_change_pct, null);
});
