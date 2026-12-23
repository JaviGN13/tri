// Main menu: one button per section the user can open. The rest are not shown (and the database gives no data for them).

import { h } from "../core/dom.js";
import { buildHash } from "../core/router.js";
import { icon } from "../core/icons.js";
import { heroNetwork } from "../core/network.js";

export function homeView(sections, access, foot) {
  if (!sections.length) {
    return h("div", { class: "home" }, h("section", { class: "card home-empty" }, h("h1", {}, "Tu cuenta aún no tiene acceso a ninguna sección"),
      h("p", { class: "muted" }, "Pide a un administrador de TRI que te lo dé y vuelve a entrar.")), foot);
  }
  return h("div", { class: "home" },
    h("header", { class: "page-title hero" }, heroNetwork(), h("h1", {}, "Menú principal"), h("p", {}, "Elige una sección para empezar.")),
    h("nav", { class: "home-grid", "aria-label": "Secciones" }, sections.map((s) => h("a", { class: `kpi-card home-card t-${s.tone}`, href: buildHash(s.home) },
      h("span", { class: "badge" }, icon(s.icon, 28)),
      h("span", { class: "home-text" }, h("strong", {}, s.title), h("span", { class: "muted" }, s.description),
        access[s.id] === "view" && h("span", { class: "chip neutral" }, "Solo consulta"))))),
    foot);
}

/** A page of a section the user cannot open (a shared link, an old bookmark). */
export const noAccess = () => h("section", { class: "card home-empty" }, h("h1", {}, "No tienes acceso a esta sección"),
  h("p", { class: "muted" }, "Si la necesitas, pídesela a un administrador de TRI."), h("a", { class: "btn primary", href: "#/" }, "Ir al menú principal"));
