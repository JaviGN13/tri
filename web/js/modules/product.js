// Ficha de producto: the product's own page (#/product?id=…), organised in blocks: header, scorecard blocks,
// score per retailer, price / stock / Buy Box per retailer page, and variants with their purchase links.

import { h, append, clear, extLink } from "../core/dom.js";
import { num, dateTime } from "../core/format.js";
import { buildHash } from "../core/router.js";
import { productTitle, chip, emptyState, variantLinks, gapHints, retailerLink } from "../core/ui.js";
import { scoreboard, scoreHead, scoreCells, viewToggle, donut, stars, status, badge } from "../core/scorecard.js";
import { productScore, retailerApplies, priceRatio, priceScore } from "../data/scoring.js";
import { BUYBOX_ES } from "../data/amazonPages.js";
import { loadPriceHistory } from "../data/supabase.js";
import { productHistory, byPack, HISTORY_DAYS, MIN_WINDOW } from "../data/priceHistory.js";
import { priceChart, seriesColor } from "../core/lineChart.js";
import { OBS_STATUS, statusOf, reasonOf } from "../data/coverage.js";

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const dec1 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const AVAIL = { in_stock: ["En stock", "ok"], limited: ["Stock limitado", "ok"], in_store_only: ["Solo en tienda física", "warn"],
  out_of_stock: ["Agotado", "bad"], not_listed: ["Ya no está en la tienda", "bad"], preorder: ["Reserva", "warn"], unknown: ["Desconocido", "neutral"] };

const SECTION_LOOK = { resumen: ["scorecard", 1], tiendas: ["store", 2], fichas: ["promos", 3], historico: ["analytics", 5], enlaces: ["links", 4] };

function section(id, title, subtitle, ...body) {
  const [ico, tone] = SECTION_LOOK[id] || ["box", 5];
  return h("section", { class: `panel t-${tone}`, id: `sec-${id}` },
    h("header", { class: "panel-head" }, h("h2", {}, badge(ico), title), subtitle && h("p", { class: "muted small" }, subtitle)),
    ...body);
}

/** Left column: picture, name and the facts of the product, always in view while scrolling. */
function factSheet(p, s) {
  const withPage = new Set(p.variants.flatMap((v) => v.listings).filter((l) => l.link_type === "product").map((l) => l.retailer)).size;
  const without = p.variants.filter((v) => !v.listings.length).length;
  const fact = (label, value, cls = "") => value != null && value !== "" && h("div", { class: cls }, h("dt", {}, label), h("dd", {}, value));
  const crumb = (t, params) => h("a", { href: buildHash("products", params) }, t);
  const img = h("img", { src: p.imageUrl, alt: p.model, referrerpolicy: "no-referrer" });
  img.addEventListener("error", () => { img.style.display = "none"; });
  return h("aside", { class: "facts" },
    h("div", { class: "facts-card" },
      h("div", { class: "facts-img" }, p.imageUrl ? img : h("span", { class: "muted small" }, "Sin imagen")),
      h("h1", { class: "facts-title" }, productTitle(p)),
      h("p", { class: "facts-name" }, p.name || h("span", { class: "muted" }, "Sin nombre en la web oficial")),
      p.officialUrl && extLink(p.officialUrl, "Ver en tp-link.com ↗", "btn block")),
    h("div", { class: "facts-card facts-score c-overall", title: "Índice TRI: media de los bloques con datos" },
      donut(s, 132),
      h("div", { class: "facts-score-side" },
        h("span", { class: "muted small" }, "Índice TRI"), status(s.overall),
        h("span", { class: "muted small" }, `${s.basis} de 4 bloques con datos`))),
    h("div", { class: "facts-card" }, h("h2", {}, badge("box"), "Datos del producto"), h("dl", { class: "facts-list" },
      fact("Marca", p.brand && crumb(p.brand, { brand: p.brand })),
      fact("Sección", p.section && crumb(p.section, { section: p.section })),
      fact("Categoría", p.category && crumb(p.category, { category: p.category })),
      fact("Subcategoría", p.subcategory),
      fact("Variantes", num(p.variants.length)),
      fact("Enlaces de compra", num(p.listingCount)),
      fact("Tiendas con ficha", num(withPage)),
      fact("Variantes sin enlaces", num(without), without ? "alert" : ""),
      fact("Extraído", dateTime(p.extractedAt)))),
    p.aliases.length > 0 && h("p", { class: "notice info small" },
      `Incluye ${p.aliases.join(", ")}: modelo${p.aliases.length > 1 ? "s" : ""} retail equivalente${p.aliases.length > 1 ? "s" : ""} con su propia ficha y enlaces.`));
}

