// Shared UI pieces: KPI tiles, chips, filter bar, links and listing tables. Scorecard pieces are in scorecard.js.

import { h, clear, extLink, select, debounce } from "./dom.js";
import { num, dateTime, VERIFICATION_ES, LINK_TYPE_ES, ORIGIN_ES } from "./format.js";
import { LINK_STATUS_ES } from "../data/model.js";
import { OBS_STATUS, statusOf, reasonOf, hasData } from "../data/coverage.js";
import { stoppedSources } from "../data/sourceHealth.js";
import { buildHash, parseHash } from "./router.js";

export function kpi(label, value, hint, tone = "") {
  return h("div", { class: `kpi ${tone}` },
    h("div", { class: "kpi-label" }, label),
    h("div", { class: "kpi-value" }, typeof value === "number" ? num(value) : value),
    hint && h("div", { class: "kpi-hint" }, hint));
}

export function chip(text, cls = "", attrs = {}) {
  return h("span", { ...attrs, class: `chip ${cls}` }, text);
}

/** Search box of a section: applies what is typed after a short pause, unless the user has already left the page. */
export function searchBox(value, placeholder, set, label = "Buscar") {
  const page = () => { const { route, params } = parseHash(); return `${route}|${params.id || params.name || ""}`; };
  const here = page();
  return h("input", { type: "search", class: "search", placeholder, value: value || "", "aria-label": label,
    dataset: { focusKey: "search" }, oninput: debounce((e) => { if (page() === here) set({ q: e.target.value }); }, 250) });
}

/** Current page of a paged list, kept inside the pages that exist. */
export const pageOf = (params, pages) => Math.min(pages, Math.max(1, Math.floor(Number(params.page)) || 1));

export function pageHeader(title, subtitle, ...actions) {
  return h("header", { class: "page-header" },
    h("div", {}, title && h("h1", {}, title), subtitle && h("p", { class: "muted" }, subtitle)),
    h("div", { class: "actions" }, actions));
}

/** Standard product filters. `params` come from the URL; `set` updates them and re-renders. `fixed` = filters that
 *  are part of the page itself (the retailer on its own page): «Quitar filtros» leaves them alone. */
export function productFilters(cat, params, set, extra = [], fixed = []) {
  const keys = ["q", "brand", "section", "category", "retailer", "links", ...extra.map((x) => x.key)].filter((k) => !fixed.includes(k));
  return h("div", { class: "filters" },
    searchBox(params.q, "Buscar modelo, nombre, TC, ASIN…", set),
    select("Marca", cat.brands, params.brand, (v) => set({ brand: v })),
    select("Sección", cat.sections, params.section, (v) => set({ section: v })),
    select("Categoría", cat.categories, params.category, (v) => set({ category: v })),
    select("Tienda", cat.retailers, params.retailer, (v) => set({ retailer: v })),
    select("Enlaces", Object.entries(LINK_STATUS_ES), params.links, (v) => set({ links: v })),
    extra.map((x) => select(x.label, x.options, params[x.key], (v) => set({ [x.key]: v }))),
    keys.some((k) => params[k]) && h("button", { class: "btn link", onclick: () => set(Object.fromEntries(keys.map((k) => [k, ""]))) },
      "Quitar filtros"));
}

export function productTitle(p) {
  return h("div", { class: "prod-title" },
    h("strong", {}, p.model),
    p.aliases.map((a) => chip(a, "alias", { title: "Modelo retail equivalente" })),
    p.tags.map((t) => chip(t, "tag")));
}

export function thumb(url, alt = "") {
  if (!url) return h("div", { class: "thumb empty" });
  return h("img", {
    class: "thumb", src: url, alt, loading: "lazy", referrerpolicy: "no-referrer",
    onerror: (e) => e.target.replaceWith(h("div", { class: "thumb empty", title: "Imagen no disponible" })),
  });
}

export function verificationBadge(status) {
  const tone = status === "verified" ? "ok" : status === "broken" || status === "error" ? "bad"
    : status === "verified_redirect_generic" ? "warn" : "neutral";
  return chip(VERIFICATION_ES[status] || status || "—", `status ${tone}`);
}

export function originBadge(origin) {
  return chip(ORIGIN_ES[origin] || origin, `origin ${origin}`);
}

function listingTable(listings) {
  return h("div", { class: "table-scroll" }, h("table", { class: "table compact" },
    h("thead", {}, h("tr", {}, ["Tienda", "Enlace", "Tipo", "ID tienda", "Estado", "Ficha de la tienda", "Revisado"].map((t) => h("th", {}, t)))),
    h("tbody", {}, listings.map((l) => h("tr", {},
      h("td", {}, h("strong", {}, l.retailer)),
      h("td", { class: "url" }, extLink(l.original_url, l.clean_url || l.original_url),
        l.final_url && l.final_url !== l.clean_url && h("div", { class: "muted small" }, "Destino: ", extLink(l.final_url, l.final_url)),
        l.source_note && h("div", { class: "muted small" }, l.source_note)),
      h("td", {}, LINK_TYPE_ES[l.link_type] || l.link_type, l.link_type !== "product" && chip("genérico", "warn")),
      h("td", { class: "mono" }, h("span", { class: "clip", title: l.asin || l.retailer_product_id || "" }, l.asin || l.retailer_product_id || "—")),
      h("td", {}, verificationBadge(l.verification_status)),
      h("td", {}, pageSummary(l)),
      h("td", { class: "nowrap" }, dateTime(l.last_checked)))))));
}

