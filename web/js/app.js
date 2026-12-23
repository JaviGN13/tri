// TRI web platform: boot (auth → data → shell) and routing between modules.

import { h, clear, keepFocus } from "./core/dom.js";
import { dateTime, num } from "./core/format.js";
import { parseHash, buildHash, setParams } from "./core/router.js";
import { scoreboard, scoreStrip, revealDetail, pickSort } from "./core/scorecard.js";
import { initAuth, inviteToken, showLogin, showSetPassword, signOut } from "./auth.js";
import { loadCatalogue } from "./data/source.js";
import { moduleById, sectionById, DEFAULT_MODULE, SECTIONS } from "./modules/registry.js";
import { homeView, noAccess } from "./modules/home.js";
import { loadAccess, can } from "./data/access.js";
import { summaryScores, retailerScores } from "./data/scoring.js";
import { filterProducts } from "./data/model.js";
import { icon } from "./core/icons.js";
import { getLang, setLang, watch, LANGS, LANG_LABEL, translate } from "./core/i18n.js";
import { setUnreadBadge } from "./modules/alerts.js";
import { stoppedNotice } from "./core/ui.js";
import { unreadCount } from "./data/notifications.js";
import { enter, crossFade, snapshot, pageChange, glide, spotlight } from "./core/motion.js";
import { heroNetwork } from "./core/network.js";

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

const LOGO = () => h("img", { class: "brand-logo", alt: "TP-Link", width: 640, height: 241,
  src: document.documentElement.getAttribute("data-theme") === "light" ? "img/tplink-logo-light.png" : "img/tplink-logo-dark.png" });

/** Filters shared by the three scorecard views, carried when switching between them. */
const SHARED = ["q", "brand", "section", "category", "retailer", "links", "view"];

/** Small screens: opens or closes the menu (CSS hides it from the keyboard while closed). */
function toggleMenu(open = !document.body.classList.contains("nav-open")) {
  document.body.classList.toggle("nav-open", open);
  document.querySelector(".menu-btn")?.setAttribute("aria-expanded", String(open));
}

/** Sections of the main menu the user can open. */
const openSections = (cat) => SECTIONS.filter((s) => can(cat.access, s.id));

/** Data status and session: bottom of the sidebar, and of the main menu. */
const foot = (auth, cat) => [
  h("div", { class: `source ${cat.mode}` }, cat.mode === "supabase" ? "Datos en vivo" : "Copia local de datos"),
  cat.lastRun && h("div", { class: "muted small" }, "Última extracción", " ", h("br"), dateTime(cat.lastRun.finished)),
  auth.mode === "supabase" && h("button", { class: "btn small ghost", onclick: () => signOut(auth) }, icon("logout", 15), "Cerrar sesión"),
  auth.user && h("div", { class: "muted small clip" }, auth.user.email)];

/** Pages of one section, with the way back to the main menu when there is more than one section. */
function drawNav(cat, section) {
  const side = document.getElementById("side");
  if (side.dataset.section === section.id) return;
  side.dataset.section = section.id;
  let tone = 0;   // each menu icon takes the next palette colour
  side.querySelector(".side-product").textContent = section.title;
  side.querySelector(".side-nav").replaceWith(h("nav", { class: "side-nav", "aria-label": section.title }, h("span", { class: "side-glider", "aria-hidden": "true" }),
    openSections(cat).length > 1 && h("a", { class: "side-home", href: "#/" }, icon("back", 16), "Menú principal"),
    section.groups.map((g) => h("div", { class: "side-group" },
      g.label !== section.title && h("div", { class: "side-label" }, g.label),
      g.items.map((m) => h("a", { href: buildHash(m.id), class: `side-link t-${(tone++ % 5) + 1} ${m.status === "planned" ? "planned" : ""}`,
        dataset: { id: m.id, keep: g.keep || m.keep ? "1" : "" } }, h("span", { class: "ico" }, icon(m.icon || "scorecard", 16)), h("span", {}, m.title)))))));
  setUnreadBadge(cat.unread || 0);
}

/** Sidebar of the current section (its pages are drawn by drawNav), data status and session at the bottom. */
function sidebar(auth, cat) {
  return h("aside", { class: "side", id: "side", "aria-label": "Secciones", onclick: (e) => { if (e.target.closest("a")) toggleMenu(false); } },
    h("a", { class: "side-brand", href: "#/" }, LOGO(), h("span", { class: "side-product" })),
    h("nav", { class: "side-nav" }),
    h("div", { class: "side-foot" }, foot(auth, cat)));
}

const theme = () => document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";

function setTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  try { localStorage.setItem("tri.theme", t); } catch { /* session only */ }
}

