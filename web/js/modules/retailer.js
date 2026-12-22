// Ficha de tienda: one retailer's own page (#/retailer?name=…), built like the product page: a fact sheet on the
// left and blocks on the right (scorecard at this retailer, categories, products, Radar signals, data coverage).
// Everything comes from the same scoring and coverage functions as the lists, so numbers match the Tiendas table.

import { h, extLink, rowAction } from "../core/dom.js";
import { num, pct, dateTime, fold } from "../core/format.js";
import { buildHash } from "../core/router.js";
import { downloadCsv } from "../core/csv.js";
import { filterProducts } from "../data/model.js";
import { retailerScores, categoryScores, productScore, retailerApplies, INDICATORS } from "../data/scoring.js";
import { coverageByRetailer, OBS_STATUS } from "../data/coverage.js";
import { radarFindings, sortFindings, mergeConfig, defaultConfig, TYPES } from "../data/radar.js";
import { monitorState, MONITOR } from "../data/sourceHealth.js";
import { stoppedNotice, chip, emptyState, productTitle, thumb, productHref, productFilters, backLink, pageOf } from "../core/ui.js";
import { scoreboard, scoreCell, overallCell, donut, status, badge, sortHeader, sortRows, scoreAccessors, revealDetail, pickSort } from "../core/scorecard.js";

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const PAGE_SIZE = 25;
const RADAR_ROWS = 8;
const AVAIL = { in_stock: ["En stock", "ok"], limited: ["Stock limitado", "ok"], in_store_only: ["Solo en tienda física", "warn"],
  out_of_stock: ["Agotado", "bad"], not_listed: ["Ya no está en la tienda", "bad"], preorder: ["Reserva", "warn"], unknown: ["Desconocido", "neutral"] };
const LINK = { product: ["Ficha", "retailer"], generic: ["Genérico", "warn"], none: ["Sin enlace", "status bad"] };

const SECTION_LOOK = { resumen: ["scorecard", 1], categorias: ["grid", 2], productos: ["box", 3], radar: ["radar", 4], datos: ["coverage", 5] };
const SECTIONS = [["resumen", "Resumen"], ["categorias", "Categorías"], ["productos", "Productos"], ["radar", "Radar"], ["datos", "Datos"]];

function section(id, title, subtitle, ...body) {
  const [ico, tone] = SECTION_LOOK[id];
  return h("section", { class: `panel t-${tone}`, id: `sec-${id}` },
    h("header", { class: "panel-head" }, h("h2", {}, badge(ico), title), subtitle && h("p", { class: "muted small" }, subtitle)),
    ...body);
}

function jumpNav() {
  return h("nav", { class: "jump", "aria-label": "Secciones de la ficha" }, SECTIONS.map(([id, label]) =>
    h("button", { type: "button", onclick: () => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }) }, label)));
}

/** The product at this retailer: its best link (product page first), what that page showed, and its scores. */
function productRow(p, retailer, retailers) {
  const ls = p.variants.flatMap((v) => v.listings).filter((l) => l.retailer === retailer);
  const best = ls.find((l) => l.link_type === "product") || ls[0] || null;
  const link = !best ? "none" : best.link_type === "product" ? "product" : "generic";
  const read = ls.find((l) => l.obs && l.obs.price != null) || ls.find((l) => l.obs?.availability) || null;
  return { p, ls, best, link, obs: read?.obs || null, s: productScore(p, retailers, retailer) };
}

function readConfig() {
  try { return mergeConfig(JSON.parse(localStorage.getItem("tri.radar.rules") || "null")); } catch { return defaultConfig(); }
}