const SECTIONS = [["resumen", "Resumen"], ["tiendas", "Por tienda"], ["fichas", "Precio y stock"], ["historico", "Histórico"], ["enlaces", "Enlaces de compra"]];

function jumpNav() {
  return h("nav", { class: "jump", "aria-label": "Secciones de la ficha" }, SECTIONS.map(([id, label]) =>
    h("button", { type: "button", onclick: () => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }) }, label)));
}

function perRetailer(p, cat, params) {
  const rows = cat.retailers.filter((r) => retailerApplies(r, p)).map((r) => ({ retailer: r, ...productScore(p, cat.retailers, r),
    ls: p.variants.flatMap((v) => v.listings).filter((l) => l.retailer === r) }));
  if (!rows.length) return emptyState("Ninguna tienda aplica a este producto.");
  const total = productScore(p, cat.retailers);
  const linkOf = (ls) => ls.find((l) => l.link_type === "product") || ls[0];
  return h("div", { class: "table-wrap" }, h("table", { class: "table scorecard" },
    scoreHead([h("th", { class: "lead" }, "Tienda"), h("th", {}, "Enlace")], { ...params, sort: "" }, () => {}),
    h("tbody", {},
      rows.map((r) => h("tr", {},
        h("td", { class: "lead" }, retailerLink(r.retailer)),
        h("td", {}, r.ls.length ? extLink(linkOf(r.ls).clean_url || linkOf(r.ls).original_url, linkOf(r.ls).link_type === "product" ? "Ficha ↗" : "Genérico ↗",
          `chip ${linkOf(r.ls).link_type === "product" ? "retailer" : "warn"}`) : chip("Sin enlace", "status bad")),
        scoreCells(r, params, gapHints(p, r.retailer)))),
      h("tr", { class: "total" }, h("td", { class: "lead" }, h("strong", {}, "Todas las tiendas")), h("td", {}),
        scoreCells(total, params)))));
}

function buyboxCell(l) {
  const a = l.amazon;
  if (l.retailer !== "Amazon") return h("span", { class: "muted small", title: "Solo Amazon muestra Buy Box" }, "n/a");
  if (!a) return h("span", { class: "muted small", title: "Esta ficha aún no se ha leído desde el PC en España" }, "sin leer");
  const st = BUYBOX_ES[a.buybox] || BUYBOX_ES.unread;
  return h("div", {}, chip(st.label, `status ${st.tone}`),
    a.buybox_seller && h("div", { class: "muted small" }, a.buybox_seller),
    a.other_offers_count > 1 && h("div", { class: "muted small" }, `${a.other_offers_count} ofertas`,
      a.other_offers_from != null ? ` · desde ${eur.format(a.other_offers_from)}` : ""));
}

const EXCLUDED = { third_party: "no cuenta: vendedor externo", out_of_stock: "no cuenta: agotado", stale: "no cuenta: lectura de más de 7 días" };

