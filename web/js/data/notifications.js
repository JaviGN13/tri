// Notifications: topics, the user's preferences and their inbox (Supabase tables, each user sees only their own
// rows). The list of topics must match tri/modules/notifications/topics.py (a test checks it).

export const TOPICS = [
  { id: "price_drop", group: "Precio y stock", label: "Bajadas de precio", hint: "El precio de una oferta baja respecto a la lectura anterior.", threshold: true },
  { id: "price_rise", group: "Precio y stock", label: "Subidas de precio", hint: "El precio de una oferta sube respecto a la lectura anterior.", threshold: true },
  { id: "out_of_stock", group: "Precio y stock", label: "Sin stock", hint: "Una oferta pasa a agotada o la tienda deja de listarla." },
  { id: "back_in_stock", group: "Precio y stock", label: "Vuelve a haber stock", hint: "Una oferta agotada vuelve a estar disponible." },
  { id: "promo_start", group: "Promociones", label: "Promoción nueva", hint: "La tienda muestra un precio tachado o una etiqueta de oferta." },
  { id: "promo_end", group: "Promociones", label: "Fin de promoción", hint: "Desaparece la promoción de una oferta." },
  { id: "link_added", group: "Enlaces de compra", label: "Enlace de compra nuevo", hint: "La web oficial publica un enlace de Dónde comprar nuevo." },
  { id: "link_removed", group: "Enlaces de compra", label: "Enlace de compra retirado", hint: "La web oficial deja de publicar un enlace." },
  { id: "link_broken", group: "Enlaces de compra", label: "Enlace roto", hint: "La página de la tienda responde que no existe (404)." },
  { id: "content_language", group: "Contenido", label: "Contenido en otro idioma", hint: "El título de una ficha de tienda, o el A+, la Brand Story o las imágenes de Amazon, están en otro idioma (no en castellano)." },
  { id: "buybox_change", group: "Amazon", label: "Cambio de Buy Box en Amazon", hint: "Cambia quién tiene la oferta destacada de una ficha de Amazon.es." },
  { id: "source_stopped", group: "Sistema", label: "Fuente de datos parada", hint: "Una tienda o una fuente lleva demasiado tiempo sin traer datos nuevos, por ejemplo porque el PC está apagado." },
  { id: "job_failed", group: "Sistema", label: "Fallo de una extracción", hint: "Una ejecución de TRI termina con error." },
];

export const TOPIC_BY_ID = Object.fromEntries(TOPICS.map((t) => [t.id, t]));
export const FREQUENCIES = [["instant", "Al momento"], ["daily", "Resumen diario"], ["weekly", "Resumen semanal"]];
export const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const BRANDS = ["TP-Link", "Tapo", "Mercusys"];

/** Suggested starting point before the user saves anything: everything in the platform, nothing by email. */
export function defaultPrefs(email = null) {
  return {
    saved: false,
    settings: { email, digest_hour: 8, digest_weekday: 0, timezone: "Europe/Madrid", paused: false },
    subs: Object.fromEntries(TOPICS.map((t) => [t.id, {
      topic: t.id, enabled: t.id !== "job_failed", in_app: true, email: false, frequency: "instant",
      brands: [], retailers: [], min_change_pct: null,
    }])),
  };
}

/** Rows to store, from the form state. Pure (tested). */
export function toRows(userId, prefs, email) {
  const now = new Date().toISOString();
  const s = prefs.settings;
  const settings = { user_id: userId, email: email ?? s.email ?? null, digest_hour: Number(s.digest_hour) || 0,
    digest_weekday: Number(s.digest_weekday) || 0, timezone: s.timezone || "Europe/Madrid", paused: !!s.paused, updated_at: now };
  const subs = TOPICS.map((t) => {
    const x = prefs.subs[t.id];
    const pctVal = t.threshold && x.min_change_pct !== "" && x.min_change_pct != null ? Math.max(0, Number(x.min_change_pct)) : null;
    return { user_id: userId, topic: t.id, enabled: !!x.enabled && (!!x.in_app || !!x.email), in_app: !!x.in_app,
      email: !!x.email, frequency: x.frequency || "instant", brands: x.brands?.length ? x.brands : null,
      retailers: x.retailers?.length ? x.retailers : null, min_change_pct: Number.isFinite(pctVal) ? pctVal : null, updated_at: now };
  });
  return { settings, subs };
}

export async function loadPrefs(client, user) {
  const prefs = defaultPrefs(user.email);
  const [{ data: st, error: e1 }, { data: subs, error: e2 }] = await Promise.all([
    client.from("notification_settings").select("*").eq("user_id", user.id).maybeSingle(),
    client.from("notification_subscriptions").select("*").eq("user_id", user.id),
  ]);
  if (e1 || e2) throw new Error((e1 || e2).message);
  if (st) { prefs.saved = true; Object.assign(prefs.settings, st); }
  for (const r of subs || []) {
    if (!prefs.subs[r.topic]) continue;
    prefs.subs[r.topic] = { ...prefs.subs[r.topic], ...r, brands: r.brands || [], retailers: r.retailers || [] };
  }
  if (st) for (const t of TOPICS) if (!(subs || []).some((r) => r.topic === t.id)) prefs.subs[t.id].enabled = false;
  return prefs;
}

export async function savePrefs(client, user, prefs) {
  const { settings, subs } = toRows(user.id, prefs, user.email);
  const r1 = await client.from("notification_settings").upsert(settings, { onConflict: "user_id" });
  if (r1.error) throw new Error(r1.error.message);
  const r2 = await client.from("notification_subscriptions").upsert(subs, { onConflict: "user_id,topic" });
  if (r2.error) throw new Error(r2.error.message);
}

/** The user's platform notifications that are already due (digests appear at their time), newest first. */
export async function loadInbox(client, limit = 300) {
  const { data, error } = await client.from("notification_deliveries")
    .select("id, due_at, read_at, frequency, event:notification_events(*)")
    .eq("channel", "app").lte("due_at", new Date().toISOString())
    .order("due_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data || []).filter((d) => d.event);
}

export async function unreadCount(client) {
  const { count, error } = await client.from("notification_deliveries").select("id", { count: "exact", head: true })
    .eq("channel", "app").is("read_at", null).lte("due_at", new Date().toISOString());
  if (error) throw new Error(error.message);
  return count || 0;
}

export async function markRead(client, ids) {
  if (!ids.length) return;
  const { error } = await client.from("notification_deliveries").update({ read_at: new Date().toISOString() }).in("id", ids);
  if (error) throw new Error(error.message);
}