/** Left column: name, Índice TRI and the facts of the retailer at a glance. */
function factSheet(name, r, rows, cov, cat) {
  const mon = monitorState(cat.listings, name);
  const generic = rows.filter((x) => x.link === "generic").length;
  const none = rows.filter((x) => x.link === "none").length;
  const official = rows.flatMap((x) => x.ls).filter((l) => l.origin === "official").length;
  const all = rows.reduce((n, x) => n + x.ls.length, 0);
  const fact = (label, value, cls = "") => value != null && value !== "" && h("div", { class: cls }, h("dt", {}, label), h("dd", {}, value));
  const site = rows.flatMap((x) => x.ls).map((l) => l.clean_url || l.original_url).find(Boolean);
  let home = null;
  try { home = site ? new URL(site).origin : null; } catch { home = null; }
  return h("aside", { class: "facts" },
    h("div", { class: "facts-card" },
      h("h1", { class: "facts-title" }, name),
      h("p", { class: "facts-name" }, `${num(r.products)} productos del catálogo aplican a esta tienda`),
      home && extLink(home, `Abrir ${new URL(home).hostname} ↗`, "btn block")),
    h("div", { class: "facts-card facts-score c-overall", title: "Índice TRI: media de los bloques con datos" },
      donut(r, 132),
      h("div", { class: "facts-score-side" },
        h("span", { class: "muted small" }, "Índice TRI"), status(r.overall),
        h("span", { class: "muted small" }, `${r.basis ?? 0} de 4 bloques con datos`),
        r.overall == null && r.basis > 0 && h("span", { class: "muted small" }, "El Índice TRI de una tienda necesita al menos 3 bloques con datos."))),
    h("div", { class: "facts-card" }, h("h2", {}, badge("store"), "Datos de la tienda"), h("dl", { class: "facts-list" },
      mon && fact("Seguimiento de fichas", chip(MONITOR[mon.state].label, `status ${MONITOR[mon.state].tone}`, { title: mon.reason })),
      fact("Con ficha de producto", `${num(r.direct)} (${r.products ? pct(r.direct / r.products) : "—"})`),
      fact("Solo enlace genérico", num(generic), generic ? "alert" : ""),
      fact("Sin enlace", num(none), none ? "alert" : ""),
      fact("Enlaces de compra", num(all)),
      fact("De la web oficial", num(official)),
      fact("Con precio o stock leído", num(rows.filter((x) => x.obs).length)),
      fact("Última lectura", cov.lastAttempt ? dateTime(cov.lastAttempt) : "—"))));
}

function categoriesTable(products, cat, name, params) {
  const rows = categoryScores(products, cat.retailers, name).sort((a, b) => (a.overall ?? -1) - (b.overall ?? -1));
  if (!rows.length) return emptyState("Ninguna categoría coincide con los filtros.");
  const link = (r) => buildHash("products", { retailer: name, category: r.category, section: r.section, brand: params.brand, view: params.view });
  const blockCells = (r) => [scoreCell(r.presence, "", "c-presence"), scoreCell(r.price, "", "c-price"),
    scoreCell(r.trust, "", "c-trust"), scoreCell(r.content, "", "c-content"), overallCell(r)];
  return h("div", { class: "table-wrap" }, h("table", { class: "table hover compact" },
    h("thead", {}, h("tr", {}, h("th", { class: "lead" }, "Categoría"), h("th", { class: "num" }, "Productos"),
      ["Presencia", "Precio", "Reputación", "Calidad de ficha", "Índice TRI"].map((t) => h("th", { class: "num" }, t)))),
    h("tbody", {}, rows.map((r) => h("tr", rowAction(() => { location.hash = link(r); }),
      h("td", { class: "lead" }, h("a", { href: link(r), class: "strong-link" }, r.category), h("div", { class: "muted small" }, r.section)),
      h("td", { class: "num" }, num(r.count)),
      blockCells(r))))));
}

