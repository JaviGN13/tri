// Accesos (administrators only): every account and what it can open. Saved at once, one section at a time.

import { h, clear } from "../core/dom.js";
import { dateTime } from "../core/format.js";
import { pageHeader } from "../core/ui.js";
import { ACCESS_SECTIONS, LEVELS, loadUsers, setAccess } from "../data/access.js";
import { SECTIONS } from "./registry.js";

const ROLES = { "": "No", edit: "Sí" };

function userRow(user, me, change) {
  const admin = Boolean(user.access.admin), self = user.id === me;
  const pick = (section, label, options, value, disabled) => h("td", {}, h("select", { "aria-label": `${label} · ${user.email}`, disabled,
    class: `ac-level ac-${value || "none"}`, onchange: (e) => change(user, section, e.target) }, Object.entries(options).map(([k, l]) => h("option", { value: k, selected: k === value }, l))));
  return h("tr", {},
    h("td", {}, h("strong", { dataset: { noI18n: "" } }, user.email), self && h("span", { class: "chip neutral" }, "Tú"),
      h("div", { class: "muted small" }, user.last_sign_in_at ? ["Último acceso: ", h("span", {}, dateTime(user.last_sign_in_at))] : "Todavía no ha entrado")),
    ACCESS_SECTIONS.map((s) => pick(s, SECTIONS.find((x) => x.id === s).title, LEVELS, admin ? "edit" : user.access[s] || "", admin)),
    pick("admin", "Administrador", ROLES, admin ? "edit" : "", self));
}

export default {
  id: "access", title: "Accesos", icon: "key", status: "ready",
  description: "Quién entra en cada sección y qué puede cambiar.",
  render({ cat }) {
    const client = cat.auth.client, me = cat.auth.user.id;
    const box = h("div", {}, h("p", { class: "muted" }, "Cargando…"));
    const note = h("p", { class: "small", role: "status" });
    const say = (text, bad) => { note.className = bad ? "notice error" : "small muted"; clear(note).append(text); };
    const draw = async () => {
      try {
        const users = await loadUsers(client);
        clear(box).append(h("div", { class: "table-wrap" }, h("table", { class: "table ac-table" },
          h("thead", {}, h("tr", {}, h("th", {}, "Cuenta de usuario"), ACCESS_SECTIONS.map((s) => h("th", {}, SECTIONS.find((x) => x.id === s).title)), h("th", {}, "Administrador"))),
          h("tbody", {}, users.map((u) => userRow(u, me, change))))));
      } catch (err) {
        clear(box).append(h("p", { class: "notice error", role: "alert" }, err.message), h("button", { class: "btn", onclick: draw }, "Reintentar"));
      }
    };
    const change = async (user, section, el) => {
      box.querySelectorAll("select").forEach((s) => { s.disabled = true; });
      try { await setAccess(client, user.id, section, el.value); say("Guardado"); } catch (err) { say(err.message, true); }
      await draw();   // always what the database has
    };
    draw();
    return [
      pageHeader("Accesos", "Quién entra en cada sección y qué puede cambiar."),
      h("section", { class: "card" }, box, note),
      h("ul", { class: "muted small ac-help" },
        h("li", {}, "Consulta: ve los datos y los exporta. Edición: además puede cambiarlos."),
        h("li", {}, "Una cuenta nueva no ve nada hasta que le des acceso aquí. Las cuentas se crean por invitación en Supabase."),
        h("li", {}, "Un administrador entra en todo y puede cambiar esta página."),
        h("li", {}, "El cambio se aplica al momento en los datos y en el menú cuando la persona vuelve a cargar TRI.")),
    ];
  },
};
