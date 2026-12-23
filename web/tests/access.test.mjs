// Run: node --test web/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessFrom, can, invite, inviteLink, loadAccess, ACCESS_SECTIONS } from "../js/data/access.js";

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = { documentElement: { lang: "es" } };
const { SECTIONS, modules, moduleById } = await import("../js/modules/registry.js");

const auth = (res) => ({ mode: "supabase", client: { rpc: async () => res } });

test("levels: view does not allow changes, edit includes view, nothing given = nothing open", () => {
  const a = accessFrom([{ section: "marketing", level: "view" }, { section: "amazon", level: "edit" }]);
  assert.deepEqual([can(a, "marketing"), can(a, "marketing", "edit"), can(a, "amazon"), can(a, "amazon", "edit"), can(a, "intelligence"), can(a, "admin")], [true, false, true, true, false, false]);
  assert.equal(can(accessFrom([]), "marketing"), false);
  assert.equal(can(undefined, "marketing"), false);
});

test("an administrator has every section", () => {
  const a = accessFrom([{ section: "admin", level: "edit" }]);
  for (const s of [...ACCESS_SECTIONS, "admin"]) assert.ok(can(a, s, "edit"));
});

test("before the database has the rules everything stays as it was; any other error is not read as access", async () => {
  const before = await loadAccess(auth({ error: { code: "PGRST202" } }));
  assert.ok(can(before, "amazon", "edit") && !can(before, "admin"));
  await assert.rejects(loadAccess(auth({ error: { code: "PGRST301", message: "JWT expired" } })));
  assert.deepEqual(await loadAccess(auth({ data: [] })), {});
});

test("every page belongs to a section, and every section opens on one of its own pages", () => {
  const ids = SECTIONS.map((s) => s.id);
  assert.deepEqual(ids, [...ACCESS_SECTIONS, "admin"]);
  for (const m of modules) assert.ok(ids.includes(m.section), m.id);
  for (const s of SECTIONS) {
    assert.equal(moduleById(s.home).section, s.id);
    for (const g of s.groups) for (const m of g.items) assert.equal(moduleById(m.id).section, s.id, m.id);
  }
});

test("the invitation link opens TRI with its token, and only that link counts as one", async () => {
  const { inviteToken } = await import("../js/auth.js");
  const link = inviteLink("a+b/c=", { origin: "https://x.test", pathname: "/tri/" });
  assert.ok(link.startsWith("https://x.test/tri/#invite="));
  assert.equal(inviteToken(new URL(link).hash), "a+b/c=");
  assert.equal(inviteToken("#/products?q=invite"), null);
  assert.equal(inviteToken(""), null);
});

test("inviting: known refusals are explained, a function that is not installed says so", async () => {
  const client = (error) => ({ functions: { invoke: async () => ({ data: null, error }) } });
  const http = (body) => ({ context: { json: async () => body } });
  await assert.rejects(invite(client(http({ error: "exists" })), "a@b.es"), /ya tiene cuenta/);
  await assert.rejects(invite(client(http({ code: "NOT_FOUND" })), "a@b.es"), /activada en Supabase/);
  await assert.rejects(invite(client(new Error("Failed to fetch")), "a@b.es"), /activada en Supabase/);
});