function productsTable(rows, name, params, set) {
  const want = params.link || "";
  let list = want ? rows.filter((x) => x.link === want) : rows;
  list = sortRows(list, params.sort || (rows.some((x) => x.s.overall != null) ? "overall" : "presence"), {
    model: (x) => x.p.model, eur: (x) => x.obs?.price ?? null, ...scoreAccessors((x) => x.s) });
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const page = pageOf(params, pages);
  const shown = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const count = (k) => rows.filter((x) => x.link === k).length;
  const tabs = h("div", { class: "segmented", role: "group", "aria-label": "Enlace" },
    [["", "Todos", rows.length], ["product", "Con ficha", count("product")], ["generic", "Genérico", count("generic")], ["none", "Sin enlace", count("none")]]
      .map(([k, label, n]) => h("button", { class: want === k ? "on" : "", onclick: () => set({ link: k }) }, `${label} (${num(n)})`)));
  const go = (p) => { location.hash = productHref(p); };
  const table = list.length ? h("div", { class: "table-wrap" }, h("table", { class: "table hover compact" },
    h("thead", {}, h("tr", {},
      sortHeader("Producto", "model", params, set, "lead"), h("th", {}, "Enlace"),
      sortHeader("Precio", "eur", params, set, "num"), h("th", {}, "Stock"),
      sortHeader("Presencia", "presence", params, set, "num"), sortHeader("Nota precio", "price", params, set, "num"),
      sortHeader("Reputación", "trust", params, set, "num"), sortHeader("Calidad de ficha", "content", params, set, "num"),
      sortHeader("Índice TRI", "overall", params, set, "num"))),
    h("tbody", {}, shown.map((x) => {
      const av = AVAIL[x.obs?.availability];
      const [label, cls] = LINK[x.link];
      return h("tr", rowAction(() => go(x.p)),
        h("td", { class: "lead name" }, h("div", { class: "prod-cell" }, thumb(x.p.imageUrl, x.p.model),
          h("div", {}, h("a", { href: productHref(x.p), class: "strong-link" }, productTitle(x.p)),
            h("div", { class: "muted small" }, [x.p.category, x.p.subcategory].filter(Boolean).join(" · "))))),
        h("td", {}, x.best ? extLink(x.best.clean_url || x.best.original_url, `${label} ↗`, `chip ${cls}`) : chip(label, cls)),
        h("td", { class: "num nowrap" }, x.obs?.price != null ? h("strong", {}, eur.format(x.obs.price)) : h("span", { class: "muted" }, "—")),
        h("td", {}, av ? chip(av[0], `status ${av[1]}`) : h("span", { class: "muted" }, "—")),
        scoreCell(x.s.presence, "", "c-presence"), scoreCell(x.s.price, "", "c-price"),
        scoreCell(x.s.trust, "", "c-trust"), scoreCell(x.s.content, "", "c-content"), overallCell(x.s));
    })))) : emptyState("Ningún producto con este tipo de enlace.");
  return [h("div", { class: "panel-tools" }, tabs,
      h("button", { class: "btn small", onclick: () => downloadCsv(`TRI_${fold(name).replace(/\W+/g, "_")}.csv`, [
        { label: "Marca", value: (x) => x.p.brand }, { label: "Categoría", value: (x) => x.p.category },
        { label: "Modelo", value: (x) => x.p.model }, { label: "Nombre", value: (x) => x.p.name },
        { label: "Enlace", value: (x) => LINK[x.link][0] }, { label: "URL", value: (x) => x.best?.clean_url || x.best?.original_url || "" },
        { label: "Precio (EUR)", value: (x) => x.obs?.price ?? "" }, { label: "Stock", value: (x) => AVAIL[x.obs?.availability]?.[0] || "" },
        { label: "Presencia", value: (x) => round(x.s.presence) }, { label: "Precio (nota)", value: (x) => round(x.s.price) },
        { label: "Reputación", value: (x) => round(x.s.trust) }, { label: "Calidad de ficha", value: (x) => round(x.s.content) },
        { label: "Índice TRI", value: (x) => round(x.s.overall) },
      ], list) }, "Exportar CSV")),
    table,
    pages > 1 && h("nav", { class: "pager" },
      h("button", { class: "btn small", disabled: page <= 1, onclick: () => set({ page: page - 1 }) }, "‹ Anterior"),
      h("span", { class: "muted" }, `Página ${page} de ${pages}`),
      h("button", { class: "btn small", disabled: page >= pages, onclick: () => set({ page: page + 1 }) }, "Siguiente ›"))];
}

const round = (v) => (v == null || Number.isNaN(v) ? "" : Math.round(v));

function radarBlock(cat, products, name, params) {
  const all = sortFindings(radarFindings(cat, products, readConfig()).filter((f) => f.retailer === name));
  const more = buildHash("radar", { tab: "all", retailer: name, brand: params.brand, section: params.section, category: params.category });
  if (!all.length) return emptyState("El Radar no tiene señales para esta tienda con los filtros actuales.");
  const count = (t) => all.filter((f) => f.type === t).length;
  return [
    h("div", { class: "panel-tools" },
      h("div", { class: "chips" }, Object.entries(TYPES).map(([t, v]) => chip(`${v.plural} ${num(count(t))}`, `status ${v.tone}`))),
      h("a", { href: more, class: "btn small" }, "Ver todo en Radar")),
    h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
      h("thead", {}, h("tr", {}, ["Tipo", "Señal", "Producto", "Evidencia"].map((t) => h("th", {}, t)))),
      h("tbody", {}, all.slice(0, RADAR_ROWS).map((f) => h("tr", {},
        h("td", {}, chip(TYPES[f.type].label, `status ${TYPES[f.type].tone}`)),
        h("td", {}, f.label),
        h("td", {}, f.product ? h("a", { href: productHref(f.product), class: "strong-link" }, f.product.model) : "—"),
        h("td", { class: "small" }, f.evidence)))))),
    all.length > RADAR_ROWS && h("p", { class: "muted small" }, `Se muestran ${RADAR_ROWS} de ${num(all.length)}.`),
  ];
}