/** Language and theme switches, top right on every page. */
function prefs(remount) {
  const lang = getLang();
  return h("div", { class: "prefs" },
    h("div", { class: "segmented lang", role: "group", "aria-label": "Idioma" },
      LANGS.map((l) => h("button", { class: l === lang ? "on" : "", "aria-pressed": String(l === lang),
        onclick: () => { if (l !== getLang()) { setLang(l); remount(); } } }, LANG_LABEL[l]))),
    h("button", { class: "btn icon-btn", dataset: { focusKey: "theme" }, "aria-label": theme() === "light" ? "Modo oscuro" : "Modo claro",
      title: theme() === "light" ? "Modo oscuro" : "Modo claro",
      onclick: () => crossFade(() => { setTheme(theme() === "light" ? "dark" : "light"); remount(); }) }, icon(theme() === "light" ? "moon" : "sun", 18)));
}

function shell(auth, cat, remount) {
  const main = h("main", { class: "content", id: "content", tabindex: -1 });
  const top = h("header", { class: "topbar" },
    h("button", { class: "menu-btn", "aria-label": "Menú", "aria-controls": "side", "aria-expanded": "false", onclick: () => toggleMenu() }, icon("menu", 22)),
    h("a", { class: "side-brand", href: "#/" }, LOGO()),
    prefs(remount));
  clear(root).append(h("div", { class: "layout" }, sidebar(auth, cat),
    h("div", { class: "main-col" }, top, main),
    h("div", { class: "scrim", onclick: () => toggleMenu(false) })));
  return main;
}

/**
 * Summary on top of the scorecard views: follows the current filters and retailer. Tiendas shows the whole scoreboard;
 * Productos and Categorías only a line, so their table is the first thing on the page.
 */
function summary(cat, params, set, route) {
  const products = filterProducts(cat.products, { ...params, retailer: "" });
  const retailers = params.retailer ? [params.retailer] : cat.retailers;
  const s = summaryScores(products, cat.retailers, params.retailer);
  const variants = products.flatMap((p) => p.variants);
  const without = variants.filter((v) => !v.listings.length).length;
  const short = route !== "retailers";
  // A block (or one of its indicators, or the Índice TRI) sorts the table below by it, worst first, and shows its column.
  // An indicator column only exists in the "Detalle" view, so picking one switches back to it.
  const pick = (k) => {
    set({ sort: pickSort(k, params.sort), ...(k.startsWith("m_") ? { view: "" } : {}) });
    const table = document.querySelector(".content .table-wrap");
    // With the one-line summary the table is usually in sight already: then the page stays where it is.
    const inSight = short && table && table.getBoundingClientRect().top < window.innerHeight * 0.7;
    revealDetail(table, k, document, { jump: !inSight });
  };
  if (short) {
    return scoreStrip(s, { sort: params.sort, pick,
      alert: without > 0 && { text: `Variantes sin enlaces: ${num(without)}`, href: buildHash("wtb", { links: "none" }) } });
  }
  const links = variants.flatMap((v) => v.listings).filter((l) => !params.retailer || l.retailer === params.retailer).length;
  const scope = [params.retailer || "Todas las tiendas", params.brand, params.category || params.section].filter(Boolean).join(" · ");
  const bars = retailerScores(products, cat.retailers);   // each retailer name opens its page
  const keep = Object.fromEntries(SHARED.map((k) => [k, params[k]]));
  const to = (r, p) => (r === route ? "" : buildHash(r, p));   // a card never links to the page it is on
  return scoreboard(s, { scope, bars, current: params.retailer, pick, kpis: [
    { label: "Productos", value: num(products.length), hint: `${num(variants.length)} variantes`, icon: "box", href: to("products", keep) },
    { label: "Tiendas", value: num(retailers.length), hint: params.retailer ? "filtrada" : "en seguimiento", icon: "store",
      href: params.retailer ? buildHash("retailer", { ...keep, retailer: "", name: params.retailer }) : to("retailers", { ...keep, retailer: "" }) },
    { label: "Enlaces de compra", value: num(links), hint: "de la web oficial y otros", icon: "links", href: to("wtb", keep) },
    { label: "Variantes sin enlaces", value: num(without), hint: without ? "revisar en Enlaces de compra" : "todas tienen enlace", icon: "alerts", alert: without > 0, href: without ? buildHash("wtb", { links: "none" }) : "" },
  ] });
}

let previousHash = "";   // last in-app address, so the product page can go back to the exact list and filters

// Tiendas lists every retailer: a Tienda filter there used to leave a single row ("solo veo Amazon").
// One retailer is now its own page, so the Tiendas list never keeps that filter.
const NO_RETAILER_FILTER = new Set(["retailers"]);

/** Sections whose search box looks for something else (ASIN, keywords): it is not carried to the scorecard. */
const OWN_SEARCH = new Set(["amazon", "amazon-pages", "keywords", "mkt", "mkt-actions", "mkt-displays", "mkt-dummies", "mkt-stores"]);

