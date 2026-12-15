// TRI web platform: boot (auth → data → shell) and routing between modules.

import { h, clear } from "./core/dom.js";
import { dateTime, num } from "./core/format.js";
import { parseHash, buildHash, setParams } from "./core/router.js";
import { blockCards } from "./core/scorecard.js";
import { initAuth, showLogin, showSetPassword, signOut } from "./auth.js";
import { loadCatalogue } from "./data/source.js";
import { modules, moduleById, DEFAULT_MODULE, RAIL } from "./modules/registry.js";
import { summaryScores } from "./data/scoring.js";
import { filterProducts } from "./data/model.js";
import { icon } from "./core/icons.js";

const root = document.getElementById("app");

function loading(text) {
  clear(root).append(h("div", { class: "loading" }, h("div", { class: "spinner" }), h("p", {}, text)));
}

function fatal(err) {
  console.error(err);
  clear(root).append(h("div", { class: "loading" },
    h("h1", {}, "No se pudieron cargar los datos"),
    h("p", { class: "notice error" }, err.message || String(err)),
    h("button", { class: "btn", onclick: () => location.reload() }, "Reintentar")));
}

const LOGO = () => h("img", { class: "brand-logo", src: "img/tplink-logo-dark.png", alt: "TP-Link", width: 640, height: 241 });

/** Narrow left rail: one icon per section, name on hover. */
function rail(auth, cat) {
  return h("nav", { class: "rail", "aria-label": "Secciones" },
    h("a", { class: "rail-logo", href: "#/", title: "TRI · TP-Link Retail Intelligence" },
      h("img", { src: "img/tplink-symbol.png", alt: "TRI", width: 28, height: 28 })),
    h("div", { class: "rail-items" }, RAIL.map((r) => h("a", {
      href: buildHash(r.id), class: `rail-btn ${r.planned ? "planned" : ""}`, dataset: { id: r.id },
      "aria-label": r.title + (r.planned ? " (próximamente)" : ""),
    }, icon(r.icon), h("span", { class: "rail-tip" }, r.title, r.planned ? " · próximamente" : "")))),
    h("div", { class: "rail-foot" },
      h("span", { class: `rail-dot ${cat.mode}`, title: cat.mode === "supabase" ? "Datos en vivo" : "Copia local de datos" }),
      auth.mode === "supabase" && h("button", { class: "rail-btn", "aria-label": "Cerrar sesión", onclick: () => signOut(auth) },
        icon("logout"), h("span", { class: "rail-tip" }, `Cerrar sesión${auth.user ? " · " + auth.user.email : ""}`))));
}

function shell(auth, cat) {
  const main = h("main", { class: "content", id: "content", tabindex: -1 });
  const top = h("header", { class: "appbar" },
    h("a", { class: "brand-mark", href: "#/" }, LOGO(), h("span", { class: "brand-sub" }, "Retail Intelligence")),
    h("div", { class: "appbar-meta muted small" },
      h("span", { class: `source ${cat.mode}` }, cat.mode === "supabase" ? "Datos en vivo" : "Copia local"),
      h("span", {}, "Última extracción: ", cat.lastRun ? dateTime(cat.lastRun.finished) : "—")));
  clear(root).append(h("div", { class: "layout" }, rail(auth, cat), h("div", { class: "main-col" }, top, main)));
  return main;
}

/** Block cards on top of the scorecard: follow the current filters and retailer. */
function summary(cat, params) {
  const products = filterProducts(cat.products, { ...params, retailer: "" });
  const retailers = params.retailer ? [params.retailer] : cat.retailers;
  const s = summaryScores(products, cat.retailers, params.retailer);
  const without = products.flatMap((p) => p.variants).filter((v) => !v.listings.length).length;
  const scope = [params.retailer || "Todas las tiendas", params.brand, params.category || params.section].filter(Boolean).join(" · ");
  return blockCards(s, { scope, extra: [
    ["productos", num(products.length)], ["tiendas", num(retailers.length)],
    ["variantes sin enlaces", num(without), without ? "alert" : ""],
  ] });
}

const TAB_ICONS = { retailers: "store", products: "box", categories: "grid" };

function tabs(mod, params) {
  const keep = { ...params, page: "", sort: "" };
  return h("nav", { class: "tabs", "aria-label": "Ver por" },
    modules.filter((m) => m.group === "scorecard").map((m) => h("a", {
      href: buildHash(m.id, keep), class: `tab ${m.id === mod.id ? "on" : ""}`, "aria-current": m.id === mod.id ? "page" : null,
    }, icon(TAB_ICONS[m.id] || "scorecard", 16), m.tab)));
}

let previousHash = "";   // last in-app address, so the product page can go back to the exact list and filters

function render(main, cat, focus) {
  const { route, params } = parseHash();
  const mod = moduleById(route) || moduleById(DEFAULT_MODULE);
  const railItem = RAIL.find((r) => r.match(mod));
  document.querySelectorAll(".rail-btn[data-id]").forEach((a) => a.classList.toggle("current", a.dataset.id === railItem?.id));
  document.title = `${mod.title} · TRI`;
  const set = (patch, opts = {}) => {
    setParams({ page: "", ...patch });
    render(main, cat, opts.keepFocus);
  };
  const head = mod.group === "scorecard" ? [summary(cat, params), tabs(mod, params)] : [];
  const back = mod.group === "page" && previousHash && !previousHash.startsWith("#/product?") ? previousHash : "";
  clear(main).append(...[head, mod.render({ cat, params, set, back })].flat(Infinity).filter(Boolean));
  if (focus) {
    const el = main.querySelector(`[data-focus-key="${focus}"]`);
    if (el) { el.focus(); el.setSelectionRange?.(el.value.length, el.value.length); }
  }
}

async function boot() {
  loading("Cargando…");
  try {
    const auth = await initAuth();
    if (auth.mode === "supabase") {
      if (!auth.user) await showLogin(root, auth);
      if (auth.mustSetPassword) await showSetPassword(root, auth);
    }
    loading("Cargando catálogo…");
    const cat = await loadCatalogue(auth);
    const main = shell(auth, cat);
    if (!location.hash.startsWith("#/")) history.replaceState(null, "", "#/");
    window.addEventListener("hashchange", (e) => {
      previousHash = new URL(e.oldURL).hash;
      render(main, cat);
      window.scrollTo(0, 0);
    });
    render(main, cat);
  } catch (err) {
    fatal(err);
  }
}

boot();
