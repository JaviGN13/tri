// Accesos (administrators only): every account and what it can open. Saved at once, one section at a time.

import { h, clear } from "../core/dom.js";
import { dateTime } from "../core/format.js";
import { pageHeader } from "../core/ui.js";
import { ACCESS_SECTIONS, LEVELS, invite, inviteLink, loadUsers, setAccess } from "../data/access.js";
import { SECTIONS } from "./registry.js";

const ROLES = { "": "No", edit: "Sí" };

/** Link ready to send. It is a key to the account until it is used, so it is shown only here and never stored. */
function linkBox({ email, token }) {
  const link = inviteLink(token);
  const field = h("input", { type: "text", readonly: true, value: link, "aria-label": "Enlace de invitación", onfocus: (e) => e.target.select() });
  const copy = h("button", { class: "btn primary", type: "button", onclick: async () => {
    try { await navigator.clipboard.writeText(link); copy.textContent = "Copiado"; } catch { field.focus(); }
  } }, "Copiar enlace");
  const mail = h("a", { class: "btn" }, "Abrir en mi correo");
  mail.setAttribute("href", `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Tu acceso a TRI")}&body=${encodeURIComponent(`Hola:\n\nTe he dado acceso a TRI. Crea tu contraseña aquí:\n${link}\n\nEl enlace caduca pronto y solo sirve una vez.`)}`);
  return h("div", { class: "notice info ac-link", role: "status" },
    h("p", {}, h("span", {}, "Invitación creada para"), " ", h("strong", { dataset: { noI18n: "" } }, email), ". ", h("span", {}, "TRI no envía el correo: mándale tú el enlace, solo a esa persona. Caduca pronto y sirve una vez.")),
    h("div", { class: "ac-row" }, field, copy, mail));
}

function userRow(user, me, change, renew) {
  const admin = Boolean(user.access.admin), self = user.id === me;
  const pick = (section, label, options, value, disabled) => h("td", {}, h("select", { "aria-label": `${label} · ${user.email}`, disabled,
    class: `ac-level ac-${value || "none"}`, onchange: (e) => change(user, section, e.target) }, Object.entries(options).map(([k, l]) => h("option", { value: k, selected: k === value }, l))));
  return h("tr", {},
    h("td", {}, h("strong", { dataset: { noI18n: "" } }, user.email), self && h("span", { class: "chip neutral" }, "Tú"),
      h("div", { class: "muted small" }, user.last_sign_in_at ? ["Último acceso: ", h("span", {}, dateTime(user.last_sign_in_at))] : ["Todavía no ha entrado", " · ", h("button", { class: "btn link", type: "button", onclick: (e) => renew(user, e.target) }, "Nuevo enlace")])),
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
          h("tbody", {}, users.map((u) => userRow(u, me, change, renew))))));
      } catch (err) {
        clear(box).append(h("p", { class: "notice error", role: "alert" }, err.message), h("button", { class: "btn", onclick: draw }, "Reintentar"));
      }
    };
    const change = async (user, section, el) => {
      box.querySelectorAll("select").forEach((s) => { s.disabled = true; });
      try { await setAccess(client, user.id, section, el.value); say("Guardado"); } catch (err) { say(err.message, true); }
      await draw();   // always what the database has
    };
    const result = h("div", {});
    const failed = (err) => clear(result).append(h("p", { class: "notice error", role: "alert" }, err.message));
    const renew = async (user, button) => {
      button.disabled = true;
      try { clear(result).append(linkBox(await invite(client, user.email))); result.scrollIntoView({ block: "center" }); } catch (err) { failed(err); }
      button.disabled = false;
    };
    const email = h("input", { type: "email", name: "email", required: true, autocomplete: "off", placeholder: "nombre@empresa.com" });
    const levels = ACCESS_SECTIONS.map((s) => [s, h("select", { name: s, class: "ac-level" }, Object.entries(LEVELS).map(([k, l]) => h("option", { value: k }, l)))]);
    const send = h("button", { class: "btn primary", type: "submit" }, "Crear invitación");
    const form = h("form", { class: "ac-row", onsubmit: async (e) => {
      e.preventDefault();
      send.disabled = true;
      clear(result);
      try {
        const made = await invite(client, email.value.trim());
        clear(result).append(linkBox(made));
        // The account exists from here on: if a section cannot be given, the link stays and the table shows what it has.
        try {
          for (const [s, el] of levels) if (el.value) await setAccess(client, made.id, s, el.value);
          form.reset();
        } catch (err) { result.append(h("p", { class: "notice error", role: "alert" }, "La cuenta está creada, pero no se ha guardado todo su acceso. Complétalo en la tabla.")); console.error(err); }
        await draw();
      } catch (err) { failed(err); }
      send.disabled = false;
    } }, h("label", { class: "ac-email" }, h("span", {}, "Email"), email), levels.map(([s, el]) => h("label", {}, h("span", {}, SECTIONS.find((x) => x.id === s).title), el)), send);
    draw();
    return [
      pageHeader("Accesos", "Quién entra en cada sección y qué puede cambiar."),
      h("section", { class: "card" }, h("h2", {}, "Invitar"), form, result),
      h("section", { class: "card" }, box, note),
      h("ul", { class: "muted small ac-help" },
        h("li", {}, "Consulta: ve los datos y los exporta. Edición: además puede cambiarlos."),
        h("li", {}, "Solo se entra con invitación. Una cuenta sin acceso a ninguna sección no ve nada."),
        h("li", {}, "Un administrador entra en todo y puede cambiar esta página."),
        h("li", {}, "El cambio se aplica al momento en los datos y en el menú cuando la persona vuelve a cargar TRI.")),
    ];
  },
};
