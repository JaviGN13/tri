// Opportunity Radar: risks, opportunities and insights found by rules over the data TRI already has
// (data/radar.js). Every row shows the numbers that triggered it, the source and the date of that data.
// Thresholds are edited on the "Reglas" tab and kept in this browser.

import { h, clear, append, extLink } from "../core/dom.js";
import { num, dateTime } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { downloadXlsx } from "../core/xlsx.js";
import { loadRecentEvents } from "../data/supabase.js";
import { weeklyChanges, pagesToFix, WEEK_DAYS, MIN_PRICE_PCT } from "../data/weekly.js";
import { filterProducts } from "../data/model.js";
import { buildHash } from "../core/router.js";
import { pageHeader, productFilters, emptyState, chip, kpi, productHref, retailerLink, stoppedNotice } from "../core/ui.js";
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
  const items = [["", "Esta semana"], ["all", "Hallazgos"], ["rules", "Reglas"]];
  return h("div", { class: "segmented", role: "tablist" }, items.map(([id, label]) =>
    h("button", { class: current === id ? "on" : "", role: "tab", "aria-selected": String(current === id),
      onclick: () => set({ tab: id, type: "", rule: "" }) }, label)));
}

// ---------- Weekly review ----------

let eventsCache = null;   // { at, rows }: changing a filter does not read the events again

async function recentEvents(client) {
  if (!eventsCache || Date.now() - eventsCache.at > 5 * 60000) eventsCache = { at: Date.now(), rows: await loadRecentEvents(client, WEEK_DAYS) };
  return eventsCache.rows;
}

const SHOW_CHANGES = 60, SHOW_PAGES = 25;
const productCell = (r) => (r.product ? h("a", { href: productHref(r.product), class: "strong-link" }, r.product.model) : h("span", {}, r.name));
const viewsCell = (r) => h("td", { class: "num" }, r.views ? num(r.views) : h("span", { class: "muted" }, "—"));
const changeText = (r) => [r.before, r.after].filter(Boolean).join(" → ") + (r.pct != null ? ` (${r.pct > 0 ? "+" : ""}${dec1.format(r.pct)} %)` : "");
const dec1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });

function changesTable(rows) {
  const shown = rows.slice(0, SHOW_CHANGES);
  return [
    rows.length > shown.length && h("p", { class: "muted small" }, `Se muestran ${shown.length} de ${num(rows.length)}. El Excel incluye todos.`),
    h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
      h("thead", {}, h("tr", {}, ["Qué ha pasado", "Producto", "Tienda", "Antes → ahora"].map((t) => h("th", {}, t)), h("th", { class: "num" }, "Visitas en Amazon"),
        h("th", {}, "Cuándo"), h("th", {}, ""))),
      h("tbody", {}, shown.map((r) => h("tr", {},
        h("td", {}, chip(r.label, `status ${r.tone}`)),
        h("td", {}, productCell(r)),
        h("td", {}, r.retailer ? retailerLink(r.retailer) : "—"),
        h("td", { class: "small", "data-no-i18n": "" }, changeText(r) || "—"),
        viewsCell(r),
        h("td", { class: "small nowrap" }, dateTime(r.at)),
        h("td", { class: "url" }, r.url ? extLink(r.url, "abrir") : ""))))))];
}

function pagesTable(rows) {
  const shown = rows.slice(0, SHOW_PAGES);
  return [
    rows.length > shown.length && h("p", { class: "muted small" }, `Se muestran ${shown.length} de ${num(rows.length)}. El Excel incluye todos.`),
    h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
      h("thead", {}, h("tr", {}, ["Producto", "Tienda", "Qué corregir"].map((t) => h("th", {}, t)), h("th", { class: "num" }, "Visitas en Amazon"), h("th", {}, ""))),
      h("tbody", {}, shown.map((r) => h("tr", {},
        h("td", {}, productCell(r)), h("td", {}, retailerLink(r.retailer)),
        h("td", { class: "small" }, r.problems.map((x) => h("div", {}, x))),
        viewsCell(r), h("td", { class: "url" }, r.url ? extLink(r.url, "abrir") : ""))))))];
}

const isoDay = (v) => (v ? String(v).slice(0, 10) : "");
const SHEET_CHANGES = [{ label: "Qué ha pasado", key: "label", width: 22 }, { label: "Marca", value: (r) => r.product?.brand, width: 12 },
  { label: "Producto", key: "name", width: 24 }, { label: "Tienda", key: "retailer", width: 20 }, { label: "Antes", key: "before", width: 22 },
  { label: "Ahora", key: "after", width: 30 }, { label: "Cambio %", value: (r) => (r.pct == null ? null : Math.round(r.pct * 10) / 10), width: 11 },
  { label: "Visitas en Amazon (28 días)", value: (r) => r.views || null, width: 16 }, { label: "Fecha", value: (r) => isoDay(r.at), width: 12 },
  { label: "URL", key: "url", width: 50 }];
