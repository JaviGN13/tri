// Salud de keywords: which keywords of the keyword repository appear in the titles of our product pages at each
// retailer (data/keywords.js). Data: table `keywords` in Supabase (import with `python -m tri.cli import-keywords`).

import { h, select } from "../core/dom.js";
import { num, pct, fold } from "../core/format.js";
import { downloadCsv } from "../core/csv.js";
import { pageHeader, emptyState, chip, kpi, searchBox } from "../core/ui.js";
import { RETAILER_ORDER } from "../data/model.js";
import { keywordHealth, healthSummary } from "../data/keywords.js";
import { visibility } from "../data/searchTerms.js";

const MAX_ROWS = 300;
const FILTERS = ["q", "priority", "subcat", "intent", "retailer", "status", "kind"];

function cell(c) {
  if (!c) return h("td", { class: "num muted" }, "—");
  return h("td", { class: `num cov ${tone(c.hits / c.pages)}`, title: `${c.hits} de ${c.pages} títulos` },
    h("strong", {}, pct(c.hits / c.pages)), h("div", { class: "muted small" }, `${num(c.hits)} / ${num(c.pages)}`));
}
const tone = (v) => (v === 0 ? "low" : v >= 0.5 ? "high" : "mid");
const covCell = (v) => h("td", { class: v == null ? "num muted" : `num cov ${tone(v)}` }, v == null ? "—" : h("strong", {}, pct(v)));

/** Amazon search card: is one of our products among the 3 most clicked of each search? Only drawn when there is data. */
function searchCard(rows, terms) {
  const found = rows.filter((k) => terms.has(k.keyword)).map((k) => ({ ...k, t: terms.get(k.keyword) })).sort((a, b) => a.t.rank - b.t.rank);
  if (!found.length) return null;
  const generic = visibility(rows.filter((k) => !k.brand), terms), brand = visibility(rows.filter((k) => k.brand), terms);
  const week = [found[0].t.from, found[0].t.to].map((d) => new Date(`${d}T12:00:00`).toLocaleDateString("es-ES")).join(" - ");
  const share = (v) => (v.value == null ? "—" : `${pct(v.value)} (${num(v.present)} / ${num(v.found)})`);
  return h("section", { class: "card" },
    h("h2", {}, "Buscador de Amazon"),
    h("p", { class: "muted small" }, "En qué búsquedas uno de nuestros productos está entre los 3 con más clics. Cuentan más las más buscadas; las keywords que Amazon no incluye en su informe no cuentan."),
    h("p", { class: "small" }, h("span", {}, "Genéricas"), ": ", h("strong", {}, share(generic)), " · ", h("span", {}, "De marca"), ": ", h("strong", {}, share(brand)),
      " · ", h("span", {}, "Semana"), ` ${week}`),
    h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
      h("thead", {}, h("tr", {}, h("th", {}, "Keyword"), h("th", { class: "num" }, "Puesto por búsquedas"), h("th", {}, "Nuestro mejor producto"), h("th", { class: "num" }, "Cuota de clics"), h("th", {}, "Más clics"))),
      h("tbody", {}, found.slice(0, MAX_ROWS).map((k) => h("tr", {},
        h("td", {}, h("strong", {}, k.keyword)), h("td", { class: "num" }, num(k.t.rank)),
        h("td", { class: "small" }, k.t.best ? [chip(`${k.t.best.position ?? "—"}.º`, "status ok"), " ", h("span", { "data-no-i18n": "" }, k.t.best.name || k.t.best.asin)] : chip("Fuera del top 3", "status bad")),
        h("td", { class: "num" }, k.t.best?.clicks == null ? "—" : pct(k.t.best.clicks)),
        h("td", { class: "small", "data-no-i18n": "" }, k.t.top[0]?.name || k.t.top[0]?.asin || "—")))))));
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
      "Para cada keyword del repositorio: qué porcentaje de los títulos de nuestras fichas la lleva, por tienda, dentro de las " +
      "categorías de producto que le corresponden. La cobertura da más peso a las más buscadas y separa las de marca. " +
      "No hace falta llegar al 100 %: sirve para comparar tiendas y ver qué títulos cambiar. Solo se revisan títulos leídos (fichas de tienda, Amazon.es y " +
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
      (!params.kind || (params.kind === "brand") === k.brand) &&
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
      { label: "Intención", key: "intent" }, { label: "Tipo", key: "type" }, { label: "Score demanda", key: "score" }, { label: "De marca", value: (k) => (k.brand ? "sí" : "no") },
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
        select("Tipo", [["generic", "Genéricas"], ["brand", "De marca"]], params.kind, (v) => set({ kind: v })),
        select("Tienda", RETAILER_ORDER.filter((r) => cat.retailers.includes(r)), params.retailer, (v) => set({ retailer: v })),
        select("Estado", [["missing", "En ningún título"], ["present", "En algún título"], ["unchecked", "Sin títulos que revisar"]],
          params.status, (v) => set({ status: v })),
        FILTERS.some((k) => params[k]) && h("button", { class: "btn link", onclick: () => set(Object.fromEntries(FILTERS.map((k) => [k, ""]))) }, "Quitar filtros"),
        h("button", { class: "btn", onclick: () => downloadCsv("TRI_salud_keywords.csv", csv, rows) }, "Exportar CSV")),
      h("div", { class: "kpis" },
        kpi("Keywords", sum.keywords, `${num(sum.checked)} con títulos que revisar`),
        kpi("Cobertura genéricas", sum.generic == null ? "—" : pct(sum.generic), "títulos que las llevan, según demanda", sum.generic != null && sum.generic < 0.5 ? "warn" : ""),
        kpi("Cobertura de marca", sum.brand == null ? "—" : pct(sum.brand), "aparte, porque casi siempre están"),
        kpi("En ningún título", sum.missing, "oportunidad de contenido", sum.missing ? "bad" : ""),
        kpi("Importadas", all.length, all[0]?.importedAt ? `el ${new Date(all[0].importedAt).toLocaleDateString("es-ES")}` : "")),
      (!params.retailer || params.retailer === "Amazon") && searchCard(rows, cat.searchTerms || new Map()),
      rows.length ? h("section", { class: "card" },
        rows.length > shown.length && h("p", { class: "muted small" }, `Se muestran ${shown.length} de ${num(rows.length)}. El CSV incluye todas.`),
        h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
          h("thead", {}, h("tr", {}, h("th", {}, "Keyword"), h("th", {}, "Prior."), h("th", {}, "Subcategoría"),
            retailers.map((r) => h("th", { class: "num" }, r)))),
          h("tbody", {},
            [["generic", "Cobertura genéricas"], ["brand", "Cobertura de marca"]].filter(([k]) => sum[k] != null).map(([k, label]) =>
              h("tr", { class: "total" }, h("td", { colspan: 3 }, h("strong", {}, label)), retailers.map((r) => covCell(sum.per[r][k])))),
            shown.map((k) => h("tr", {},
            h("td", {}, h("strong", {}, k.keyword), k.intent && h("div", { class: "muted small" }, k.intent), k.brand && h("div", { class: "muted small" }, "de marca")),
            h("td", {}, k.priority ? chip(k.priority, `status ${k.priority === "A" ? "ok" : "neutral"}`) : "—"),
            h("td", { class: "small" }, k.subcategory || "—", !k.mapped && h("div", { class: "muted" }, "sin categoría de producto en TRI")),
            retailers.map((r) => cell(k.cells[r])))))))) : emptyState("Ninguna keyword con estos filtros."),
    ];
  },
};
