// Navigation is built from this file. The main menu (home.js) has one button per section; inside a section the sidebar
// shows only its own pages. Each user sees the sections an administrator has opened to them (data/access.js); the
// database applies the same rule to the data (supabase/web_access.sql).
// - `section` of a module: the section it belongs to. A new page needs one.
// - group "scorecard": Tiendas, Productos, Categorías (same filters, carried from one to another).
// - group "page": pages opened from a list (product page, retailer page); they keep their list lit in the sidebar.
// - planned modules: not in the menu (reachable by address).
// To add a page: create a module { id, title, icon, status, description, render(ctx) }, list it here and in SECTIONS.
import retailers from "./retailers.js";
import products from "./products.js";
import categories from "./categories.js";
import product from "./product.js";
import retailer from "./retailer.js";
import wtb from "./wtb.js";
import coverage from "./coverage.js";
import amazon from "./amazon.js";
import amazonPages from "./amazonPages.js";
import alerts from "./alerts.js";
import radar from "./radar.js";
import assortment from "./assortment.js";
import keywords from "./keywords.js";
import { marketingModules } from "./marketing.js";
import access from "./access.js";
import { plannedModules } from "./planned.js";

export const modules = [
  { ...retailers, group: "scorecard", question: "Cómo trabaja cada tienda nuestro catálogo." },
  { ...products, group: "scorecard", question: "Cómo está cada producto en las tiendas. Pulsa uno para ver su ficha completa." },
  { ...categories, group: "scorecard", question: "Qué familias de producto van mejor y cuáles necesitan trabajo." },
  { ...product, group: "page", parent: "products" },
  { ...retailer, group: "page", parent: "retailers" },
  { ...wtb, group: "rail", icon: "links" },
  { ...keywords, group: "rail" },
  { ...coverage, group: "rail", icon: "coverage" },
  { ...amazon, group: "rail", icon: "amazon", section: "amazon" },
  { ...amazonPages, group: "rail", icon: "shelf", section: "amazon" },
  { ...radar, group: "radar" },
  { ...assortment, group: "radar" },
  { ...alerts, group: "notify" },
  ...marketingModules.map((m) => ({ ...m, group: "marketing", section: "marketing" })),
  { ...access, group: "admin", section: "admin" },
  ...plannedModules,
].map((m) => ({ section: "intelligence", ...m }));

const SCORE_ICONS = { retailers: "store", products: "box", categories: "grid" };

const pages = (...ids) => ids.map((id) => modules.find((m) => m.id === id));
const scorecard = pages("retailers", "products", "categories").map((m) => ({ ...m, icon: SCORE_ICONS[m.id] }));

/**
 * The main menu, in order. `home` = page that opens with the button; `groups` = its sidebar. `keep` = the links carry
 * the current filters. Planned pages (Stock, Promociones, Analytics) stay reachable by address but are not in the menu:
 * stock and promo prices already show in the scorecard, and empty pages only added noise.
 */
export const SECTIONS = [
  { id: "intelligence", title: "Retail Intelligence", icon: "scorecard", tone: 1, home: "retailers",
    description: "Precio, stock, contenido y enlaces de nuestro catálogo en cada tienda online.",
    groups: [
      { label: "Scorecard", keep: true, items: scorecard },
      { label: "Seguimiento", items: [...pages("radar", "assortment").map((m) => ({ ...m, keep: true })), ...pages("alerts")] },
      { label: "Datos", items: pages("wtb", "keywords", "coverage") },
    ] },
  { id: "amazon", title: "Amazon", icon: "amazon", tone: 2, home: "amazon",
    description: "Ventas, tráfico, stock y margen de las cuentas Vendor, y las fichas de Amazon.es.",
    groups: [{ label: "Amazon", items: pages("amazon", "amazon-pages") }] },
  { id: "marketing", title: "Retail Marketing", icon: "display", tone: 3, home: "mkt",
    description: "Acciones, displays, dummies y tiendas físicas.",
    groups: [{ label: "Retail Marketing", items: modules.filter((m) => m.section === "marketing") }] },
  { id: "admin", title: "Accesos", icon: "key", tone: 4, home: "access",
    description: "Quién entra en cada sección y qué puede cambiar.",
    groups: [{ label: "Administración", items: pages("access") }] },
];

/** Page for a scorecard address without a page name, e.g. an old bookmark "#/?brand=Tapo". */
export const DEFAULT_MODULE = "retailers";
export const moduleById = (id) => modules.find((m) => m.id === id);
export const sectionById = (id) => SECTIONS.find((s) => s.id === id);
