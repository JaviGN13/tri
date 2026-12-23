// Amazon Vendor > ASIN sin producto: the ASINs that TRI could not link, best sellers first, with a suggestion to
// confirm, another product to choose or "not in our catalogue" (data/asinLinks.js).

import { can } from "../data/access.js";
import { h, extLink } from "../core/dom.js";
import { num, pct } from "../core/format.js";
import { downloadXlsx } from "../core/xlsx.js";
import { emptyState, chip, kpi, productHref } from "../core/ui.js";
import { unmappedAsins, applyAsinLinks, saveAsinLink } from "../data/asinLinks.js";

const SHOW = 50;
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
let last = null, error = null;      // last decision, to be able to correct it

export function unmappedView(cat, params, set) {
  const { rows, revenue, share } = unmappedAsins(cat);
  const live = cat.auth?.mode === "supabase" && cat.auth.user && can(cat.access, "amazon", "edit");
  const list = params.sug ? rows.filter((r) => r.suggestion) : rows;
  const shown = list.slice(0, SHOW);
  const byModel = new Map(cat.products.map((p) => [p.model.toLowerCase(), p]));

  const decide = async (r, product, button) => {
    button.disabled = true;
    error = null;
    try {
      await saveAsinLink(cat.auth.client, r.asin, product ? product.id : null);
      if (!cat.amazon.items.some((i) => i.asin === r.asin)) cat.amazon.items.push({ asin: r.asin });
      applyAsinLinks(cat.amazon.items, [{ asin: r.asin, product_id: product ? product.id : null }], cat.products);
      last = { asin: r.asin, title: r.title, model: product?.model || null };
    } catch (err) { error = err.message; }
    set({});
  };
  const undo = () => {
    const i = cat.amazon.items.find((x) => x.asin === last.asin);
    if (i) Object.assign(i, { product_id: null, model: null, brand: null, mapping_method: "unmapped" });
    last = null;
    set({});
  };

  return [
    h("p", { class: "muted" }, "ASIN de tus cuentas Vendor que TRI no ha podido unir a un producto. La sugerencia sale del modelo o del título de Amazon y solo se aplica si la confirmas."),
    error && h("p", { class: "notice error", role: "alert" }, "No se pudo guardar: ", error),
    last && h("p", { class: "notice info", role: "status" }, h("strong", { "data-no-i18n": "" }, last.asin), " ", last.model ? h("span", {}, `guardado como ${last.model}.`) : h("span", {}, "guardado como fuera de catálogo."),
      " ", h("button", { class: "btn link", onclick: undo }, "Cambiar")),
    h("div", { class: "kpis" },
      kpi("ASIN sin producto", rows.length, "en las cuentas Vendor", rows.length ? "warn" : ""),
      kpi("Ventas sin producto", eur.format(revenue), share == null ? "" : `${pct(share)} de las ventas de 28 días`, share > 0.05 ? "bad" : ""),
      kpi("Con sugerencia", rows.filter((r) => r.suggestion).length, "para confirmar")),
    h("section", { class: "card" },
      h("div", { class: "panel-tools" },
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: Boolean(params.sug), onchange: (e) => set({ sug: e.target.checked ? "1" : "" }) }), " ", h("span", {}, "Solo con sugerencia")),
        h("button", { class: "btn small", onclick: () => downloadXlsx("TRI_asin_sin_producto.xlsx", [{ name: "ASIN sin producto", rows: list, columns: [
          { label: "ASIN", key: "asin", width: 14 }, { label: "Título Amazon", key: "title", width: 70 }, { label: "Modelo Amazon", value: (r) => r.item.model_number, width: 20 },
          { label: "Ventas 28 días (EUR)", key: "revenue", width: 16 }, { label: "Unidades", key: "units", width: 10 }, { label: "Sugerencia", value: (r) => r.suggestion?.product.model, width: 22 }] }]) }, "Exportar Excel")),
      h("datalist", { id: "asin-products" }, cat.products.map((p) => h("option", { value: p.model }))),
      list.length > shown.length && h("p", { class: "muted small" }, `Se muestran ${shown.length} de ${num(list.length)}. El Excel incluye todos.`),
      shown.length ? h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
        h("thead", {}, h("tr", {}, h("th", {}, "ASIN"), h("th", {}, "En Amazon"), h("th", { class: "num" }, "Ventas 28 días"), h("th", {}, "Sugerencia"), live && h("th", {}, "Otro producto"), live && h("th", {}, ""))),
        h("tbody", {}, shown.map((r) => h("tr", {},
          h("td", { class: "nowrap" }, extLink(`https://www.amazon.es/dp/${encodeURIComponent(r.asin)}`, r.asin)),
          h("td", { class: "small" }, h("span", { class: "clamp", title: r.title || "" }, r.title || "Sin datos de catálogo"), r.item.model_number && h("div", { class: "muted" }, r.item.model_number)),
          h("td", { class: "num" }, r.revenue == null ? "—" : eur.format(r.revenue)),
          h("td", {}, r.suggestion ? [h("a", { class: "strong-link", href: productHref(r.suggestion.product) }, r.suggestion.product.model),
            h("div", { class: "muted small" }, r.suggestion.from === "modelo" ? "por el modelo" : "por el título"),
            r.suggestion.doubt && chip("Puede ser otra versión", "status warn", { title: r.suggestion.doubt }),
            live && h("div", {}, h("button", { class: "btn small", onclick: (e) => decide(r, r.suggestion.product, e.target) }, "Confirmar"))]
            : h("span", { class: "muted small" }, "Ningún modelo parecido")),
          live && h("td", {}, h("input", { type: "search", class: "search asin-pick", list: "asin-products", placeholder: "Modelo…", "aria-label": `Producto de ${r.asin}`,
            onchange: (e) => { const p = byModel.get(e.target.value.trim().toLowerCase()); if (p) decide(r, p, e.target); } })),
          live && h("td", {}, h("button", { class: "btn small", onclick: (e) => decide(r, null, e.target) }, "Fuera de catálogo")))))))
        : emptyState("Todos los ASIN tienen producto."))];
}