function offers(p) {
  const ls = p.variants.flatMap((v) => v.listings);
  if (!ls.length) return emptyState("Sin enlaces de compra: no hay fichas de tienda que leer.");
  return h("div", { class: "table-wrap" }, h("table", { class: "table compact offers" },
    h("thead", {}, h("tr", {}, ["Tienda", "Variante", "Precio", "Referencia", "Índice", "Stock", "Buy Box", "Opiniones", "Contenido", "Leída"].map((t) => h("th", {}, t)))),
    h("tbody", {}, ls.map((l) => {
      const o = l.obs;
      const has = o && (o.price != null || o.review_count != null || o.title != null);
      const pr = has ? priceRatio(l) : null;
      const ref = pr?.ref ?? null;
      const idx = pr ? pr.ratio * 100 : null;
      const ps = has ? priceScore(l) : null;
      const st = OBS_STATUS[statusOf(l)] || OBS_STATUS.not_visited;
      const variant = [l.variant.retailModel, l.variant.label].filter(Boolean).join(" · ") || "Unidad";
      if (!has) {
        return h("tr", { class: "no-data" }, h("td", {}, h("strong", {}, l.retailer)), h("td", { class: "small" }, variant),
          h("td", { colspan: 4 }, h("span", { title: reasonOf(l) }, chip(st.label, `status ${st.tone}`)), " ",
            h("span", { class: "muted small" }, reasonOf(l))),
          h("td", {}, buyboxCell(l)), h("td", {}, "—"), h("td", {}, "—"), h("td", { class: "nowrap small" }, dateTime(o?.last_attempt_at)));
      }
      const av = AVAIL[o.availability];
      return h("tr", {},
        h("td", {}, extLink(o.page_url || l.clean_url || l.original_url, l.retailer, "strong-link")),
        h("td", { class: "small" }, variant),
        h("td", { class: "nowrap" }, o.price != null ? h("strong", {}, eur.format(o.price)) : "—",
          o.regular_price != null && h("div", {}, h("s", { class: "muted small" }, eur.format(o.regular_price)))),
        h("td", { class: "small" }, ref ? [eur.format(ref.value), h("div", { class: "muted" }, ref.basis)] : h("span", { class: "muted" }, "sin referencia")),
        h("td", { class: "num ind" }, idx == null ? "—"
          : h("span", { class: `ind-val tint b-${idx <= 100 ? "good" : idx <= 110 ? "mid" : "bad"}`, title: ps != null ? `Nota de precio ${Math.round(ps)}` : "" }, Math.round(idx)),
          pr?.outlier && h("div", { class: "muted small" }, "fuera de rango: revisar asociación"),
          pr?.excluded && h("div", { class: "muted small", title: "Este precio no cuenta en la nota ni en el índice de precio" }, EXCLUDED[pr.excluded])),
        h("td", {}, av ? chip(av[0], `status ${av[1]}`) : "—"),
        h("td", {}, buyboxCell(l)),
        h("td", { class: "nowrap" }, o.review_count == null ? "—" : o.review_count === 0 ? h("span", { class: "muted small" }, "Sin opiniones")
          : [stars(o.rating ?? 0), h("span", { class: "small" }, ` ${dec1.format(o.rating ?? 0)} (${num(o.review_count)})`)]),
        h("td", { class: "small" }, [o.image_count != null && `${o.image_count} img`, o.has_video && "vídeo",
          o.bullet_count != null && `${o.bullet_count} viñetas`, o.description_chars != null && `${num(o.description_chars)} car.`].filter(Boolean).join(" · ") || "—"),
        h("td", { class: "nowrap small" }, dateTime(o.data_observed_at),
          statusOf(l) === "stale" && h("div", {}, chip(OBS_STATUS.stale.label, `status ${OBS_STATUS.stale.tone}`)),
          o.method === "amazon_pages" && h("div", { class: "muted" }, "lector Amazon.es (PC)"),
          o.method === "pc_browser" && h("div", { class: "muted" }, "lectura desde el PC"),
          o.method === "amazon_vendor" && h("div", { class: "muted" }, "Amazon Vendor (catálogo y stock 1P)"),
          o.method === "spapi_pricing" && h("div", { class: "muted" }, "API de precios de Amazon (cada 6 horas)")));
    }))));
}

// ---------- Price history ----------

const historyCache = new Map();   // product id → rows, for this visit

function historyTable(list) {
  return h("div", { class: "table-wrap" }, h("table", { class: "table compact" },
    h("thead", {}, h("tr", {}, ["Tienda", "Variante", "Último precio", "Mínimo", "Días con lectura"].map((t) => h("th", {}, t)))),
    h("tbody", {}, list.map((x) => h("tr", {},
      h("td", {}, h("i", { class: "swatch", style: `background:${seriesColor(x.retailer)}` }), " ", retailerLink(x.retailer)),
      h("td", { class: "small" }, [x.listing.variant.retailModel, x.listing.variant.label].filter(Boolean).join(" · ") || "Unidad"),
      h("td", {}, x.current ? [h("strong", {}, eur.format(x.current.price)), h("div", { class: "muted small" }, dateTime(x.current.last_seen_at))] : "—"),
      h("td", {}, x.min ? [h("strong", {}, eur.format(x.min.price)),
        h("div", { class: "muted small" }, x.complete ? "Mínimo de 30 días" : "Mínimo visto (30 días incompletos)"),
        x.min.seller && h("div", { class: "muted small" }, h("span", {}, "Vendedor:"), " ", h("span", { "data-no-i18n": "" }, x.min.seller))] : "—"),
      h("td", {}, `${x.daysRead} de ${MIN_WINDOW}`,
        x.outliers > 0 && h("div", { class: "muted small" }, "Hay precios fuera de rango sin contar: revisar asociación")))))));
}

