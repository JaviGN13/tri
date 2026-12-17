// Navigation is built from this list: a labelled sidebar in three groups.
// - group "scorecard": Tiendas, Productos, Categorías (same filters, carried from one to another).
// - group "rail": data sections (links, coverage, Amazon).
// - group "radar": Opportunity Radar (risks, opportunities, insights from rules).
// - group "notify": Alertas (notifications inbox and preferences).
// - planned modules: listed under "Próximamente".
// - group "page": pages opened from a list (product page); they keep "Productos" lit in the sidebar.
// To add a section: create a module { id, title, icon, status, description, render(ctx) } and list it here.
import retailers from "./retailers.js";
import products from "./products.js";
import categories from "./categories.js";
import product from "./product.js";
import wtb from "./wtb.js";
import coverage from "./coverage.js";
import amazon from "./amazon.js";
import amazonPages from "./amazonPages.js";
import alerts from "./alerts.js";
import radar from "./radar.js";
import keywords from "./keywords.js";
import { plannedModules } from "./planned.js";

export const modules = [
  { ...retailers, group: "scorecard", question: "Cómo trabaja cada tienda nuestro catálogo." },
  { ...products, group: "scorecard", question: "Cómo está cada producto en las tiendas. Pulsa uno para ver su ficha completa." },
  { ...categories, group: "scorecard", question: "Qué familias de producto van mejor y cuáles necesitan trabajo." },
  { ...product, group: "page", parent: "products" },
  { ...wtb, group: "rail", icon: "links" },
  { ...keywords, group: "rail" },
  { ...coverage, group: "rail", icon: "coverage" },
  { ...amazon, group: "rail", icon: "amazon" },
  { ...amazonPages, group: "rail", icon: "shelf" },
  { ...radar, group: "radar" },
  { ...alerts, group: "notify" },
  ...plannedModules,
];

const SCORE_ICONS = { retailers: "store", products: "box", categories: "grid" };

/** Sidebar groups. `keep` = the scorecard links carry the current filters. */
export const NAV = [
  { label: "Radar", keep: true, items: modules.filter((m) => m.group === "radar") },
  { label: "Scorecard", keep: true, items: modules.filter((m) => m.group === "scorecard").map((m) => ({ ...m, icon: SCORE_ICONS[m.id] })) },
  { label: "Datos", items: modules.filter((m) => m.group === "rail" && m.status !== "planned") },
  { label: "Avisos", items: modules.filter((m) => m.group === "notify") },
  { label: "Próximamente", items: modules.filter((m) => m.status === "planned") },
];

export const DEFAULT_MODULE = "retailers";
export const moduleById = (id) => modules.find((m) => m.id === id);