const SHEET_PAGES = [{ label: "Marca", value: (r) => r.product?.brand, width: 12 }, { label: "Producto", key: "name", width: 24 },
  { label: "Tienda", key: "retailer", width: 20 }, { label: "Qué corregir", value: (r) => r.problems.join("; "), width: 70 },
  { label: "Visitas en Amazon (28 días)", value: (r) => r.views || null, width: 16 }, { label: "Dato leído", value: (r) => isoDay(r.at), width: 12 },
  { label: "URL", key: "url", width: 50 }];

function weekView(cat, params, set) {
  const products = filterProducts(cat.products, { ...params, retailer: "" });
  const all = !["q", "brand", "section", "category", "links"].some((k) => params[k]);
  const pages = pagesToFix(cat, products, { config: loadConfig(), retailer: params.retailer });
  const box = h("div");
  const live = cat.auth?.mode === "supabase" && cat.auth.user;

  const draw = (changes, note) => {
    const n = (...kinds) => changes.rows.filter((r) => kinds.includes(r.kind)).length;
    append(clear(box), [
      h("div", { class: "kpis" },
        kpi("Se han agotado", n("out_of_stock"), "fichas", n("out_of_stock") ? "bad" : ""),
        kpi("Cambian de precio", n("price_up", "price_down"), `${MIN_PRICE_PCT} % o más`),
        kpi("Buy Box perdida", n("buybox_lost"), "fichas de Amazon", n("buybox_lost") ? "bad" : ""),
        kpi("Promociones nuevas", n("promo_start"), "en la semana"),
        kpi("Fichas que corregir", pages.length, "según las reglas del Radar")),
      h("section", { class: "card" },
        h("div", { class: "panel-tools" }, h("h2", {}, "Qué ha cambiado en 7 días"),
          h("button", { class: "btn small", onclick: () => downloadXlsx(`TRI_semana_${new Date().toISOString().slice(0, 10)}.xlsx`, [
            { name: "Cambios de la semana", columns: SHEET_CHANGES, rows: changes.rows },
            { name: "Fichas que corregir", columns: SHEET_PAGES, rows: pages }]) }, "Exportar Excel")),
        h("p", { class: "muted small" }, "Primero lo más grave y, dentro de cada tipo, los productos más vistos en Amazon. Cada oferta cuenta una vez: su valor al empezar la semana y el de ahora."),
        note || (changes.rows.length ? changesTable(changes.rows) : emptyState("Sin cambios relevantes esta semana con estos filtros.")),
        changes.undone > 0 && h("p", { class: "muted small" }, `Otros ${num(changes.undone)} cambios fueron pequeños o volvieron a su valor inicial.`)),
      h("section", { class: "card" },
        h("h2", {}, "Fichas que corregir"),
        h("p", { class: "muted small" }, "Una línea por ficha con todo lo que falla: contenido incompleto, otro idioma o un enlace que parece de otro producto."),
        pages.length ? pagesTable(pages) : emptyState("Ninguna ficha que corregir con estos filtros.")),
    ]);
  };

  const none = { rows: [], undone: 0 };
  if (!live) draw(none, emptyState("Los cambios de la semana se ven con sesión iniciada (datos en vivo)."));
  else {
    const show = (rows) => draw(weeklyChanges(rows, cat, products, { retailer: params.retailer, all }));
    if (eventsCache) show(eventsCache.rows);
    else append(clear(box), [h("div", { class: "loading small" }, h("div", { class: "spinner" }))]);
    recentEvents(cat.auth.client).then(show)
      .catch((err) => draw(none, h("p", { class: "notice error" }, "No se pudieron cargar los cambios de la semana: ", err.message)));
  }
  return [stoppedNotice(cat, params.retailer), productFilters(cat, params, set), box];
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
    const tab = ["rules", "all"].includes(params.tab) ? params.tab : params.type || params.rule ? "all" : "";
    const exportBtn = tab === "all" && h("button", { class: "btn", onclick: () => {
      const rows = sortFindings(visible(cat, params))
        .filter((f) => (!params.type || f.type === params.type) && (!params.rule || f.rule === params.rule));
      downloadCsv("TRI_radar.csv", CSV, rows);
    } }, "Exportar CSV");
    return [
      pageHeader("Radar", "Riesgos, oportunidades e insights detectados con reglas sobre los datos que ya tiene TRI. " +
        "Cada señal muestra los números que la disparan, la fuente y la fecha del dato. Una señal desaparece sola cuando el dato deja de cumplir la regla.",
        tabs(tab, set), exportBtn),
      ...(tab === "rules" ? rulesView(set) : tab === "all" ? findingsView(cat, { ...params, tab }, (patch) => set({ tab, ...patch })) : weekView(cat, params, set)),
    ];
  },
};
