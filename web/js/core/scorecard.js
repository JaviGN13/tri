// Scorecard UI: four blocks (Presencia, Precio, Reputación, Calidad de ficha) plus the Índice TRI.
// Scores are shown in three status colours (good / so-so / poor, J's palette) so a table reads at a glance; tables have a grouped
// header (block → its score and indicators); the scoreboard sums up the current filter. Values come from
// data/scoring.js; nothing here computes a score.

import { h } from "./dom.js";
import { num } from "./format.js";
import { chip } from "./ui.js";
import { icon } from "./icons.js";

/** Small dot in the block colour, by the block name in tables, cards and chart legends. */
const dot = () => h("span", { class: "bdot", "aria-hidden": "true" });

/** Icon of each block, in a round badge tinted with the block colour. */
const BLOCK_ICON = { presence: "links", price: "promos", trust: "star", content: "shelf", overall: "scorecard" };
export const badge = (name, size = 16) => h("span", { class: "badge", "aria-hidden": "true" }, icon(name, size));
import { METHOD_VERSION, MIN_RETAILER_BLOCKS, PILLARS, INDICATORS, indicatorsOf, indicatorApplies } from "../data/scoring.js";

const dec1 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct0 = new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 0 });
const isVal = (v) => v !== null && v !== undefined && !Number.isNaN(v);

export const OVERALL = { id: "overall", label: "Índice TRI", color: "overall",
  how: "Media ponderada (25 % cada bloque) de los bloques que ya tienen datos. Indica en cuántos se basa. " +
    "Una tienda necesita al menos 3 bloques para tener Índice TRI." };

/** Five stars filled to `rating` (0-5), as retailer pages show them. */
export function stars(rating) {
  const r = Math.min(5, Math.max(0, rating));
  return h("span", { class: "stars", role: "img", "aria-label": `${dec1.format(r)} de 5 estrellas` },
    h("span", { class: "stars-fill", style: `width:${(r / 5) * 100}%` }));
}

/** Status band of a 0-100 value: good (70+), mid (40-69), bad (below 40). Same thresholds everywhere. */
export const band = (v) => (v >= 70 ? "good" : v >= 40 ? "mid" : "bad");

/** A 0-100 score as a small pill in its status colour (good / so-so / poor). */
export function scoreCell(value, how = "", cls = "") {
  if (!isVal(value)) return h("td", { class: `score empty ${cls}`, title: how || "Sin datos todavía" }, "—");
  const v = Math.round(value);
  return h("td", { class: `score ${cls}`, title: how }, h("span", { class: `pill b-${band(v)}` }, v));
}