function priceHistory(p, cat) {
  if (cat.auth?.mode !== "supabase" || !cat.auth.user) return emptyState("El histórico se ve con sesión iniciada (datos en vivo).");
  const listings = p.variants.flatMap((v) => v.listings).filter((l) => l.link_type === "product");
  const box = h("div", {}, h("p", { class: "muted small" }, "Cargando histórico…"));
  const show = (rows) => {
    const packs = byPack(productHistory(listings, rows));
    const draw = (on) => append(clear(box), [
      packs.length > 1 && h("div", { class: "segmented pack-tabs", role: "group", "aria-label": "Tamaño del paquete" }, packs.map((g) =>
        h("button", { type: "button", class: g === on ? "on" : "", "aria-pressed": String(g === on), onclick: () => draw(g) }, g.pack === 1 ? "Unidad" : `Paquete de ${g.pack}`))),
      on.lines.length > 0 && priceChart(on.lines, { label: `Histórico de precio de ${p.model}` }),
      on.lines.length > 0 && on.list.length > on.lines.length && h("p", { class: "muted small" }, "El gráfico muestra una ficha por tienda (la más leída); la tabla las incluye todas."),
      historyTable(on.list)]);
    if (packs.length) draw(packs[0]);
    else append(clear(box), [emptyState("Ninguna ficha de este producto tiene lecturas de precio en los últimos 90 días.")]);
  };
  if (historyCache.has(p.id)) show(historyCache.get(p.id));
  else loadPriceHistory(cat.auth.client, listings.map((l) => l.listing_id), HISTORY_DAYS)
    .then((rows) => { historyCache.set(p.id, rows); show(rows); })
    .catch((err) => append(clear(box), [h("p", { class: "notice error" }, "No se pudo cargar el histórico: ", err.message)]));
  return box;
}

export default {
  id: "product",
  title: "Ficha de producto",
  status: "ready",
  description: "Todo sobre un producto en una página.",
  render({ cat, params, set, back }) {
    const p = cat.products.find((x) => String(x.id) === String(params.id));
    const backLink = h("a", { class: "back", href: back || buildHash("products"),
      onclick: (e) => { if (back) { e.preventDefault(); history.back(); } } }, "← Volver a la lista");
    if (!p) return [backLink, emptyState("Este producto no existe o ya no está activo en el catálogo.")];
    document.title = `${p.model} · TRI`;
    const s = productScore(p, cat.retailers);
    return [
      h("div", { class: "page-top" }, backLink, h("div", { class: "actions" }, jumpNav(), viewToggle(params, set))),
      h("div", { class: "product-layout" },
        factSheet(p, s),
        h("div", { class: "product-main" },
          section("resumen", "Resumen", "Nota de cada bloque en todas las tiendas, con sus indicadores.", scoreboard(s, { main: false })),
          section("tiendas", "Por tienda", "Cada bloque en cada tienda. Pasa el ratón por un guion para ver por qué falta el dato.",
            perRetailer(p, cat, params)),
          section("fichas", "Precio, stock y Buy Box por ficha", "Lo que mostró cada ficha de tienda en la última lectura. Índice = precio / referencia × 100.",
            offers(p)),
          section("historico", "Histórico de precio", "Precio leído en cada tienda en los últimos 90 días. Donde la línea se corta no hubo lecturas.",
            priceHistory(p, cat)),
          section("enlaces", `Variantes y enlaces de compra (${p.variants.length})`, "Enlaces de la web oficial (Dónde comprar) y, aparte, los no oficiales.",
            p.variants.map((v) => h("div", { class: "variant" },
              h("div", { class: "variant-head" },
                h("strong", {}, v.retailModel ? `${v.retailModel} (retail)` : p.model),
                v.label && chip(v.label), v.hardwareVersion && chip(v.hardwareVersion, "muted"),
                v.sourceVariantId && h("span", { class: "muted small mono" }, `ID web ${v.sourceVariantId}`),
                v.url && extLink(v.url, "ficha ↗", "small")),
              variantLinks(v)))))),
    ];
  },
};
