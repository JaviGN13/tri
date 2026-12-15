// Scorecard UI: four colour-coded blocks (Presencia, Precio, Reputación, Ficha y conversión) plus the Índice TRI.
// Tables have a grouped header (block → its score and indicators); the summary and the product page use
// one card per block. Values come from data/scoring.js; nothing here computes a score.

import { h } from "./dom.js";
import { num } from "./format.js";
import { chip } from "./ui.js";
import { PILLARS, INDICATORS, indicatorsOf } from "../data/scoring.js";

const dec1 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct0 = new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 0 });
const isVal = (v) => v !== null && v !== undefined && !Number.isNaN(v);

export const OVERALL = { id: "overall", label: "Índice TRI", color: "overall",
  how: "Media ponderada (25 % cada bloque) de los bloques que ya tienen datos. Indica en cuántos se basa." };

export function tone(v) {
  return v >= 70 ? "high" : v >= 40 ? "mid" : "low";
}

/** Five stars filled to `rating` (0-5), as retailer pages show them. */
export function stars(rating) {
  const r = Math.min(5, Math.max(0, rating));
  return h("span", { class: "stars", role: "img", "aria-label": `${dec1.format(r)} de 5 estrellas` },
    h("span", { class: "stars-fill", style: `width:${(r / 5) * 100}%` }));
}

/** A 0-100 score with a small bar; null renders as a dash with the reason on hover. */
export function scoreCell(value, how = "", cls = "") {
  if (!isVal(value)) return h("td", { class: `score pending ${cls}`, title: how || "Sin datos todavía" }, h("span", { class: "score-pending" }, "—"));
  const v = Math.round(value);
  return h("td", { class: `score ${tone(v)} ${cls}`, title: how },
    h("span", { class: "score-num" }, v),
    h("span", { class: "score-bar" }, h("span", { style: `width:${Math.max(2, v)}%` })));
}

/** Tone of an indicator value, so colour means the same everywhere (good / so-so / poor). */
function indicatorTone(id, v) {
  const def = INDICATORS[id];
  if (def.unit === "pct") return tone(v * 100);
  if (def.unit === "index") return v <= 100 ? "high" : v <= 110 ? "mid" : "low";
  if (def.unit === "avg") return v >= 6 ? "high" : v >= 3 ? "mid" : "low";
  if (def.unit === "stars") return v >= 4.3 ? "high" : v >= 3.8 ? "mid" : "low";
  return "plain";
}

/** Text of an indicator value. */
export function indicatorText(id, v) {
  if (!isVal(v)) return INDICATORS[id].pending ? "pendiente" : "—";
  const u = INDICATORS[id].unit;
  if (u === "pct") return pct0.format(v);
  if (u === "index") return String(Math.round(v));
  if (u === "avg" || u === "stars") return dec1.format(v);
  return num(v);
}

/** Indicator value as a coloured inline element (used in cells and block cards). */
export function indicatorValue(id, m) {
  const v = m?.[id];
  if (!isVal(v)) return h("span", { class: `ind-val ${INDICATORS[id].pending ? "pending" : "none"}` }, indicatorText(id, v));
  if (id === "rating") return h("span", { class: `ind-val ${indicatorTone(id, v)}` }, stars(v), " ", dec1.format(v));
  return h("span", { class: `ind-val ${indicatorTone(id, v)}` }, indicatorText(id, v));
}

function indicatorCell(id, m) {
  const def = INDICATORS[id];
  const td = h("td", { class: `ind u-${def.unit}`, title: def.how }, indicatorValue(id, m));
  if (id === "buybox" && m?.buyboxBase) td.append(h("span", { class: "score-basis" }, `${m.buyboxBase} ficha${m.buyboxBase > 1 ? "s" : ""}`));
  return td;
}

/** Sortable header: params.sort = "key" or "-key" (descending). */
export function sortHeader(label, key, params, set, cls = "") {
  const cur = params.sort || "";
  const active = cur === key || cur === `-${key}`;
  const next = cur === `-${key}` ? key : `-${key}`;
  return h("th", { class: `sortable ${cls} ${active ? "sorted" : ""}`, onclick: () => set({ sort: next }), title: "Ordenar" },
    label, active ? (cur.startsWith("-") ? " ↓" : " ↑") : "");
}

export function sortRows(rows, sort, accessors) {
  if (!sort) return rows;
  const desc = sort.startsWith("-");
  const get = accessors[desc ? sort.slice(1) : sort];
  if (!get) return rows;
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b);
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    const c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "es", { numeric: true });
    return desc ? -c : c;
  });
}