const dec1 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const AVAIL_ES = { in_stock: "En stock", limited: "Stock limitado", in_store_only: "Solo en tienda física", out_of_stock: "Agotado", not_listed: "Ya no está en la tienda", preorder: "Reserva", unknown: "Stock desconocido" };

/** What the retailer page showed last time (price, stock, reviews), or why there is no data. */
export function pageSummary(l) {
  const o = l.obs;
  if (!o || o.price == null && o.review_count == null && o.title == null) {
    const st = OBS_STATUS[statusOf(l)] || OBS_STATUS.not_visited;
    return h("span", { title: reasonOf(l) }, chip(st.label, `status ${st.tone}`));
  }
  const parts = [];
  if (o.price != null) {
    parts.push(h("strong", {}, eur.format(o.price)));
    if (o.regular_price != null) parts.push(h("s", { class: "muted small" }, " " + eur.format(o.regular_price)));
    if (o.recommended_price != null) parts.push(h("span", { class: "muted small" }, ` · PVPR ${eur.format(o.recommended_price)}`));
  }
  const line2 = [o.availability && AVAIL_ES[o.availability],
    o.review_count != null && (o.review_count ? `${dec1.format(o.rating ?? 0)}★ (${num(o.review_count)})` : "Sin opiniones"),
    o.image_count != null && `${num(o.image_count)} imágenes`].filter(Boolean).join(" · ");
  const stale = statusOf(l) === "stale" && chip(OBS_STATUS.stale.label, `status ${OBS_STATUS.stale.tone}`);
  return h("div", { title: `Leída ${dateTime(o.data_observed_at)}` }, ...parts, line2 && h("div", { class: "muted small" }, line2), stale);
}

/** Variant links split into official ones and, separately, unofficial ones (manual / web search). */
export function variantLinks(v) {
  const official = v.listings.filter((l) => l.origin === "official");
  const manual = v.listings.filter((l) => l.origin === "manual");
  const search = v.listings.filter((l) => l.origin === "search" || l.origin === "other");
  if (!v.listings.length) {
    return h("p", { class: "notice warn" }, v.wtbStatus === "failed"
      ? "La extracción falló para esta variante: no es prueba de que no haya enlaces."
      : "La web oficial no publica enlaces de Dónde comprar para esta variante.");
  }
  return h("div", {},
    official.length ? listingTable(official) : h("p", { class: "muted" }, "Sin enlaces en la web oficial."),
    manual.length > 0 && h("div", { class: "unofficial" }, h("h4", {}, originBadge("manual"), " añadidos a mano"), listingTable(manual)),
    search.length > 0 && h("div", { class: "unofficial" },
      h("h4", {}, originBadge("search"), " no publicados en la web oficial, pendientes de confirmar"),
      listingTable(search)));
}

/** Tooltips for blocks without data at one retailer: the reason recorded for that product's page. */
export function gapHints(p, retailer) {
  const ls = p.variants.flatMap((v) => v.listings).filter((l) => l.retailer === retailer);
  if (!ls.length) return {};
  return Object.fromEntries(["price", "trust", "content"].map((k) => {
    const miss = ls.find((l) => !hasData(l, k));
    return [k, miss ? `Sin datos: ${reasonOf(miss)}` : null];
  }));
}

/** Address of a product's own page. */
export const productHref = (p) => buildHash("product", { id: p.id });

/** Address of a retailer's own page. */
export const retailerHref = (name) => buildHash("retailer", { name });

/** Retailer name that opens its page. */
export const retailerLink = (name, cls = "strong-link") => h("a", { href: retailerHref(name), class: cls }, name);

/** «Volver» link of a product or retailer page: to the list, or to the page it was opened from. */
export function backLink(back, list) {
  const fromPage = /^#\/(product|retailer)\?/.test(back);
  return h("a", { class: "back", href: back || buildHash(list),
    onclick: (e) => { if (back) { e.preventDefault(); history.back(); } } }, fromPage ? "← Volver" : "← Volver a la lista");
}

/** Warning shown while a data source is stopped (nothing when all are up to date). */
export function stoppedNotice(cat, retailer = "") {
  const list = stoppedSources(cat.sources).filter((s) => !retailer || s.retailer === retailer);
  if (!list.length) return null;
  return h("div", { class: "notice warn", role: "status" },
    h("strong", {}, "Hay datos que no se están actualizando"),
    list.map((s) => h("div", {}, h("span", {}, s.label), " · ", h("span", { class: "muted" }, "último dato"), " ", dateTime(s.last))),
    h("a", { href: buildHash("coverage") }, "Ver el estado de las fuentes"));
}

export function emptyState(text) {
  return h("div", { class: "empty-state" }, text);
}

export { clear };

