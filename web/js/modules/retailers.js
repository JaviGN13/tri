// Por tienda: scorecard of each retailer over the filtered products, one block per pillar.

import { h } from "../core/dom.js";
import { num, pct } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { filterProducts } from "../data/model.js";
import { retailerScores } from "../data/scoring.js";
import { gapHint } from "../data/coverage.js";
import { buildHash } from "../core/router.js";
import { monitorState, MONITOR } from "../data/sourceHealth.js";
import { chip, pageHeader, productFilters, emptyState } from "../core/ui.js";
import { scoreHead, scoreCells, sortHeader, sortRows, scoreAccessors, scoreLegend, scoreCsvColumns, viewToggle } from "../core/scorecard.js";

/** Tooltip for blocks without values at this retailer (why the data is missing). */
function hintsFor(cat, r) {
  const hint = gapHint(cat.listings, r.retailer);
  return hint ? { price: hint, trust: hint, content: hint } : {};
}

/** Retailers that TRI cannot read say so next to their name: their missing scores are not bad scores. */
function monitorChip(cat, retailer) {
  const m = monitorState(cat.listings, retailer);
  return m && m.state !== "ok" ? h("div", {}, chip(MONITOR[m.state].label, `status ${MONITOR[m.state].tone}`, { title: m.reason })) : null;
}

export default {
  id: "retailers",
  title: "Tiendas",
  icon: "◫",
  status: "ready",
  description: "Puntuación de cada tienda.",
  render({ cat, params, set }) {
    const products = filterProducts(cat.products, { ...params, retailer: "" });
    let rows = retailerScores(products, cat.retailers);   // always every retailer; one retailer = its own page
    rows = sortRows(rows, params.sort || "-presence", {
      retailer: (r) => r.retailer, products: (r) => r.products, direct: (r) => r.direct, ...scoreAccessors(),
    });
    const keep = { sort: params.sort, view: params.view };
    const link = (r) => buildHash("retailer", { name: r.retailer, brand: params.brand, section: params.section, category: params.category, q: params.q, view: params.view });

    return [
      pageHeader(null, `${num(rows.length)} tiendas · ${num(products.length)} productos en el filtro`,
        viewToggle(params, (p) => set({ ...keep, ...p })),
        h("button", { class: "btn", onclick: () => downloadCsv("TRI_tiendas.csv", [
          { label: "Tienda", key: "retailer" }, { label: "Productos aplicables", key: "products" },
          { label: "Con algún enlace", key: "listed" }, { label: "Con ficha de producto", key: "direct" },
          ...scoreCsvColumns(),
        ], rows) }, "Exportar CSV")),
      // Choosing a Tienda here opens that retailer's page (with the other filters) instead of filtering the list.
      productFilters(cat, params, (patch, o) => (patch.retailer
        ? (location.hash = link({ retailer: patch.retailer }))
        : set({ ...keep, ...patch }, o))),
      scoreLegend(),
      rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "table hover scorecard" },
        scoreHead([sortHeader("Tienda", "retailer", params, set, "lead"), sortHeader("Productos", "products", params, set, "num"),
          sortHeader("Con ficha", "direct", params, set, "num")], params, set),
        h("tbody", {}, rows.map((r) => h("tr", { tabindex: 0, onclick: () => { location.hash = link(r); },
          onkeydown: (e) => { if (e.key === "Enter") location.hash = link(r); } },
          h("td", { class: "lead" }, h("a", { href: link(r), class: "strong-link" }, r.retailer), monitorChip(cat, r.retailer)),
          h("td", { class: "num" }, num(r.products)),
          h("td", { class: "num" }, num(r.direct), h("div", { class: "muted small" }, r.products ? pct(r.direct / r.products) : "—")),
          scoreCells(r, params, hintsFor(cat, r))))))) : emptyState("Ninguna tienda coincide con los filtros."),
    ];
  },
};