/** Sort keys of the scorecard columns, for a row shaped like productScore() (or `pick(row)` returning one). */
export function scoreAccessors(pick = (r) => r) {
  return {
    ...Object.fromEntries(PILLARS.map((p) => [p.id, (r) => pick(r)[p.id]])),
    overall: (r) => pick(r).overall,
    ...Object.fromEntries(Object.keys(INDICATORS).map((k) => [`m_${k}`, (r) => pick(r).m?.[k]])),
  };
}

/** "Detalle" shows every indicator; "Notas" only the block scores. Stored in the URL (?view=notas). */
export const detailed = (params) => params.view !== "notas";

export function viewToggle(params, set) {
  const d = detailed(params);
  return h("div", { class: "segmented", role: "group", "aria-label": "Columnas" },
    h("button", { class: d ? "on" : "", onclick: () => set({ view: "", page: params.page }) }, "Detalle"),
    h("button", { class: d ? "" : "on", onclick: () => set({ view: "notas", page: params.page }) }, "Solo notas"));
}

/**
 * Two-row grouped header. `lead` = header cells before the blocks (they span both rows).
 * Row 1: one coloured cell per block; row 2: the block score ("Nota") and its indicators.
 */
export function scoreHead(lead, params, set) {
  const d = detailed(params);
  lead.forEach((th) => th.setAttribute("rowspan", "2"));
  const top = h("tr", { class: "grp-row" }, lead,
    PILLARS.map((p) => h("th", { class: `grp c-${p.color}`, colspan: d ? 1 + indicatorsOf(p.id).length : 1, title: p.how },
      h("span", { class: "grp-name" }, p.label),
      p.status !== "live" && h("span", { class: "grp-note" }, "datos parciales"))),
    h("th", { class: `grp c-${OVERALL.color}`, rowspan: 2, title: OVERALL.how }, h("span", { class: "grp-name" }, OVERALL.label)));
  const sub = h("tr", { class: "sub-row" },
    PILLARS.map((p) => [
      (() => { const th = sortHeader("Nota", p.id, params, set, `score-h c-${p.color} first`); th.title = p.how; return th; })(),
      d && indicatorsOf(p.id).map((k) => {
        const th = sortHeader(INDICATORS[k].label, `m_${k}`, params, set, `ind-h c-${p.color}`);
        th.title = INDICATORS[k].how;
        return th;
      }),
    ]));
  // The overall header spans two rows; its sort lives on the group cell itself.
  const ov = top.lastElementChild;
  ov.classList.add("sortable");
  ov.addEventListener("click", () => set({ sort: params.sort === "-overall" ? "overall" : "-overall" }));
  if (params.sort === "overall" || params.sort === "-overall") ov.append(params.sort.startsWith("-") ? " ↓" : " ↑");
  return h("thead", {}, top, sub);
}

/** Cells of one scorecard row. hints: optional { blockId: text } shown when that block has no data here. */
export function scoreCells(row, params, hints = {}) {
  const d = detailed(params);
  return [
    PILLARS.map((p) => {
      const v = row[p.id];
      const how = !isVal(v) && hints[p.id] ? hints[p.id] : p.how;
      const cell = scoreCell(v, how, `c-${p.color} first`);
      if (!d && p.id === "trust" && row.reviews?.count > 0 && row.reviews.rating !== null && isVal(v)) {
        cell.append(h("span", { class: "score-stars" }, stars(row.reviews.rating),
          h("span", { class: "stars-text" }, `${dec1.format(row.reviews.rating)} (${num(row.reviews.count)})`)));
      }
      return [cell, d && indicatorsOf(p.id).map((k) => indicatorCell(k, row.m))];
    }),
    overallCell(row),
  ];
}

export function overallCell(row) {
  if (!isVal(row.overall)) return scoreCell(null, "Sin bloques con datos", "c-overall overall");
  const td = scoreCell(row.overall, `Media ponderada de los bloques con datos (${row.basis} de ${PILLARS.length}).`, "c-overall overall");
  if (row.basis < PILLARS.length) td.append(h("span", { class: "score-basis" }, `${row.basis}/${PILLARS.length} bloques`));
  return td;
}

/** Conic ring for the Índice TRI. */
export function ring(value, size = "") {
  const v = isVal(value) ? Math.round(value) : null;
  return h("div", { class: `ring ${size} ${v === null ? "empty" : tone(v)}`, style: `--p:${v ?? 0}`, role: "img",
    "aria-label": v === null ? "Sin datos" : `${v} de 100` },
  h("span", {}, v === null ? "—" : v));
}

