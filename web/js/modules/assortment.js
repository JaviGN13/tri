// Surtido objetivo: the key products each retailer should list and which are missing. The list is shared by the team
// (data/assortment.js); until somebody saves one, the page shows a draft made by TRI to correct and save.

import { can } from "../data/access.js";
import { h } from "../core/dom.js";
import { num, pct } from "../core/format.js";
import { downloadXlsx } from "../core/xlsx.js";
import { pageHeader, emptyState, chip, kpi, productHref, retailerLink } from "../core/ui.js";
import { cellState, assortmentSummary, draftTargets, likelyRetailers, saveTargets } from "../data/assortment.js";

const STATE = {
  ok: { label: "En venta", tone: "ok" },
  read: { label: "Con ficha", tone: "ok" },
  out: { label: "Agotado", tone: "warn" },
  link: { label: "Falta", tone: "bad", title: "Solo hay un enlace genérico, sin ficha de producto" },
  missing: { label: "Falta", tone: "bad", title: "TRI no conoce ninguna ficha en esta tienda" },
};

let edit = null;      // Map being edited; kept here so that a re-render (new data, language) does not lose it
let busy = false, message = null;

const copy = (m) => new Map([...m].map(([k, v]) => [k, new Set(v)]));

export default {
  id: "assortment",
  title: "Surtido objetivo",
  icon: "stock",
  status: "ready",
  description: "Qué productos clave debería tener cada tienda y cuáles faltan.",
  render({ cat, set }) {
    const saved = cat.targets || new Map();
    const isDraft = !saved.size;
    const live = cat.auth?.mode === "supabase" && cat.auth.user && can(cat.access, "intelligence", "edit");
    const list = edit || (isDraft ? draftTargets(cat) : saved);
    const byId = new Map(cat.products.map((p) => [p.id, p]));
    const products = [...list.keys()].map((id) => byId.get(id)).filter(Boolean);
    if (!isDraft && !edit) products.sort((a, b) => a.model.localeCompare(b.model, "es", { numeric: true }));
    const retailers = cat.retailers;
    const sum = assortmentSummary(cat, list);
    const all = [...sum.values()].reduce((a, s) => ({ target: a.target + s.target, listed: a.listed + s.listed, out: a.out + s.out }), { target: 0, listed: 0, out: 0 });
    const redraw = () => set({});

    const save = async () => {
      busy = true; message = null; redraw();
      try {
        await saveTargets(cat.auth.client, saved, edit);
        cat.targets = new Map([...edit].filter(([, r]) => r.size));
        edit = null;
        message = { text: "Surtido objetivo guardado para todo el equipo.", tone: "info" };
      } catch (err) {
        message = { text: `No se pudo guardar: ${err.message}`, tone: "error" };
      }
      busy = false;
      redraw();
    };
    const exportRows = products.flatMap((p) => [...list.get(p.id)].map((r) => ({ p, r, st: cellState(p, r) })));
    const buttons = edit
      ? [h("button", { class: "btn primary", disabled: busy, onclick: save }, busy ? "Guardando…" : "Guardar"),
        h("button", { class: "btn", disabled: busy, onclick: () => { edit = null; message = null; redraw(); } }, "Cancelar")]
      : [live && h("button", { class: "btn primary", onclick: () => { edit = copy(list); message = null; redraw(); } }, isDraft ? "Corregir y guardar" : "Editar"),
        h("button", { class: "btn", onclick: () => downloadXlsx("TRI_surtido_objetivo.xlsx", [{ name: "Surtido objetivo", rows: exportRows, columns: [
          { label: "Tienda", key: "r", width: 20 }, { label: "Marca", value: (x) => x.p.brand, width: 12 }, { label: "Producto", value: (x) => x.p.model, width: 24 },
          { label: "Categoría", value: (x) => x.p.category, width: 26 }, { label: "Estado", value: (x) => STATE[x.st].label, width: 14 }] }]) }, "Exportar Excel")];

    const addable = edit && cat.products.filter((p) => !edit.has(p.id));
    const add = (e) => {
      const p = addable.find((x) => x.model.toLowerCase() === e.target.value.trim().toLowerCase());
      if (p) { edit = new Map([[p.id, new Set(likelyRetailers(cat, p))], ...edit]); redraw(); }   // on top, in view
    };
    const cell = (p, r) => {
      const wanted = list.get(p.id).has(r);
      if (edit) {
        return h("td", { class: "cell" }, h("input", { type: "checkbox", checked: wanted, "aria-label": `${p.model} · ${r}`,
          onchange: (e) => { edit.get(p.id)[e.target.checked ? "add" : "delete"](r); } }));
      }
      const st = STATE[cellState(p, r)];
      return h("td", { class: "cell" }, wanted ? chip(st.label, `status ${st.tone}`, st.title ? { title: st.title } : {}) : h("span", { class: "muted", title: "No está en el objetivo de esta tienda" }, "·"));
    };

    return [
      pageHeader("Surtido objetivo", "Los productos clave que cada tienda debería tener y los que faltan. «Falta» quiere decir que TRI no conoce una ficha en esa tienda: puede que lo venda sin que tengamos el enlace.", buttons),
      message && h("p", { class: `notice ${message.tone}`, role: "status" }, message.text),
      isDraft && h("p", { class: "notice info" }, h("strong", {}, "Borrador de TRI. "),
        "Son los productos que más venden en Amazon y los que ya están en tres tiendas o más, en las tiendas que ya venden esa categoría. Quita, añade y guarda: desde entonces el Radar avisará de lo que falte."),
      cat.amazonDaily && isDraft && !edit && h("p", { class: "muted small" }, "Las ventas de Amazon aún se están cargando; el borrador puede cambiar."),
      h("div", { class: "kpis" },
        kpi("Productos clave", products.length, "en la lista"),
        kpi("Surtido cubierto", all.target ? pct(all.listed / all.target) : "—", `${num(all.listed)} de ${num(all.target)}`),
        kpi("Altas que pedir", all.target - all.listed, "producto y tienda", all.target - all.listed ? "bad" : ""),
        kpi("Agotados", all.out, "del surtido objetivo", all.out ? "warn" : "")),
      products.length || edit ? h("section", { class: "card" },
        edit && h("div", { class: "assort-add" },
          h("input", { type: "search", class: "search", list: "assort-products", placeholder: "Añadir producto por modelo…", "aria-label": "Añadir producto", onchange: add }),
          h("datalist", { id: "assort-products" }, addable.map((p) => h("option", { value: p.model })))),
        h("div", { class: "table-scroll" }, h("table", { class: "table compact assort" },
          h("thead", {}, h("tr", {}, h("th", { class: "lead" }, "Producto"), retailers.map((r) => h("th", { class: "cell" }, retailerLink(r))), edit && h("th", {}, ""))),
          h("tbody", {},
            !edit && h("tr", { class: "total" }, h("td", { class: "lead" }, h("strong", {}, "Cubierto")), retailers.map((r) => {
              const s = sum.get(r);
              return h("td", { class: "cell" }, s.target ? [h("strong", {}, pct(s.listed / s.target)), h("div", { class: "muted small" }, `${s.listed} de ${s.target}`)] : "—");
            })),
            products.map((p) => h("tr", {},
              h("td", { class: "lead" }, h("a", { href: productHref(p), class: "strong-link" }, p.model), h("div", { class: "muted small" }, p.category)),
              retailers.map((r) => cell(p, r)),
              edit && h("td", {}, h("button", { class: "btn small", "aria-label": `Quitar ${p.model}`, onclick: () => { edit.delete(p.id); redraw(); } }, "Quitar"))))))))
        : emptyState("No hay productos en la lista."),
    ];
  },
};
