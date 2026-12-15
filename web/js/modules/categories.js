// Por categoría: scorecard by category (grouped by section) over the filtered products.

import { h } from "../core/dom.js";
import { num } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { filterProducts } from "../data/model.js";
import { categoryScores } from "../data/scoring.js";
import { buildHash } from "../core/router.js";
import { pageHeader, productFilters, emptyState } from "../core/ui.js";
import { scoreHead, scoreCells, sortHeader, sortRows, scoreAccessors, scoreLegend, scoreCsvColumns, viewToggle } from "../core/scorecard.js";

export default {
  id: "categories",
  title: "Categorías",
  icon: "▤",
  status: "ready",
  description: "Puntuación por categoría.",
  render({ cat, params, set }) {
    // The retailer filter sets where products are scored; products missing there stay in the list with 0.
    const products = filterProducts(cat.products, { ...params, retailer: "" });
    let rows = categoryScores(products, cat.retailers, params.retailer);
    rows = sortRows(rows, params.sort || "section", {
      section: (r) => `${r.section} ${r.category}`, category: (r) => r.category, count: (r) => r.count, ...scoreAccessors(),
    });
    const keep = { sort: params.sort, view: params.view };
    const link = (r) => buildHash("products", { category: r.category, section: r.section, retailer: params.retailer, brand: params.brand, q: params.q, view: params.view });

    return [
      pageHeader(null, `${num(rows.length)} categorías · ${num(products.length)} productos` +
        (params.retailer ? ` · puntuación en ${params.retailer}` : ""),
        viewToggle(params, (p) => set({ ...keep, ...p })),
        h("button", { class: "btn", onclick: () => downloadCsv("TRI_categorias.csv", [
          { label: "Sección", key: "section" }, { label: "Categoría", key: "category" }, { label: "Productos", key: "count" },
          ...scoreCsvColumns(),
        ], rows) }, "Exportar CSV")),
      productFilters(cat, params, (patch, o) => set({ ...keep, ...patch }, o)),
      scoreLegend(),
      rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "table hover scorecard" },
        scoreHead([sortHeader("Categoría", "category", params, set, "lead"), sortHeader("Productos", "count", params, set, "num")], params, set),
        h("tbody", {}, rows.map((r) => h("tr", { tabindex: 0, onclick: () => { location.hash = link(r); },
          onkeydown: (e) => { if (e.key === "Enter") location.hash = link(r); } },
          h("td", { class: "lead" }, h("a", { href: link(r), class: "strong-link" }, r.category), h("div", { class: "muted small" }, r.section)),
          h("td", { class: "num" }, num(r.count)),
          scoreCells(r, params)))))) : emptyState("Ninguna categoría coincide con los filtros."),
    ];
  },
};
