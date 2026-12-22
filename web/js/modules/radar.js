// Opportunity Radar: risks, opportunities and insights found by rules over the data TRI already has
// (data/radar.js). Every row shows the numbers that triggered it, the source and the date of that data.
// Thresholds are edited on the "Reglas" tab and kept in this browser.

import { h, extLink } from "../core/dom.js";
import { num, dateTime } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { filterProducts } from "../data/model.js";
import { buildHash } from "../core/router.js";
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

/** Findings with the current filters. */
function visible(cat, params, products = filterProducts(cat.products, params)) {
  const all = radarFindings(cat, products, loadConfig());
  return params.retailer ? all.filter((f) => !f.retailer || f.retailer === params.retailer) : all;
}

/** Retailer with most findings of a signal, when it says something ("Carrefour (120)"). */
function topRetailer(list) {
  const n = new Map();
  for (const f of list) if (f.retailer) n.set(f.retailer, (n.get(f.retailer) || 0) + 1);
  return n.size > 1 ? [...n].sort((a, b) => b[1] - a[1])[0] : null;
}

/** One card per signal, by type and in the order of `list` (most serious first); each opens the list of that signal. */
function groupsView(list, params, enabled) {
  const by = Map.groupBy ? Map.groupBy(list, (f) => f.rule) : list.reduce((m, f) => m.set(f.rule, [...(m.get(f.rule) || []), f]), new Map());
  const quiet = enabled.filter((r) => !by.has(r.id) && (!params.type || r.type === params.type));
  return [
    Object.entries(TYPES).map(([type, t]) => {
      const rules = [...by.keys()].map((id) => enabled.find((r) => r.id === id)).filter((r) => r.type === type);
      return rules.length > 0 && h("section", { class: `signals ty-${type}` },
        h("h2", {}, t.plural),
        h("div", { class: "signal-grid" }, rules.map((r) => {
          const found = by.get(r.id);
          const products = new Set(found.filter((f) => f.product).map((f) => f.product.id)).size;
          const top = params.retailer ? null : topRetailer(found);
          return h("a", { class: "signal", href: buildHash("radar", { ...params, rule: r.id, page: "" }) },
            h("strong", { class: "signal-n" }, num(found.length)),
            h("span", { class: "signal-name" }, r.label),
            h("span", { class: "signal-how" }, r.how),
            h("span", { class: "signal-meta" },
              products > 0 && h("span", {}, `${num(products)} producto${products === 1 ? "" : "s"}`),
              top && h("span", {}, `Más en ${top[0]}: ${num(top[1])}`)));
        })));
    }),
    quiet.length > 0 && h("p", { class: "muted small" }, h("span", {}, "Sin hallazgos ahora:"), " ",
      quiet.map((r, i) => [i > 0 && ", ", h("span", {}, r.label)])),
  ];
}

function table(list) {
  const shown = list.slice(0, MAX_ROWS);
  return h("section", { class: "card" },
    list.length > shown.length && h("p", { class: "muted small" }, `Se muestran ${shown.length} de ${num(list.length)}. El CSV incluye todos.`),
    h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
      h("thead", {}, h("tr", {}, ["Producto", "Tienda", "Evidencia", "Fuente", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, shown.map((f) => h("tr", {},
        h("td", {}, f.product
          ? h("a", { href: productHref(f.product), class: "strong-link" }, f.product.model)
          : h("span", { class: "muted" }, "—")),
        h("td", {}, f.retailer ? retailerLink(f.retailer) : h("span", { class: "muted" }, "—")),
        h("td", { class: "small" }, f.evidence),
        h("td", { class: "small nowrap" }, f.source?.label || "", h("div", { class: "muted" }, f.source?.at ? dateTime(f.source.at) : "fecha desconocida")),
        h("td", { class: "url" }, f.url ? extLink(f.url, "abrir") : "")))))));
}

function findingsView(cat, params, set) {
  const cfg = loadConfig();
  const products = filterProducts(cat.products, params);
  const all = visible(cat, params, products);
  const enabled = RULES.filter((r) => cfg[r.id].enabled);
  const rule = enabled.find((r) => r.id === params.rule);
  const list = sortFindings(all.filter((f) => (!params.type || f.type === params.type) && (!rule || f.rule === rule.id)));
  const count = (t) => all.filter((f) => f.type === t).length;
  // Another type drops the chosen signal: together they would leave an empty page.
  const filter = (patch) => set("type" in patch && patch.type && rule && rule.type !== patch.type ? { ...patch, rule: "" } : patch);

  return [
    productFilters(cat, params, filter, [
      { key: "type", label: "Tipo", options: Object.entries(TYPES).map(([k, t]) => [k, t.plural]) },
      { key: "rule", label: "Señal", options: enabled.filter((r) => !params.type || r.type === params.type).map((r) => [r.id, r.label]) },
    ]),
    rule ? h("div", { class: `signal-head ty-${rule.type}` },
      h("a", { class: "back", href: buildHash("radar", { ...params, rule: "", page: "" }) }, "← Todas las señales"),
      h("h2", {}, h("span", {}, rule.label), " ", h("span", { class: "signal-n" }, num(list.length))),
      h("p", { class: "muted small" }, rule.how))
      : h("div", { class: "kpis" },
        kpi("Riesgos", count("risk"), "requieren atención", count("risk") ? "bad" : ""),
        kpi("Oportunidades", count("opportunity"), "margen de mejora"),
        kpi("Insights", count("insight"), "cambios a tener en cuenta"),
        kpi("Productos afectados", new Set(all.filter((f) => f.product).map((f) => f.product.id)).size, `de ${num(products.length)} en el filtro`)),
    !list.length ? emptyState("Ninguna señal con estos filtros y reglas.") : rule ? table(list) : groupsView(list, params, enabled),
  ];
}

function rulesView(set) {
  const cfg = loadConfig();
  const save = () => { saveConfig(cfg); set({}); };
  return [
    h("p", { class: "muted" }, "Activa o desactiva cada regla y ajusta sus umbrales. Se guardan en este navegador. " +
      "Los datos se actualizan con cada ejecución de TRI (precios varias veces al día, catálogo semanal, Amazon Vendor a diario)."),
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
      const rows = sortFindings(visible(cat, params))
        .filter((f) => (!params.type || f.type === params.type) && (!params.rule || f.rule === params.rule));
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
