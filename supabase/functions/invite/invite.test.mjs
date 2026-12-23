// Run: node --test supabase/functions/invite/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const env = { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "legacy-key" };
let handler, calls, admin, link;
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (f) => { handler = f; } };
globalThis.fetch = async (url, opt) => {
  calls.push({ url, ...opt });
  return url.endsWith("/tri_can") ? Response.json(admin.body, { status: admin.status }) : Response.json(link.body, { status: link.status });
};
const src = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(src))}`);

const call = async (body, method = "POST") => {
  calls = [];
  const res = await handler(new Request("https://f.test/invite", { method, headers: { authorization: "Bearer user", apikey: "pub" }, body: method === "POST" ? JSON.stringify(body) : undefined }));
  const text = await res.text();
  return { status: res.status, body: text.startsWith("{") ? JSON.parse(text) : text };
};

test("only an administrator gets as far as the service key", async () => {
  link = { status: 200, body: {} };
  for (const a of [{ status: 200, body: false }, { status: 401, body: { message: "JWT" } }, { status: 200, body: "true" }]) {
    admin = a;
    const r = await call({ email: "a@b.es" });
    assert.equal(r.status, 403);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers.authorization, "Bearer user", "the caller's own session decides");
  }
});

test("an administrator gets the token, never the service key", async () => {
  admin = { status: 200, body: true };
  link = { status: 200, body: { id: "u1", hashed_token: "tok", action_link: "https://x" } };
  const r = await call({ email: " Ana@Empresa.com " });
  assert.deepEqual(r, { status: 200, body: { id: "u1", email: "ana@empresa.com", token: "tok" } });
  assert.deepEqual(JSON.parse(calls[1].body), { type: "invite", email: "ana@empresa.com" });
  assert.equal(calls[1].headers.authorization, "Bearer legacy-key");
  env.SUPABASE_SECRET_KEYS = '{"default":"sb_secret_x"}';
  await call({ email: "a@b.es" });
  assert.equal(calls[1].headers.apikey, "sb_secret_x");
  assert.equal(calls[1].headers.authorization, undefined);
  delete env.SUPABASE_SECRET_KEYS;
});

test("wrong email, existing account and Supabase failures", async () => {
  admin = { status: 200, body: true };
  for (const email of ["", "a b@c.es", "nope", null]) assert.equal((await call({ email })).status, 400);
  link = { status: 422, body: { error_code: "email_exists" } };
  assert.deepEqual(await call({ email: "a@b.es" }), { status: 409, body: { error: "exists" } });
  link = { status: 500, body: { msg: "internal detail" } };
  assert.deepEqual(await call({ email: "a@b.es" }), { status: 502, body: { error: "auth" } });
  assert.equal((await call(null, "OPTIONS")).status, 200);
});