/** How good an indicator value is, 0-100, to colour it on the same red-to-green scale. null = not colourable. */
export function goodness(id, v) {
  if (!isVal(v)) return null;
  const u = INDICATORS[id].unit;
  if (u === "pct") return INDICATORS[id].lowerIsBetter ? 100 - v * 100 : v * 100;
  if (u === "index") return v <= 100 ? 100 : Math.max(0, 100 - (v - 100) * 5);
  if (u === "avg") return Math.min(100, (v / 6) * 100);
  if (u === "stars") return Math.max(0, Math.min(100, ((v - 3) / 2) * 100));
  return null;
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

/** Indicator value as a coloured inline element (used in cells, the scoreboard and the product page). */
export function indicatorValue(id, m) {
  const v = m?.[id];
  if (!isVal(v)) return h("span", { class: `ind-val ${INDICATORS[id].pending ? "pending" : "none"}` }, indicatorText(id, v));
  const g = goodness(id, v);
  const attrs = { class: `ind-val ${g === null ? "plain" : `tint b-${band(g)}`}` };
  if (id === "rating") return h("span", attrs, stars(v), " ", dec1.format(v));
  return h("span", attrs, indicatorText(id, v));
}

function indicatorCell(id, m, retailer = "") {
  const def = INDICATORS[id];
  if (retailer && !indicatorApplies(id, retailer)) return h("td", { class: `ind u-${def.unit}`, title: def.how }, h("span", { class: "ind-val none" }, def.pending ? "sin fuente" : "no aplica"));
  const td = h("td", { class: `ind u-${def.unit}`, title: def.how }, indicatorValue(id, m));
  if (id === "buybox" && m?.buyboxBase) td.append(h("span", { class: "score-basis" }, `${m.buyboxBase} ficha${m.buyboxBase > 1 ? "s" : ""}`));
  if (id === "erosion" && m?.erosionBase) td.append(h("span", { class: "score-basis" }, `${m.erosionBase} ficha${m.erosionBase > 1 ? "s" : ""}`));
  if (id === "keywords" && m?.keywordsBase) td.append(h("span", { class: "score-basis" }, `${m.keywordsBase} keyword${m.keywordsBase > 1 ? "s" : ""}`));
  if (id === "priceIndex" && m?.priceIndexBase) {
    td.append(h("span", { class: "score-basis" }, `${m.priceIndexBase} ficha${m.priceIndexBase > 1 ? "s" : ""}` +
      (m.priceOutliers ? ` · ${m.priceOutliers} fuera de rango` : "")));
  }
  return td;
}

const ariaSort = (key, cur = "") => (cur === key ? "ascending" : cur === `-${key}` ? "descending" : null);

/** Sortable header, a button so it also works with the keyboard: params.sort = "key" or "-key" (descending). */
export function sortHeader(label, key, params, set, cls = "") {
  const cur = params.sort || "";
  const active = cur === key || cur === `-${key}`;
  const next = cur === `-${key}` ? key : `-${key}`;
  return h("th", { class: `sortable ${cls} ${active ? "sorted" : ""}`, onclick: () => set({ sort: next }), title: "Ordenar", "aria-sort": ariaSort(key, cur) },
    h("button", { type: "button", class: "th-sort", dataset: { focusKey: `sort-${key}` } }, label, active ? (cur.startsWith("-") ? " ↓" : " ↑") : ""));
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
    PILLARS.map((p) => h("th", { class: `grp c-${p.color}`, colspan: d ? 1 + indicatorsOf(p.id, params.retailer).length : 1, title: p.how },
      dot(), h("span", { class: "grp-name" }, p.label),
      p.status !== "live" && h("span", { class: "grp-note" }, "datos parciales"))),
    h("th", { class: `grp c-${OVERALL.color}`, rowspan: 2, title: OVERALL.how, "aria-sort": ariaSort("overall", params.sort) }, dot(),
      h("button", { type: "button", class: "th-sort grp-name", dataset: { focusKey: "sort-overall" } }, OVERALL.label)));
  const sub = h("tr", { class: "sub-row" },
    PILLARS.map((p) => [
      (() => { const th = sortHeader("Nota", p.id, params, set, `score-h c-${p.color} first`); th.title = p.how; return th; })(),
      d && indicatorsOf(p.id, params.retailer).map((k) => {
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
      const few = fewPages(row, p.id);
      const how = few ? FEW_PAGES : !isVal(v) && hints[p.id] ? hints[p.id] : p.how;
      const cell = scoreCell(v, how, `c-${p.color} first`);
      if (few) cell.append(h("span", { class: "score-basis" }, few));
      if (!d && p.id === "trust" && row.reviews?.count > 0 && row.reviews.rating !== null && isVal(v)) {
        cell.append(h("span", { class: "score-stars" }, stars(row.reviews.rating),
          h("span", { class: "stars-text" }, `${dec1.format(row.reviews.rating)} (${num(row.reviews.count)})`)));
      }
      return [cell, d && indicatorsOf(p.id, params.retailer).map((k) => indicatorCell(k, row.m, row.retailer))];
    }),
    overallCell(row),
  ];
}

const FEW_PAGES = "Muestra insuficiente: hacen falta 10 fichas con nota y el 30 % de las fichas de la tienda leídas.";
const FEW_BLOCKS = `El Índice TRI de una tienda necesita al menos ${MIN_RETAILER_BLOCKS} bloques con datos.`;

/** "4 de 9 fichas" when a block has some pages scored at a retailer but too few to score the retailer; else "". */
function fewPages(row, block) {
  const s = row.sample?.[block];
  return s && !s.enough && s.scored > 0 ? `${s.scored} de ${s.linked} fichas` : "";
}

export function overallCell(row) {
  if (!isVal(row.overall)) {
    const none = scoreCell(null, row.basis ? FEW_BLOCKS : "Sin bloques con datos", "c-overall overall");
    if (row.basis) none.append(h("span", { class: "score-basis" }, `${row.basis}/${PILLARS.length} bloques`));
    return none;
  }
  const td = scoreCell(row.overall, `Media ponderada de los bloques con datos (${row.basis} de ${PILLARS.length}).`, "c-overall overall");
  if (row.basis < PILLARS.length) td.append(h("span", { class: "score-basis" }, `${row.basis}/${PILLARS.length} bloques`));
  return td;
}

/** A 0-100 value as a thin bar in its status colour. */
export function gauge(value) {
  const v = isVal(value) ? Math.round(value) : null;
  return h("div", { class: `meter ${v === null ? "" : `b-${band(v)}`}`, role: "img", "aria-label": v === null ? "Sin datos" : `${v} de 100` },
    h("span", { style: `width:${v ?? 0}%` }));
}

const STATUS_TEXT = { good: "Bien", mid: "Mejorable", bad: "Crítico" };
export const status = (v) => isVal(v) && h("span", { class: `status b-${band(v)}` }, STATUS_TEXT[band(v)]);

const contributions = (row) => {
  if (!isVal(row.overall)) return [];
  const live = PILLARS.filter((p) => isVal(row[p.id]));
  return live.map((p) => ({ p, pts: row[p.id] / live.length }));   // equal weights: the points add up to the index
};

/**
 * Donut of the Índice TRI: one arc per block, as long as the points it adds (equal weights over the blocks with
 * data), so the coloured part ends where the index does. The number sits in the middle.
 */
export function donut(row, size = 168) {
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
  const r = 42, c = 2 * Math.PI * r, gap = 1.2;
  const svg = el("svg", { viewBox: "0 0 100 100", width: size, height: size, class: "donut-svg", "aria-hidden": "true" });
  svg.append(el("circle", { cx: 50, cy: 50, r, class: "donut-track" }));
  let at = 0;
  for (const { p, pts } of contributions(row)) {
    const len = (pts / 100) * c;
    const arc = el("circle", { cx: 50, cy: 50, r, class: `donut-arc c-${p.color}`,
      "stroke-dasharray": `${Math.max(0, len - gap)} ${c}`, "stroke-dashoffset": String(-at), transform: "rotate(-90 50 50)" });
    const t = document.createElementNS(NS, "title"); t.textContent = `${p.label}: ${Math.round(pts)} puntos`; arc.append(t);
    svg.append(arc);
    at += len;
  }
  return h("div", { class: "donut", role: "img", "aria-label": isVal(row.overall) ? `Índice TRI ${Math.round(row.overall)} de 100` : "Sin datos" },
    svg, h("div", { class: "donut-center" },
      h("span", { class: "donut-num" }, isVal(row.overall) ? Math.round(row.overall) : "—"), h("span", { class: "donut-of" }, "de 100")));
}

/** Legend of the donut: each block with the points it adds. */
function donutKey(row) {
  const pts = Object.fromEntries(contributions(row).map(({ p, pts: v }) => [p.id, v]));
  return h("ul", { class: "donut-key" }, PILLARS.map((p) => h("li", { class: `c-${p.color} ${p.id in pts ? "" : "off"}` },
    dot(), h("span", {}, p.label), h("strong", {}, p.id in pts ? `+${Math.round(pts[p.id])}` : "—"))));
}

/**
 * Stacked bars, one per retailer: each segment is what a block adds to that retailer's Índice TRI, in the block
 * colours, so the bar ends at the retailer's index. `current` highlights the filtered retailer.
 */
export function retailerBars(rows, current = "") {
  const sorted = [...rows].filter((r) => isVal(r.overall)).sort((a, b) => b.overall - a.overall);
  if (!sorted.length) return null;
  const without = rows.filter((r) => !isVal(r.overall)).map((r) => r.retailer);
  return h("div", { class: "bars" },
    sorted.map((r) => h("div", { class: `bar-row ${current && r.retailer === current ? "on" : ""} ${current && r.retailer !== current ? "dim" : ""}` },
      h("a", { class: "bar-label", title: r.retailer, href: `#/retailer?name=${encodeURIComponent(r.retailer)}` }, r.retailer),
      h("div", { class: "bar-track" }, contributions(r).map(({ p, pts }) =>
        h("span", { class: `c-${p.color}`, style: `width:${pts}%`, title: `${p.label}: ${Math.round(pts)} puntos` }))),
      h("span", { class: "bar-val" }, Math.round(r.overall)))),
    h("div", { class: "bar-axis", "aria-hidden": "true" }, h("span"), h("div", {}, [0, 25, 50, 75, 100].map((t) => h("span", {}, t))), h("span")),
    without.length > 0 && h("p", { class: "muted small", title: FEW_BLOCKS }, "Sin Índice TRI por falta de datos:", ` ${without.join(", ")}`));
}

/** Distance to 70 (where «Bien» starts): ▲ in green above it, ▼ in the status colour below it. */
function target(v) {
  if (!isVal(v)) return null;
  const d = Math.round(v) - 70;
  return h("span", { class: `delta b-${band(v)}`, title: "Diferencia con 70, donde empieza «Bien»" },
    d >= 0 ? `▲ ${d} sobre 70` : `▼ ${-d} bajo 70`);
}

/**
 * "Ver detalle →" in the corner of a clickable block. It is the block's real button (keyboard focus, screen readers);
 * the rest of the card answers to the mouse. It slides in on hover and on keyboard focus.
 */
const goCue = (pick, key, label) => h("button", { class: "go-cue", type: "button", title: `Ver detalle: ${label}`,
  onclick: (e) => { e.stopPropagation(); pick(key); } }, "Ver detalle", h("span", { class: "go-arrow", "aria-hidden": "true" }, "→"));

/**
 * Props that make a scoreboard element open its detail: `pick(key)` with key = block id, "overall" or "m_<indicator>".
 * `button` = the element itself is the button (indicator rows: their text, label and value, is the accessible name);
 * otherwise only the mouse uses it and goCue() is the button, so no button ever sits inside another.
 */
function clickable(pick, key, { button = false } = {}) {
  if (!pick) return {};
  const go = (e) => { e.stopPropagation(); pick(key); };
  const props = { "data-pick": key, onclick: (e) => { if (!e.target.closest("a, button")) go(e); } };
  if (!button) return props;
  return { ...props, role: "button", tabindex: 0,
    onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } } };
}

