// Salud de keywords: which keywords of the keyword repository appear in the titles of our product pages at each
// retailer (data/keywords.js). Data: table `keywords` in Supabase (import with `python -m tri.cli import-keywords`).

import { h, select } from "../core/dom.js";
import { num, pct, fold } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { pageHeader, emptyState, chip, kpi, searchBox } from "../core/ui.js";
import { RETAILER_ORDER } from "../data/model.js";
import { keywordHealth, healthSummary } from "../data/keywords.js";

const MAX_ROWS = 300;
const FILTERS = ["q", "priority", "subcat", "intent", "retailer", "status"];

function cell(c) {
  if (!c) return h("td", { class: "num muted" }, "—");
  const tone = c.hits === 0 ? "low" : c.hits / c.pages >= 0.5 ? "high" : "mid";
  return h("td", { class: `num cov ${tone}`, title: `${c.hits} de ${c.pages} títulos` },
    h("strong", {}, num(c.hits)), h("span", { class: "muted small" }, ` / ${num(c.pages)}`));
}

export default {
  id: "keywords",
  title: "Salud de keywords",
  icon: "search",
  status: "ready",
  description: "Qué keywords del repositorio aparecen en los títulos de nuestras fichas, por tienda.",
  render({ cat, params, set }) {
    const all = cat.keywords || [];
    const header = pageHeader("Salud de keywords",
      "Para cada keyword del repositorio: en cuántos títulos de nuestras fichas aparece, por tienda, dentro de las " +
      "categorías de producto que le corresponden. Solo se revisan títulos leídos (fichas de tienda, Amazon.es y " +
      "catálogo de Amazon Vendor). Las keywords de competidores y de compatibilidad no se esperan en nuestros títulos y no se muestran.");
    if (!all.length) {
      return [header, emptyState(cat.mode === "supabase"
        ? "Aún no hay keywords. Se importan desde el Excel del repositorio con: python -m tri.cli import-keywords <fichero.xlsx>"
        : "Las keywords solo están en la base de datos en vivo (Supabase). Inicia sesión en la plataforma publicada para verlas.")];
    }
    const retailers = RETAILER_ORDER.filter((r) => cat.retailers.includes(r) && (!params.retailer || r === params.retailer));
    const subcats = [...new Set(all.map((k) => k.subcategory).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    const terms = fold(params.q || "").split(" ").filter(Boolean);
    const scope = all.filter((k) => (!params.priority || k.priority === params.priority) &&
      (!params.subcat || k.subcategory === params.subcat) && (!params.intent || k.intent === params.intent) &&
      terms.every((t) => fold(k.keyword).includes(t)));
    let rows = keywordHealth(scope, cat.products, retailers);
    if (params.status === "missing") rows = rows.filter((r) => r.pages > 0 && r.hits === 0);
    if (params.status === "present") rows = rows.filter((r) => r.hits > 0);
    if (params.status === "unchecked") rows = rows.filter((r) => !r.pages);
    rows.sort((a, b) => (a.priority || "Z").localeCompare(b.priority || "Z") || (b.score ?? 0) - (a.score ?? 0));
    const sum = healthSummary(rows, retailers);
    const shown = rows.slice(0, MAX_ROWS);
    const intents = [...new Set(all.map((k) => k.intent).filter(Boolean))].sort();
    const csv = [
      { label: "Keyword", key: "keyword" }, { label: "Prioridad", key: "priority" }, { label: "Subcategoría", key: "subcategory" },
      { label: "Intención", key: "intent" }, { label: "Tipo", key: "type" }, { label: "Score demanda", key: "score" },
      ...retailers.map((r) => ({ label: `${r} (títulos con la keyword / títulos)`, value: (k) => (k.cells[r] ? `${k.cells[r].hits}/${k.cells[r].pages}` : "") })),
      { label: "Uso recomendado", key: "use" },
    ];

    return [
      header,
      h("div", { class: "filters" },
        searchBox(params.q, "Buscar keyword…", set, "Buscar keyword"),
        select("Prioridad", [["A", "Prioridad A"], ["B", "Prioridad B"], ["C", "Prioridad C"]], params.priority, (v) => set({ priority: v })),
        select("Subcategoría", subcats, params.subcat, (v) => set({ subcat: v })),
        select("Intención", intents, params.intent, (v) => set({ intent: v })),
        select("Tienda", RETAILER_ORDER.filter((r) => cat.retailers.includes(r)), params.retailer, (v) => set({ retailer: v })),
        select("Estado", [["missing", "En ningún título"], ["present", "En algún título"], ["unchecked", "Sin títulos que revisar"]],
          params.status, (v) => set({ status: v })),
        FILTERS.some((k) => params[k]) && h("button", { class: "btn link", onclick: () => set(Object.fromEntries(FILTERS.map((k) => [k, ""]))) }, "Quitar filtros"),
        h("button", { class: "btn", onclick: () => downloadCsv("TRI_salud_keywords.csv", csv, rows) }, "Exportar CSV")),
      h("div", { class: "kpis" },
        kpi("Keywords", sum.keywords, `${num(sum.checked)} con títulos que revisar`),
        kpi("En algún título", sum.present, sum.checked ? pct(sum.present / sum.checked) : "—", sum.checked && sum.present / sum.checked < 0.5 ? "warn" : ""),
        kpi("En ningún título", sum.checked - sum.present, "oportunidad de contenido", sum.checked - sum.present ? "bad" : ""),
        kpi("Importadas", all.length, all[0]?.importedAt ? `el ${new Date(all[0].importedAt).toLocaleDateString("es-ES")}` : "")),
      rows.length ? h("section", { class: "card" },
        rows.length > shown.length && h("p", { class: "muted small" }, `Se muestran ${shown.length} de ${num(rows.length)}. El CSV incluye todas.`),
        h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
          h("thead", {}, h("tr", {}, h("th", {}, "Keyword"), h("th", {}, "Prior."), h("th", {}, "Subcategoría"),
            retailers.map((r) => h("th", { class: "num" }, r)))),
          h("tbody", {}, shown.map((k) => h("tr", {},
            h("td", {}, h("strong", {}, k.keyword), k.intent && h("div", { class: "muted small" }, k.intent)),
            h("td", {}, k.priority ? chip(k.priority, `status ${k.priority === "A" ? "ok" : "neutral"}`) : "—"),
            h("td", { class: "small" }, k.subcategory || "—", !k.mapped && h("div", { class: "muted" }, "sin categoría de producto en TRI")),
            retailers.map((r) => cell(k.cells[r])))))))) : emptyState("Ninguna keyword con estos filtros."),
    ];
  },
};