function dataBlock(cov) {
  const PILLAR = [["price", "Precio"], ["trust", "Reputación"], ["content", "Calidad de ficha"]];
  return [
    h("dl", { class: "facts-list cols" },
      h("div", {}, h("dt", {}, "Enlaces"), h("dd", {}, num(cov.listings))),
      PILLAR.map(([k, label]) => h("div", {}, h("dt", {}, `${label}: con datos`),
        h("dd", {}, `${num(cov[k])} (${cov.listings ? pct(cov[k] / cov.listings) : "—"})`)))),
    h("div", { class: "chips" }, Object.entries(cov.statuses).sort((a, b) => b[1] - a[1]).map(([st, n]) => {
      const s = OBS_STATUS[st] || { label: st, tone: "neutral" };
      return chip(`${s.label} ${num(n)}`, `status ${s.tone}`);
    })),
    cov.mainGap && h("p", { class: "notice info small" }, `Motivo principal sin datos: ${cov.mainGap}`),
    h("a", { href: buildHash("coverage", { retailer: cov.retailer }), class: "btn small" }, "Ver en Cobertura de datos"),
  ];
}

export default {
  id: "retailer",
  title: "Ficha de tienda",
  status: "ready",
  description: "Todo sobre una tienda en una página.",
  render({ cat, params, set, back }) {
    const name = params.name;
    const goBack = backLink(back, "retailers");
    if (!cat.retailers.includes(name)) return [goBack, emptyState("Esta tienda no está en seguimiento.")];
    document.title = `${name} · TRI`;
    const filtered = filterProducts(cat.products, { ...params, retailer: "" });
    const products = filtered.filter((p) => retailerApplies(name, p));
    const r = retailerScores(products, [name])[0];
    const rows = products.map((p) => productRow(p, name, cat.retailers));
    const cov = coverageByRetailer(products.flatMap((p) => p.variants.flatMap((v) => v.listings)), [name])[0];
    // The Tienda filter switches to another retailer's page; the other filters stay.
    const filterSet = (patch) => (patch.retailer && patch.retailer !== name
      ? (location.hash = buildHash("retailer", { ...params, name: patch.retailer, page: "" }))
      : set({ ...patch, retailer: "" }));
    return [
      h("div", { class: "page-top" }, goBack, h("div", { class: "actions" }, jumpNav())),
      stoppedNotice(cat, name),
      productFilters(cat, { ...params, retailer: name }, filterSet, [], ["retailer"]),
      h("div", { class: "product-layout" },
        factSheet(name, r, rows, cov, cat),
        h("div", { class: "product-main" },
          section("resumen", "Resumen", `Nota de cada bloque en ${name}, con sus indicadores.`, scoreboard(r, { main: false, retailer: name,
            // a block opens its detail: the products of this retailer, worst first on that block. The products table
            // has one column per block (no indicator columns), so an indicator sorts by its block.
            pick: (k) => {
              const key = k.startsWith("m_") ? INDICATORS[k.slice(2)]?.block || "overall" : k;
              set({ sort: pickSort(key, params.sort) });
              revealDetail("#sec-productos", key);
            } })),
          section("categorias", "Por categoría", "Nota de cada bloque por familia de producto, peor primero. Pulsa una para ver sus productos.",
            categoriesTable(products, cat, name, params)),
          section("productos", "Productos", "Enlace, último precio y stock leídos, y la nota de cada bloque en esta tienda. Pulsa uno para ver su ficha.",
            productsTable(rows, name, params, set)),
          section("radar", "Radar", "Riesgos, oportunidades e insights de esta tienda.", radarBlock(cat, products, name, params)),
          section("datos", "Cobertura de datos", "Qué fichas de esta tienda se han podido leer y por qué faltan datos.", dataBlock(cov)))),
    ];
  },
};