/**
 * One card per block. `s` = a score row (pillars, overall, basis, reviews, m). `extra` = small stats shown in the
 * Índice TRI card (e.g. products, retailers).
 */
export function blockCards(s, { scope = "", extra = [], main = true } = {}) {
  return h("section", { class: `blocks ${main ? "" : "no-main"}`, "aria-label": "Bloques del scorecard" },
    main && h("article", { class: "block c-overall main", title: OVERALL.how },
      h("div", { class: "block-head" }, h("span", { class: "block-dot" }), h("span", { class: "block-name" }, OVERALL.label)),
      h("div", { class: "block-main" }, ring(s.overall, "lg"),
        h("div", {}, h("div", { class: "block-scope" }, scope),
          h("div", { class: "muted small" }, `${s.basis ?? 0} de ${PILLARS.length} bloques con datos`))),
      extra.length > 0 && h("div", { class: "block-extra" }, extra.map(([label, value, cls]) =>
        h("div", { class: `stat ${cls || ""}` }, h("span", { class: "stat-v" }, value), h("span", { class: "stat-l" }, label))))),
    PILLARS.map((p) => h("article", { class: `block c-${p.color}`, title: p.how },
      h("div", { class: "block-head" }, h("span", { class: "block-dot" }), h("span", { class: "block-name" }, p.label),
        p.status !== "live" && chip("parcial", "tiny")),
      h("div", { class: "block-score" },
        h("span", { class: `block-num ${isVal(s[p.id]) ? tone(s[p.id]) : "none"}` }, isVal(s[p.id]) ? Math.round(s[p.id]) : "—"),
        isVal(s[p.id]) && h("span", { class: "sum-of" }, "/100")),
      h("div", { class: "block-bar" }, h("span", { style: `width:${isVal(s[p.id]) ? Math.max(2, s[p.id]) : 0}%` })),
      h("dl", { class: "block-inds" }, indicatorsOf(p.id).map((k) => h("div", { title: INDICATORS[k].how },
        h("dt", {}, INDICATORS[k].label), h("dd", {}, indicatorValue(k, s.m))))))));
}

/** Legend explaining each block, its indicators and whether it has data. */
export function scoreLegend() {
  const STATUS = { live: ["Con datos", "status ok"], partial: ["Datos parciales", "status warn"], pending: ["Pendiente", "status neutral"] };
  return h("details", { class: "pillars" },
    h("summary", {}, "Cómo se puntúa cada bloque"),
    h("div", { class: "pillar-grid" },
      PILLARS.map((p) => h("div", { class: `pillar c-${p.color}` },
        h("div", { class: "pillar-head" }, h("strong", {}, p.label), chip(...STATUS[p.status])),
        h("p", { class: "muted small" }, p.how),
        h("ul", { class: "small muted ind-list" }, indicatorsOf(p.id).map((k) =>
          h("li", {}, h("strong", {}, INDICATORS[k].label), ": ", INDICATORS[k].how))))),
      h("div", { class: "pillar c-overall" }, h("div", { class: "pillar-head" }, h("strong", {}, OVERALL.label)),
        h("p", { class: "muted small" }, OVERALL.how),
        h("p", { class: "muted small" }, "Precio, Reputación y Ficha solo tienen datos en las tiendas cuyas fichas se pueden leer. ",
          h("a", { href: "#/coverage" }, "Ver cobertura de datos por tienda"), "."))));
}

const csvNum = (v, d = 0) => (isVal(v) ? Number(v.toFixed(d)) : "sin datos");

/** CSV columns for every block score, indicator and the Índice TRI. `pick(row)` returns the score row. */
export function scoreCsvColumns(pick = (r) => r) {
  return [
    ...PILLARS.flatMap((p) => [
      { label: `${p.label}: nota`, value: (r) => csvNum(pick(r)[p.id]) },
      ...indicatorsOf(p.id).map((k) => {
        const u = INDICATORS[k].unit;
        const label = `${p.label}: ${INDICATORS[k].label}${u === "pct" ? " (%)" : u === "stars" ? " (★ de 5)" : ""}`;
        return { label, value: (r) => { const v = pick(r).m?.[k]; return u === "pct" ? csvNum(isVal(v) ? v * 100 : v) : csvNum(v, u === "count" || u === "index" ? 0 : 1); } };
      }),
    ]),
    { label: "Índice TRI", value: (r) => csvNum(pick(r).overall) },
    { label: "Bloques con datos", value: (r) => pick(r).basis },
  ];
}
