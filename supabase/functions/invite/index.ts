// Supabase Edge Function "invite": creates an invited account and returns its one-time token. Called from Accesos.
//
// Creating accounts needs the service key, which must never reach the web or this repository: Supabase gives it to
// the function when it runs. The database decides whether the caller is an administrator (public.tri_can), with the
// caller's own session. The account starts with no access to any section. No email is sent: the administrator sends
// the link. How to install it: web/README.md, "Invitar desde Accesos".

const CORS = {
  "access-control-allow-origin": "*",   // the session travels in a header, never in a cookie
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });

/** The service key: new format (JSON by name) or the legacy one. */
function serviceKey(): string {
  try {
    const key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
    if (key) return key;
  } catch { /* legacy below */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "method" });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const session = req.headers.get("authorization") || "", apikey = req.headers.get("apikey") || "";
    const check = await fetch(`${url}/rest/v1/rpc/tri_can`, {
      method: "POST", headers: { authorization: session, apikey, "content-type": "application/json" }, body: JSON.stringify({ sections: ["admin"] }),
    });
    if (!check.ok || (await check.json()) !== true) return reply(403, { error: "not_admin" });

    const body = await req.json().catch(() => ({}));
    const email = String(body?.email ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "email" });

    const key = serviceKey();
    const res = await fetch(`${url}/auth/v1/admin/generate_link`, {
      method: "POST",
      headers: { apikey: key, "content-type": "application/json", ...(key.startsWith("sb_") ? {} : { authorization: `Bearer ${key}` }) },
      body: JSON.stringify({ type: "invite", email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const exists = data.error_code === "email_exists" || /already.*registered/i.test(data.msg || "");
      if (!exists) console.error("generate_link", res.status, data.error_code || data.msg);
      return reply(exists ? 409 : 502, { error: exists ? "exists" : "auth" });
    }
    return reply(200, { id: data.id, email, token: data.hashed_token });
  } catch (err) {
    console.error(err);
    return reply(500, { error: "server" });
  }
});