function render(main, cat) {
  let { route, params } = parseHash();
  if (NO_RETAILER_FILTER.has(route) && params.retailer) params = setParams({ retailer: "" });
  const sections = openSections(cat);
  const only = sections.length === 1 && sections[0];   // a single section opens directly: a menu with one button is a wasted click
  const mod = moduleById(route) || (!route && Object.keys(params).length ? moduleById(DEFAULT_MODULE) : only && moduleById(only.home));
  document.body.classList.toggle("at-home", !mod || !can(cat.access, mod.section));
  if (!mod || !can(cat.access, mod.section)) {
    toggleMenu(false);
    document.title = translate(mod ? "Sin acceso · TRI" : "Menú principal · TRI");
    clear(main).append(mod ? noAccess() : homeView(sections, cat.access, h("div", { class: "home-foot" }, foot(cat.auth, cat))));
    enter(main, mod ? "no-access" : "home", null);
    return;
  }
  drawNav(cat, sectionById(mod.section));
  const navId = mod.parent || mod.id;
  toggleMenu(false);
  document.querySelectorAll(".side-link").forEach((a) => {
    a.classList.toggle("current", a.dataset.id === navId);
    if (a.dataset.keep) a.setAttribute("href", buildHash(a.dataset.id, Object.fromEntries(SHARED
      .filter((k) => !(k === "retailer" && NO_RETAILER_FILTER.has(a.dataset.id))).map((k) => [k, k === "q" && OWN_SEARCH.has(mod.id) ? "" : params[k]]))));
  });
  glide(document.querySelector(".side-nav"));
  document.title = `${mod.title} · TRI`;
  const set = (patch) => {
    setParams({ page: "", ...patch });
    keepFocus(main, () => render(main, cat));
  };
  const head = mod.group === "scorecard" ? [h("header", { class: "page-title hero" }, heroNetwork(), h("h1", {}, mod.title), h("p", {}, mod.question)), stoppedNotice(cat, params.retailer), summary(cat, params, set, mod.id)] : [];
  const back = mod.group === "page" && previousHash && !previousHash.startsWith(`#/${mod.id}?`) ? previousHash : "";
  const before = snapshot(main);   // figures before the redraw, so a filter change animates them to the new values
  clear(main).append(...[head, mod.render({ cat, params, set, back })].flat(Infinity).filter(Boolean));
  document.title = translate(document.title);   // the tab title is outside the translated tree
  enter(main, `${mod.id}|${params.id || params.name || ""}`, before);   // entrance only when another page opens
}

const MUST_SET = "tri.mustSetPassword";

/** An invitation is not finished until there is a password: reloading that screen must not skip it. */
function pendingPassword(auth) {
  if (!auth.user) sessionStorage.removeItem(MUST_SET);
  else if (auth.mustSetPassword) sessionStorage.setItem(MUST_SET, "1");
  else auth.mustSetPassword = sessionStorage.getItem(MUST_SET) === "1";
}

async function boot() {
  window.addEventListener("hashchange", () => { if (inviteToken(location.hash)) location.reload(); });   // invitation opened in a tab with TRI
  watch(root);
  spotlight();
  loading("Cargando…");
  try {
    const auth = await initAuth();
    if (auth.mode === "supabase") {
      if (auth.invite) await showSetPassword(root, auth);   // also when somebody else is signed in on this browser
      pendingPassword(auth);
      if (!auth.user) await showLogin(root, auth);
      if (auth.mustSetPassword) await showSetPassword(root, auth);
      sessionStorage.removeItem(MUST_SET);
    }
    loading("Cargando catálogo…");
    const access = await loadAccess(auth);
    const cat = await loadCatalogue(auth, access);
    cat.auth = auth;   // the Alertas section reads and saves the signed-in user's own notification rows
    let main;
    const badge = () => {
      if (auth.mode !== "supabase" || !auth.user || !can(access, "intelligence")) return;
      unreadCount(auth.client).then((n) => { cat.unread = n; setUnreadBadge(n); }).catch((err) => console.warn("Avisos:", err.message || err));
    };
    const mount = () => { keepFocus(root, () => { main = shell(auth, cat, mount); watch(root); render(main, cat); }); badge(); };
    mount();
    cat.amazonDaily?.then(() => {   // large Amazon figures arrive after the first screen: draw it again with them
      if (parseHash().route !== "alerts") keepFocus(main, () => render(main, cat));
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && document.body.classList.contains("nav-open")) { toggleMenu(false); document.querySelector(".menu-btn")?.focus(); }
    });
    setInterval(badge, 5 * 60 * 1000);   // new notifications arrive with the hourly job
    if (!location.hash.startsWith("#/")) history.replaceState(null, "", "#/");
    window.addEventListener("hashchange", (e) => {
      previousHash = new URL(e.oldURL).hash;
      pageChange(() => { render(main, cat); window.scrollTo(0, 0); });
    });
  } catch (err) {
    fatal(err);
  }
}

boot();