/**
 * First sort when a block or indicator is picked: worst first. Scores and most indicators are worse when lower;
 * the Índice precio is worse when higher (100 = at the reference price, above = more expensive).
 * A second pick of the same thing reverses it.
 */
export function pickSort(key, current = "") {
  const first = key.startsWith("m_") && INDICATORS[key.slice(2)]?.unit === "index" ? `-${key}` : key;
  return current === first ? (first.startsWith("-") ? first.slice(1) : `-${first}`) : first;
}

/** Block (colour) of a scoreboard key: "presence", "overall" or "m_<indicator>". */
const colorOf = (key) => key === "overall" ? OVERALL.color
  : (PILLARS.find((p) => p.id === (key.startsWith("m_") ? INDICATORS[key.slice(2)]?.block : key)) || OVERALL).color;

/**
 * Scrolls to the table behind a block and makes that block's column flash, so the click visibly lands somewhere.
 * `where` = the element holding the table (or a CSS selector inside `root`). `jump: false` = leave page and focus where they are.
 */
export function revealDetail(where, key, root = document, { jump = true } = {}) {
  const box = typeof where === "string" ? root.querySelector(where) : where;
  if (!box) return;
  const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (jump) box.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });   // .table-wrap has scroll-margin-top
  const cells = [...box.querySelectorAll(`.c-${colorOf(key)}:is(th, td)`)];
  cells.forEach((c) => { c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash"); });
  setTimeout(() => cells.forEach((c) => c.classList.remove("flash")), 2000);
  // On narrow screens the column can sit off to the right: scroll the table sideways to it.
  const sorted = box.querySelector("th.sorted") || cells.find((c) => c.tagName === "TH");
  const scroller = sorted?.closest(".table-wrap, .table-scroll");
  if (sorted && scroller && scroller.scrollWidth > scroller.clientWidth) {
    const lead = box.querySelector("th.lead")?.offsetWidth || 0;
    scroller.scrollTo({ left: Math.max(0, sorted.offsetLeft - lead - 16), behavior: smooth ? "smooth" : "auto" });
  }
  // Keyboard users land on the column they asked for (its header), not on the top of the page.
  if (sorted && jump) { sorted.tabIndex = -1; sorted.focus({ preventScroll: true }); }
}

/** Row of figure cards, each in the next palette colour: [{ label, value, hint, icon, href, alert }]. */
export const kpiCards = (kpis) => h("div", { class: "sb-kpis" }, kpis.map((k, i) =>
  h(k.href ? "a" : "div", { class: `kpi-card t-${(i % 5) + 1} ${k.alert ? "alert" : ""}`, href: k.href || undefined },
    badge(k.icon, 18),
    h("div", { class: "kpi-card-body" }, h("span", { class: "kpi-card-label" }, k.label),
      h("strong", { class: "kpi-card-value" }, k.value), k.hint && h("span", { class: "kpi-card-hint" }, k.hint)))));

/**
 * Scoreboard. With `main` (the scorecard views): a top row with the Índice TRI donut and small stats, and a chart
 * of the Índice TRI by retailer (`bars` = retailerScores rows), then one card per block with its score, the distance
 * to 70, a bar in the block colour and its indicators. Without `main`: only the block cards.
 */
export function scoreboard(s, { scope = "", extra = [], kpis = [], main = true, bars = null, current = "", retailer = current, pick = null } = {}) {
  const big = (v) => isVal(v) ? h("span", { class: "sb-num" }, Math.round(v)) : h("span", { class: "sb-num none" }, "—");
  const blocks = h("div", { class: "sb-blocks" }, PILLARS.map((p) => h("div", { class: `sb-col c-${p.color}`, title: p.how, ...clickable(pick, p.id) },
    h("div", { class: "sb-head" }, badge(BLOCK_ICON[p.id]), p.label,
      p.status !== "live" && h("span", { class: "sb-partial", title: "Solo hay datos en algunas tiendas" }, "parcial"),
      pick && goCue(pick, p.id, p.label)),
    h("div", { class: "sb-figure" }, big(s[p.id]), isVal(s[p.id]) && h("span", { class: "sb-of" }, "/100")),
    target(s[p.id]),
    fewPages(s, p.id) && h("span", { class: "muted small", title: FEW_PAGES }, h("span", {}, "Muestra insuficiente"), " · ", h("span", {}, fewPages(s, p.id))),
    h("div", { class: "meter block" }, h("span", { style: `width:${isVal(s[p.id]) ? Math.round(s[p.id]) : 0}%` })),
    h("dl", { class: "sb-inds" }, indicatorsOf(p.id, retailer).map((k) => h("div", { title: INDICATORS[k].how,
      ...clickable(INDICATORS[k].pending ? null : pick, `m_${k}`, { button: true }) },
      h("dt", {}, INDICATORS[k].label), h("dd", {}, indicatorValue(k, s.m))))))));
  if (!main) return h("section", { class: "scoreboard no-main", "aria-label": "Resumen del scorecard" }, blocks);
  const chart = bars && retailerBars(bars, current);
  return h("section", { class: "scoreboard", "aria-label": "Resumen del scorecard" },
    kpis.length > 0 && kpiCards(kpis),
    h("div", { class: "sb-top" },
      h("div", { class: "sb-card sb-index c-overall", title: OVERALL.how, ...clickable(pick, "overall") },
        h("div", { class: "card-head" }, h("h2", {}, badge("scorecard"), OVERALL.label), h("span", { class: "card-sub" }, scope, pick && goCue(pick, "overall", OVERALL.label))),
        h("div", { class: "sb-index-body" }, donut(s), h("div", { class: "sb-index-side" },
          h("div", { class: "sb-index-status" }, status(s.overall), target(s.overall)),
          donutKey(s),
          h("p", { class: "sb-basis" }, `${s.basis ?? 0} de ${PILLARS.length} bloques con datos`),
          !isVal(s.overall) && s.basis > 0 && h("p", { class: "sb-basis" }, FEW_BLOCKS),
          h("p", { class: "sb-basis", title: METHOD_VERSION.notes }, `Metodología v${METHOD_VERSION.id} (${METHOD_VERSION.date})`))),
        extra.length > 0 && h("dl", { class: "sb-stats" }, extra.map(([label, value, cls]) =>
          h("div", { class: cls || "" }, h("dt", {}, label), h("dd", {}, value))))),
      chart && h("div", { class: "sb-card sb-chart" },
        h("div", { class: "card-head" }, h("h2", {}, badge("store"), "Índice TRI por tienda"),
          h("span", { class: "card-sub" }, "Cada color es lo que aporta un bloque")),
        chart)),
    blocks);
}

/**
 * One-line summary for the views whose table comes first: the Índice TRI and each block as a small button that sorts
 * the table by it (worst first; again, best first). `alert` = optional { text, href } at the end of the line.
 */
export function scoreStrip(s, { sort = "", pick, alert = null }) {
  const item = (p) => {
    const v = s[p.id], on = sort === p.id || sort === `-${p.id}`;
    return h("button", { type: "button", class: `strip-item c-${p.color} ${on ? "on" : ""}`, title: p.how, "aria-pressed": String(on),
      dataset: { focusKey: `strip-${p.id}` }, onclick: () => pick(p.id) },
      badge(BLOCK_ICON[p.id], 14),
      h("span", { class: "strip-label" }, p.label),
      h("strong", {}, isVal(v) ? Math.round(v) : "—"),
      h("span", { class: `strip-bar ${isVal(v) ? `b-${band(v)}` : ""}`, "aria-hidden": "true" }, h("span", { style: `width:${isVal(v) ? Math.round(v) : 0}%` })),
      on && h("span", { class: "strip-order" }, sort.startsWith("-") ? "mejores primero" : "peores primero"));
  };
  return h("section", { class: "strip", "aria-label": "Resumen del scorecard" },
    h("div", { class: "strip-items" }, [OVERALL, ...PILLARS].map(item)),
    h("p", { class: "strip-note" }, h("span", {}, "Pulsa un bloque para ordenar la tabla por su nota."),
      alert && h("a", { href: alert.href }, alert.text)));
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
export function scoreCsvColumns(pick = (r) => r, retailer = "") {
  return [
    ...PILLARS.flatMap((p) => [
      { label: `${p.label}: nota`, value: (r) => csvNum(pick(r)[p.id]) },
      ...indicatorsOf(p.id, retailer).map((k) => {
        const u = INDICATORS[k].unit;
        const label = `${p.label}: ${INDICATORS[k].label}${u === "pct" ? " (%)" : u === "stars" ? " (★ de 5)" : ""}`;
        return { label, value: (r) => { const v = pick(r).m?.[k]; return u === "pct" ? csvNum(isVal(v) ? v * 100 : v) : csvNum(v, u === "count" || u === "index" ? 0 : 1); } };
      }),
    ]),
    { label: "Índice TRI", value: (r) => csvNum(pick(r).overall) },
    { label: "Bloques con datos", value: (r) => pick(r).basis },
  ];
}
