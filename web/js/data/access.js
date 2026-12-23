// What the signed-in user can open: one level per section ("view" or "edit"). The database decides and applies it to
// every row (supabase/web_access.sql); here it only shapes the menu and hides buttons that would not work.

export const ACCESS_SECTIONS = ["intelligence", "amazon", "marketing"];
export const LEVELS = { "": "Sin acceso", view: "Consulta", edit: "Edición" };

const full = (admin) => ({ ...Object.fromEntries(ACCESS_SECTIONS.map((s) => [s, "edit"])), ...(admin ? { admin: "edit" } : {}) });

/** { section: level } from the rows of tri_my_access. An administrator has everything. */
export function accessFrom(rows) {
  const own = Object.fromEntries((rows || []).filter((r) => r.level === "view" || r.level === "edit").map((r) => [r.section, r.level]));
  return own.admin ? full(true) : own;
}

export const can = (access, section, level = "view") => access?.[section] === "edit" || (level === "view" && access?.[section] === "view");

/** Local mode has no accounts: everything but the Accesos page. */
export async function loadAccess(auth) {
  if (auth.mode !== "supabase") return full(false);
  const { data, error } = await auth.client.rpc("tri_my_access");
  // The rules are created by the next automatic job after publishing: until then the database has no sections either.
  if (error?.code === "PGRST202") return full(false);
  if (error) throw new Error(error.message);
  return accessFrom(data);
}

export async function loadUsers(client) {
  const { data, error } = await client.rpc("tri_users");
  if (error) throw new Error(error.message);
  return data.map((u) => ({ ...u, access: u.access || {} }));
}

/** level "" removes the access. */
export async function setAccess(client, userId, section, level) {
  const { error } = await client.rpc("tri_set_access", { target: userId, target_section: section, new_level: level || null });
  if (error) throw new Error(error.message);
}
