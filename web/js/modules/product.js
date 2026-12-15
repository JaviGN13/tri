// Ficha de producto: the product's own page (#/product?id=…), organised in blocks: header, scorecard blocks,
// score per retailer, price / stock / Buy Box per retailer page, and variants with their purchase links.

import { h, extLink } from "../core/dom.js";
import { num, dateTime } from "../core/format.js";
import { buildHash } from "../core/router.js";
import { productTitle, chip, emptyState, variantLinks, gapHints } from "../core/ui.js";
import { blockCards, scoreHead, scoreCells, viewToggle, ring, stars } from "../core/scorecard.js";
import { productScore, retailerApplies, referencePrice, priceScore } from "../data/scoring.js";
import { BUYBOX_ES } from "../data/amazonPages.js";
import { OBS_STATUS, statusOf, reasonOf } from "../data/coverage.js";

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const dec1 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const AVAIL = { in_stock: ["En stock", "ok"], out_of_stock: ["Agotado", "bad"], preorder: ["Reserva", "warn"], unknown: ["Desconocido", "neutral"] };

function section(title, subtitle, ...body) {
  return h("section", { class: "panel" },
    h("header", { class: "panel-head" }, h("h2", {}, title), subtitle && h("p", { class: "muted small" }, subtitle)),
    ...body);
}

function hero(p, s) {
  const withPage = new Set(p.variants.flatMap((v) => v.listings).filter((l) => l.link_type === "product").map((l) => l.retailer)).size;
  const without = p.variants.filter((v) => !v.listings.length).length;
  const stat = (label, value, cls = "") => h("div", { class: `stat ${cls}` }, h("span", { class: "stat-v" }, value), h("span", { class: "stat-l" }, label));
  const crumbs = [
    p.brand && [p.brand, buildHash("products", { brand: p.brand })],
    p.section && [p.section, buildHash("products", { section: p.section })],
    p.category && [p.category, buildHash("products", { category: p.category })],
  ].filter(Boolean);
  return h("section", { class: "hero" },
    h("div", { class: "hero-img" }, p.imageUrl
      ? h("img", { src: p.imageUrl, alt: p.model, referrerpolicy: "no-referrer", onerror: (e) => e.target.remove() })
      : h("span", { class: "muted small" }, "Sin imagen")),
    h("div", { class: "hero-info" },
      h("nav", { class: "crumbs small", "aria-label": "Ruta" }, crumbs.map(([t, href], i) => [i > 0 && h("span", { class: "sep" }, "›"), h("a", { href }, t)])),
      h("h1", {}, productTitle(p)),
      h("p", { class: "hero-name" }, p.name || h("span", { class: "muted" }, "Sin nombre en la web oficial")),
      p.subcategory && h("div", { class: "hero-chips" }, chip(p.subcategory)),
      h("div", { class: "hero-stats" },
        stat("variantes", num(p.variants.length)), stat("enlaces de compra", num(p.listingCount)),
        stat("tiendas con ficha", num(withPage)), stat("opiniones", s.m.reviews == null ? "—" : num(s.m.reviews)),
        stat("variantes sin enlaces", num(without), without ? "alert" : "")),
      p.aliases.length > 0 && h("p", { class: "notice info" },
        `Incluye ${p.aliases.join(", ")}: modelo${p.aliases.length > 1 ? "s" : ""} retail equivalente${p.aliases.length > 1 ? "s" : ""} con su propia ficha y enlaces.`),
      h("div", { class: "actions" },
        p.officialUrl && extLink(p.officialUrl, "Ficha oficial en tp-link.com ↗", "btn small"),
        h("span", { class: "muted small" }, "Extraído: ", dateTime(p.extractedAt)))),
    h("div", { class: "hero-score" }, ring(s.overall, "xl"), h("div", { class: "muted small" }, "Índice TRI"),
      h("div", { class: "muted small" }, `${s.basis} de 4 bloques con datos`)));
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
        h("td", { class: "lead" }, h("strong", {}, r.retailer)),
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

function offers(p) {
  const ls = p.variants.flatMap((v) => v.listings);
  if (!ls.length) return emptyState("Sin enlaces de compra: no hay fichas de tienda que leer.");
  return h("div", { class: "table-wrap" }, h("table", { class: "table compact offers" },
    h("thead", {}, h("tr", {}, ["Tienda", "Variante", "Precio", "Referencia", "Índice", "Stock", "Buy Box", "Opiniones", "Contenido", "Leída"].map((t) => h("th", {}, t)))),
    h("tbody", {}, ls.map((l) => {
      const o = l.obs;
      const has = o && (o.price != null || o.review_count != null || o.title != null);
      const ref = has && o.price != null ? referencePrice(l.variant, l) : null;
      const idx = ref && ref.value > 0 ? (o.price / ref.value) * 100 : null;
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
          : h("span", { class: `ind-val ${idx <= 100 ? "high" : idx <= 110 ? "mid" : "low"}`, title: ps != null ? `Nota de precio ${Math.round(ps)}` : "" }, Math.round(idx))),
        h("td", {}, av ? chip(av[0], `status ${av[1]}`) : "—"),
        h("td", {}, buyboxCell(l)),
        h("td", { class: "nowrap" }, o.review_count == null ? "—" : o.review_count === 0 ? h("span", { class: "muted small" }, "Sin opiniones")
          : [stars(o.rating ?? 0), h("span", { class: "small" }, ` ${dec1.format(o.rating ?? 0)} (${num(o.review_count)})`)]),
        h("td", { class: "small" }, [o.image_count != null && `${o.image_count} img`, o.has_video && "vídeo",
          o.bullet_count != null && `${o.bullet_count} viñetas`, o.description_chars != null && `${num(o.description_chars)} car.`].filter(Boolean).join(" · ") || "—"),
        h("td", { class: "nowrap small" }, dateTime(o.data_observed_at),
          o.method === "amazon_pages" && h("div", { class: "muted" }, "lector Amazon.es (PC)")));
    }))));
}

