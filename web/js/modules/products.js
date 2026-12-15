// Por producto: one row per product (TC retail models merged into their Tapo product) with its scorecard.
// With a retailer filter, the scores are for that retailer only. Each row opens the product's own page.

import { h } from "../core/dom.js";
import { num } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { filterProducts, LINK_STATUS_ES } from "../data/model.js";
import { productScore } from "../data/scoring.js";
import { pageHeader, productFilters, productTitle, thumb, chip, emptyState, productHref } from "../core/ui.js";
import { scoreHead, scoreCells, sortHeader, sortRows, scoreAccessors, scoreLegend, scoreCsvColumns, viewToggle } from "../core/scorecard.js";

const PAGE_SIZE = 100;

function csvColumns() {
  return [
    { label: "Marca", value: (r) => r.p.brand }, { label: "Sección", value: (r) => r.p.section },
    { label: "Categoría", value: (r) => r.p.category }, { label: "Subcategoría", value: (r) => r.p.subcategory },
    { label: "Modelo", value: (r) => r.p.model }, { label: "Modelos retail equivalentes", value: (r) => r.p.aliases },
    { label: "Nombre", value: (r) => r.p.name }, { label: "Variantes", value: (r) => r.p.variants.length },
    { label: "Tiendas (web oficial)", value: (r) => r.p.officialRetailers },
    { label: "Tiendas (no oficial)", value: (r) => r.p.otherRetailers },
    { label: "Estado enlaces", value: (r) => LINK_STATUS_ES[r.p.linkStatus] },
    ...scoreCsvColumns((r) => r.s),
    { label: "URL oficial", value: (r) => r.p.officialUrl },
  ];
}

export default {
  id: "products",
  title: "Productos",
  icon: "▦",
  status: "ready",
  description: "Catálogo oficial con su puntuación en las tiendas.",
  render({ cat, params, set }) {
    // The retailer filter sets where products are scored; products missing there stay in the list with 0.
    const products = filterProducts(cat.products, { ...params, retailer: "" });
    let rows = products.map((p) => ({ p, s: productScore(p, cat.retailers, params.retailer) }));
    rows = sortRows(rows, params.sort, {
      model: (r) => r.p.model, category: (r) => r.p.category, variants: (r) => r.p.variants.length, ...scoreAccessors((r) => r.s),
    });
    const page = Math.max(1, Number(params.page) || 1);
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const variants = products.reduce((n, p) => n + p.variants.length, 0);
    const keep = { sort: params.sort, view: params.view };
    const go = (p) => { location.hash = productHref(p); };

    const table = rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "table hover scorecard" },
      scoreHead([sortHeader("Producto", "model", params, set, "lead"), h("th", {}, "Tiendas")], params, set),
      h("tbody", {}, shown.map(({ p, s }) => h("tr", {
        tabindex: 0, onclick: (e) => { if (!e.target.closest("a")) go(p); }, onkeydown: (e) => { if (e.key === "Enter") go(p); },
      },
        h("td", { class: "lead name" }, h("div", { class: "prod-cell" }, thumb(p.imageUrl, p.model),
          h("div", {}, h("a", { href: productHref(p), class: "strong-link" }, productTitle(p)),
            h("div", { class: "muted small clamp" }, p.name || ""),
            h("div", { class: "muted small" }, [p.category, p.subcategory].filter(Boolean).join(" · "))))),
        h("td", { class: "retailers" }, p.officialRetailers.length ? p.officialRetailers.map((r) => chip(r, "retailer"))
          : chip("Sin enlaces oficiales", "warn"), p.otherRetailers.map((r) => chip(r, "retailer unofficial"))),
        scoreCells(s, params)))))) : emptyState("Ningún producto coincide con los filtros.");

    return [
      pageHeader(null, `${num(products.length)} productos · ${num(variants)} variantes` +
        (params.retailer ? ` · puntuación en ${params.retailer}` : " · puntuación en todas las tiendas"),
        viewToggle(params, (x) => set({ ...keep, ...x })),
        h("button", { class: "btn", onclick: () => downloadCsv("TRI_productos.csv", csvColumns(), rows) }, "Exportar CSV")),
      productFilters(cat, params, (patch, o) => set({ ...keep, ...patch }, o)),
      scoreLegend(),
      table,
      pages > 1 && h("nav", { class: "pager" },
        h("button", { class: "btn small", disabled: page <= 1, onclick: () => set({ ...keep, page: page - 1 }) }, "‹ Anterior"),
        h("span", { class: "muted" }, `Página ${page} de ${pages}`),
        h("button", { class: "btn small", disabled: page >= pages, onclick: () => set({ ...keep, page: page + 1 }) }, "Siguiente ›")),
    ];
  },
};

