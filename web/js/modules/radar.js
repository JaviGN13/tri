// Opportunity Radar: risks, opportunities and insights found by rules over the data TRI already has
// (data/radar.js). Every row shows the numbers that triggered it, the source and the date of that data.
// Thresholds are edited on the "Reglas" tab and kept in this browser.

import { h, extLink } from "../core/dom.js";
import { num, dateTime } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { filterProducts } from "../data/model.js";
import { pageHeader, productFilters, emptyState, chip, kpi, productHref, retailerLink } from "../core/ui.js";
import { RULES, TYPES, radarFindings, sortFindings, mergeConfig, defaultConfig } from "../data/radar.js";

const KEY = "tri.radar.rules";
const MAX_ROWS = 300;

function loadConfig() {
  try { return mergeConfig(JSON.parse(localStorage.getItem(KEY) || "null")); } catch { return defaultConfig(); }
}
function saveConfig(cfg) {
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* private mode: this session only */ }
}

function tabs(current, set) {
  const items = [["", "Hallazgos"], ["rules", "Reglas"]];
  return h("div", { class: "segmented", role: "tablist" }, items.map(([id, label]) =>
    h("button", { class: current === id ? "on" : "", role: "tab", "aria-selected": String(current === id),
      onclick: () => set({ tab: id }) }, label)));
}

const CSV = [
  { label: "Tipo", value: (f) => TYPES[f.type].label }, { label: "Señal", value: (f) => f.label },
  { label: "Marca", value: (f) => f.product?.brand || "" }, { label: "Modelo", value: (f) => f.product?.model || "" },
  { label: "Categoría", value: (f) => f.product?.category || "" }, { label: "Tienda", value: (f) => f.retailer || "" },
  { label: "Evidencia", value: (f) => f.evidence }, { label: "Fuente", value: (f) => f.source?.label || "" },
  { label: "Fecha del dato", value: (f) => f.source?.at || "" }, { label: "URL", value: (f) => f.url || "" },
];

function findingsView(cat, params, set) {
  const cfg = loadConfig();
  const products = filterProducts(cat.products, params);
  let all = radarFindings(cat, products, cfg);
  if (params.retailer) all = all.filter((f) => !f.retailer || f.retailer === params.retailer);
  const count = (t) => all.filter((f) => f.type === t).length;
  const list = sortFindings(all.filter((f) => (!params.type || f.type === params.type) && (!params.rule || f.rule === params.rule)));
  const shown = list.slice(0, MAX_ROWS);
  const ruleOptions = RULES.filter((r) => cfg[r.id].enabled).map((r) => [r.id, r.label]);

  return [
    productFilters(cat, params, set, [
      { key: "type", label: "Tipo", options: Object.entries(TYPES).map(([k, t]) => [k, t.plural]) },
      { key: "rule", label: "Señal", options: ruleOptions },
    ]),
    h("div", { class: "kpis" },
      kpi("Riesgos", count("risk"), "requieren atención", count("risk") ? "bad" : ""),
      kpi("Oportunidades", count("opportunity"), "margen de mejora"),
      kpi("Insights", count("insight"), "cambios a tener en cuenta"),
      kpi("Productos afectados", new Set(all.filter((f) => f.product).map((f) => f.product.id)).size, `de ${num(products.length)} en el filtro`)),
    list.length ? h("section", { class: "card" },
      list.length > shown.length && h("p", { class: "muted small" }, `Se muestran ${shown.length} de ${num(list.length)}. El CSV incluye todos.`),
      h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
        h("thead", {}, h("tr", {}, ["Tipo", "Señal", "Producto", "Tienda", "Evidencia", "Fuente", ""].map((t) => h("th", {}, t)))),
        h("tbody", {}, shown.map((f) => h("tr", {},
          h("td", {}, chip(TYPES[f.type].label, `status ${TYPES[f.type].tone}`)),
          h("td", {}, f.label),
          h("td", {}, f.product
            ? h("a", { href: productHref(f.product), class: "strong-link" }, f.product.model)
            : h("span", { class: "muted" }, "—")),
          h("td", {}, f.retailer ? retailerLink(f.retailer) : h("span", { class: "muted" }, "—")),
          h("td", { class: "small" }, f.evidence),
          h("td", { class: "small nowrap" }, f.source?.label || "", h("div", { class: "muted" }, f.source?.at ? dateTime(f.source.at) : "fecha desconocida")),
          h("td", { class: "url" }, f.url ? extLink(f.url, "abrir") : "")))))))
      : emptyState("Ninguna señal con estos filtros y reglas."),
  ];
}

function rulesView(set) {
  const cfg = loadConfig();
  const save = () => { saveConfig(cfg); set({}); };
  return [
    h("p", { class: "muted" }, "Activa o desactiva cada regla y ajusta sus umbrales. Se guardan en este navegador. " +
      "Los datos se actualizan con cada ejecución de TRI (precios cada hora, catálogo semanal, Amazon Vendor a diario)."),
    h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
      h("thead", {}, h("tr", {}, ["Activa", "Tipo", "Regla", "Umbrales", "Cómo se calcula"].map((t) => h("th", {}, t)))),
      h("tbody", {}, RULES.map((r) => h("tr", {},
        h("td", {}, h("input", { type: "checkbox", checked: cfg[r.id].enabled, "aria-label": r.label,
          onchange: (e) => { cfg[r.id].enabled = e.target.checked; save(); } })),
        h("td", {}, chip(TYPES[r.type].label, `status ${TYPES[r.type].tone}`)),
        h("td", {}, h("strong", {}, r.label)),
        h("td", { class: "small" }, Object.keys(r.params).length ? Object.entries(r.params).map(([k, p]) => h("label", { class: "rule-param" },
          p.label, " ", h("input", { type: "number", step: "any", value: cfg[r.id][k], style: "width:6em",
            onchange: (e) => {   // an empty box goes back to the default, not to 0
              const v = e.target.value === "" ? p.value : Number(e.target.value);
              if (Number.isFinite(v)) { cfg[r.id][k] = v; save(); }
            } })))
          : h("span", { class: "muted" }, "—")),
        h("td", { class: "small" }, r.how)))))),
    h("button", { class: "btn link", onclick: () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } set({}); } },
      "Volver a los valores por defecto"),
  ];
}

export default {
  id: "radar",
  title: "Radar",
  icon: "radar",
  status: "ready",
  description: "Riesgos, oportunidades e insights detectados con reglas sobre los datos de TRI.",
  render({ cat, params, set }) {
    const tab = params.tab === "rules" ? "rules" : "";
    const exportBtn = tab === "" && h("button", { class: "btn", onclick: () => {
      const products = filterProducts(cat.products, params);
      const rows = sortFindings(radarFindings(cat, products, loadConfig()))
        .filter((f) => (!params.retailer || !f.retailer || f.retailer === params.retailer) &&
          (!params.type || f.type === params.type) && (!params.rule || f.rule === params.rule));
      downloadCsv("TRI_radar.csv", CSV, rows);
    } }, "Exportar CSV");
    return [
      pageHeader("Radar", "Riesgos, oportunidades e insights detectados con reglas sobre los datos que ya tiene TRI. " +
        "Cada señal muestra los números que la disparan, la fuente y la fecha del dato. Una señal desaparece sola cuando el dato deja de cumplir la regla.",
        tabs(tab, set), exportBtn),
      ...(tab === "rules" ? rulesView(set) : findingsView(cat, params, set)),
    ];
  },
};