export default {
  id: "product",
  title: "Ficha de producto",
  status: "ready",
  description: "Todo sobre un producto en una página.",
  render({ cat, params, set, back }) {
    const p = cat.products.find((x) => String(x.id) === String(params.id));
    const backLink = h("a", { class: "back", href: back || buildHash("products"),
      onclick: (e) => { if (back) { e.preventDefault(); history.back(); } } }, "← Volver");
    if (!p) return [backLink, emptyState("Este producto no existe o ya no está activo en el catálogo.")];
    document.title = `${p.model} · TRI`;
    const s = productScore(p, cat.retailers);
    return [
      h("div", { class: "page-top" }, backLink, viewToggle(params, set)),
      hero(p, s),
      blockCards(s, { main: false }),
      section("Puntuación por tienda", "Cada bloque en cada tienda. Pasa el ratón por un guion para ver por qué falta el dato.",
        perRetailer(p, cat, params)),
      section("Precio, stock y Buy Box por ficha", "Lo que mostró cada ficha de tienda en la última lectura. Índice = precio / referencia × 100.",
        offers(p)),
      section(`Variantes y enlaces de compra (${p.variants.length})`, "Enlaces de la web oficial (Dónde comprar) y, aparte, los no oficiales.",
        p.variants.map((v) => h("div", { class: "variant" },
          h("div", { class: "variant-head" },
            h("strong", {}, v.retailModel ? `${v.retailModel} (retail)` : p.model),
            v.label && chip(v.label), v.hardwareVersion && chip(v.hardwareVersion, "muted"),
            v.sourceVariantId && h("span", { class: "muted small mono" }, `ID web ${v.sourceVariantId}`),
            v.url && extLink(v.url, "ficha ↗", "small")),
          variantLinks(v)))),
    ];
  },
};
