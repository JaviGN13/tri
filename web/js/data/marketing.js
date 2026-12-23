// Retail Marketing: actions, display roll-outs, product dummies and physical stores. Rows are those of the tables
// `marketing_*` (tri/db/models.py), shared by the team. Everything here is pure except loadMarketing and applyOps:
// each change is planned as a list of operations [{ table, rows }], and each operation is one request, so it is saved
// whole or not at all. Nothing is deleted: a removed row is saved with active = false.

import { fold } from "../core/format.js";

export const TABLES = {
  stores: "marketing_stores", models: "marketing_models", projects: "marketing_projects",
  displays: "marketing_displays", dummies: "marketing_dummies", actions: "marketing_actions", movements: "marketing_movements",
};
export const KINDS = Object.keys(TABLES);   // parents first: a restored copy is saved in this order

/** Retailers with physical activity (J, 2026-12-23), in this order; others appear after them when they have data. */
export const ACCOUNTS = ["MediaMarkt", "El Corte Inglés", "PcComponentes", "FNAC", "Carrefour", "Alcampo", "Leroy Merlin"];
export const BRANDS = ["TP-Link", "Tapo", "Mercusys"];

// Codes stored in the database → label on screen. `tone` is a CSS class: mk-<tone>.
export const DISPLAY_STATUS = { installed: "Instalado", sent: "Enviado", production: "En producción", pending: "Pendiente", incident: "Incidencia" };
export const DUMMY_STATUS = { ok: "Correcto", transit: "En camino", damaged: "Dañado", lost: "Perdido" };
export const ACTION_STATUS = { idea: "Idea", planned: "Planificada", running: "En marcha", done: "Terminada", cancelled: "Cancelada" };
export const PHASES = { design: "Diseño", budget: "Presupuesto", production: "Producción", rollout: "Implantación", closed: "Cerrado" };
export const ACTION_TYPES = {
  trade: "Trade marketing", retail_media: "Retail media", in_store: "Exposición en tienda", training: "Formación", content: "Contenido online",
  promo: "Promoción", leaflet: "Folleto o newsletter", event: "Evento", other: "Otra",
};
export const FREQUENCY = { none: "Sin visita GPV", monthly: "Mensual", bimonthly: "Bimestral", quarterly: "Trimestral" };
const FREQUENCY_DAYS = { none: 0, monthly: 31, bimonthly: 62, quarterly: 92 };

// ---------- Dates (local calendar days as "2026-12-23") ----------

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => iso(new Date());
export const addDays = (day, n) => { const [y, m, d] = day.split("-").map(Number); return iso(new Date(y, m - 1, d + n)); };
export const dayText = (day) => (day ? day.split("-").reverse().join("/") : "");

// ---------- Rows ----------

export const emptyMarketing = () => Object.fromEntries(KINDS.map((k) => [k, []]));
export const newId = () => crypto.randomUUID();
const byId = (rows, id) => rows.find((r) => r.id === id);
export const sum = (rows, f = (r) => r.units) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);
export const compare = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true });
export const words = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const storeOf = (m, id) => byId(m.stores, id);
export const projectOf = (m, id) => byId(m.projects, id);
export const modelOf = (m, id) => byId(m.models, id);
export const placeName = (m, storeId) => (storeId ? storeOf(m, storeId)?.name || "Tienda eliminada" : "Almacén");

export function accounts(m) {
  const extra = [...new Set([...m.stores, ...m.actions].map((r) => r.retailer))].filter((r) => r && !ACCOUNTS.includes(r));
  return [...ACCOUNTS, ...extra.sort(compare)];
}
/** Name used in TRI for a retailer written in any way ("PC Componentes", "mediamarkt"). */
export function accountName(m, text) {
  const key = (s) => words(s).replace(/ /g, "");
  return accounts(m).find((a) => key(a) === key(text)) || String(text ?? "").trim();
}

// ---------- Models: «Tapo C260» and «C260» are the same one, and packs are counted in loose units ----------

const PACK = /[\s_(-]*(\d+)[\s-]*pack\b\)?/i;
export const packUnits = (text) => Math.max(1, Number(PACK.exec(text ?? "")?.[1] || 1));
export const withoutPack = (text) => String(text ?? "").replace(/[\s_]*dummy sample.*$/i, "").replace(PACK, "").trim();
export const modelKey = (text) => words(withoutPack(text)).replace(/^(tp link|tapo|mercusys) /, "");
export const findModel = (m, text) => m.models.find((x) => modelKey(x.model) === modelKey(text));

const productIndex = new WeakMap();
/** Product Master entry of a dummy model, also through its retail TC name; undefined when there is none. */
export function productOf(cat, model) {
  if (!productIndex.has(cat.products)) {
    const index = new Map();
    for (const p of cat.products) for (const name of p.aliases) index.set(modelKey(name), p);
    for (const p of cat.products) index.set(modelKey(p.model), p);
    productIndex.set(cat.products, index);
  }
  return productIndex.get(cat.products).get(modelKey(model));
}

// ---------- What needs attention ----------

export const isLate = (d, now) => !!d.planned_date && d.planned_date < now && d.status !== "installed";
export const isSoon = (d, now) => !!d.planned_date && d.planned_date >= now && d.planned_date <= addDays(now, 7) && d.status !== "installed";
export const noPhoto = (d) => d.status === "installed" && !d.photo;
export const toReplace = (d) => d.status === "damaged" || d.status === "lost";
export function visitDue(s, now) {
  const days = FREQUENCY_DAYS[s.visit_frequency] || 0;
  return days > 0 && (!s.last_visit || addDays(s.last_visit, days) < now);
}
const open = (a) => a.status !== "done" && a.status !== "cancelled";
export const actionOverdue = (a, now) => open(a) && !!a.end_date && a.end_date < now;
export const actionStep = (a, now) => open(a) && !!a.next_step_date && a.next_step_date <= addDays(now, 7);
export const actionStart = (a, now) => ["idea", "planned"].includes(a.status) && !!a.start_date && a.start_date <= addDays(now, 7) && !actionOverdue(a, now);
export const actionNoResult = (a) => a.status === "done" && !a.result;

/** Models that the store's retailer shows and that have no unit in good condition there. Only once it has been counted. */
export function missingModels(m, store) {
  if (!store.last_inventory) return [];
  const have = new Set(m.dummies.filter((d) => d.store_id === store.id && d.status === "ok" && d.units > 0).map((d) => d.model_id));
  return m.models.filter((x) => x.retailers.includes(store.retailer) && !have.has(x.id));
}

/** «Qué atender»: [{ tone, n, text, detail, route, params }], most urgent first. */
export function attention(m, now = today()) {
  const out = [];
  const add = (tone, n, text, detail, route, params) => { if (n) out.push({ tone, n, text, detail, route, params }); };
  for (const p of m.projects.filter((x) => x.phase !== "closed")) {
    const ds = m.displays.filter((d) => d.project_id === p.id);
    const go = (e) => ["mkt-displays", { project: p.id, state: e }];
    add("bad", ds.filter((d) => d.status === "incident").length, "Displays con incidencia", p.name, ...go("incident"));
    add("bad", ds.filter((d) => isLate(d, now)).length, "Displays con la fecha pasada", p.name, ...go("late"));
    add("warn", ds.filter((d) => isSoon(d, now)).length, "Instalaciones en los próximos 7 días", p.name, ...go("soon"));
    add("warn", ds.filter(noPhoto).length, "Instalados sin foto", p.name, ...go("nophoto"));
    if (p.target_date && p.target_date < now) add("bad", 1, "Proyecto fuera de fecha", `${p.name} · ${dayText(p.target_date)}`, ...go(""));
  }
  add("bad", sum(m.dummies.filter(toReplace)), "Dummies dañados o perdidos", "Por reponer", "mkt-dummies", { state: "replace" });
  for (const r of accounts(m)) {
    const ss = m.stores.filter((s) => s.retailer === r);
    add("bad", ss.filter((s) => s.incident).length, "Tiendas con incidencia abierta", r, "mkt-stores", { account: r, state: "incident" });
    add("warn", ss.filter((s) => visitDue(s, now)).length, "Visitas de GPV vencidas", r, "mkt-stores", { account: r, state: "visit" });
  }
  const acts = (f) => m.actions.filter((a) => f(a, now)).length;
  add("bad", acts(actionOverdue), "Acciones con la fecha de fin pasada", "Ciérralas o cambia la fecha", "mkt-actions", { state: "overdue" });
  add("warn", acts(actionStep), "Próximos pasos vencidos o de esta semana", "Acciones", "mkt-actions", { state: "step" });
  add("warn", acts(actionStart), "Acciones que ya deberían arrancar o empiezan esta semana", "Siguen sin estar en marcha", "mkt-actions", { state: "start" });
  add("warn", acts(actionNoResult), "Acciones terminadas sin resultado", "Acciones", "mkt-actions", { state: "noresult" });
  return out.sort((a, b) => (a.tone > b.tone) - (a.tone < b.tone) || b.n - a.n);
}

// ---------- Filters ----------

const hit = (q, ...fields) => { const text = words(fields.join(" ")); return words(q).split(" ").every((w) => text.includes(w)); };

export function filterActions(m, { q = "", account = "", type = "", state = "" }, now = today()) {
  const special = { overdue: actionOverdue, step: actionStep, start: actionStart, noresult: actionNoResult }[state];
  return m.actions.filter((a) => (!account || a.retailer === account) && (!type || a.type === type)
    && (!state || (special ? special(a, now) : a.status === state)) && hit(q, a.name, a.retailer, a.products, a.next_step, a.notes, a.owner))
    .sort((a, b) => compare(a.retailer, b.retailer) || compare(a.start_date || "9", b.start_date || "9") || compare(a.name, b.name));
}

export function filterDisplays(m, { q = "", account = "", project = "", state = "" }, now = today()) {
  const special = { late: isLate, soon: isSoon, nophoto: noPhoto }[state];
  return m.displays.map((d) => ({ d, s: storeOf(m, d.store_id) || {}, p: projectOf(m, d.project_id) || {} }))
    .filter(({ d, s, p }) => (!project || d.project_id === project) && (!account || s.retailer === account)
      && (!state || (special ? special(d, now) : d.status === state)) && hit(q, s.name, s.city, s.retailer, p.name, d.notes))
    .sort((a, b) => compare(a.p.name, b.p.name) || compare(a.s.retailer, b.s.retailer) || compare(a.s.name, b.s.name)).map((x) => x.d);
}

/** `place` = "" (anywhere), "warehouse" or a retailer. */
const inPlace = (m, d, place) => !place || (place === "warehouse" ? !d.store_id : storeOf(m, d.store_id)?.retailer === place);

export function filterDummies(m, { q = "", account = "", state = "" }) {
  return m.dummies.map((d) => ({ d, x: modelOf(m, d.model_id) || {} }))
    .filter(({ d, x }) => inPlace(m, d, account) && (!state || (state === "replace" ? toReplace(d) : d.status === state))
      && hit(q, x.model, x.category, x.brand, placeName(m, d.store_id), storeOf(m, d.store_id)?.retailer, d.notes))
    .sort((a, b) => compare(a.x.model, b.x.model) || compare(placeName(m, a.d.store_id), placeName(m, b.d.store_id))).map((x) => x.d);
}

/** One row per model with its units: total, warehouse, stores, on the way and to replace. */
export function modelStock(m, { q = "", account = "" } = {}) {
  const retailer = account && account !== "warehouse" ? account : "";
  return m.models.map((model) => {
    const ds = m.dummies.filter((d) => d.model_id === model.id && inPlace(m, d, account));
    return { model, lines: ds.length, total: sum(ds), warehouse: sum(ds.filter((d) => !d.store_id && d.status === "ok")), stores: sum(ds.filter((d) => d.store_id && d.status === "ok")),
      transit: sum(ds.filter((d) => d.status === "transit")), replace: sum(ds.filter(toReplace)) };
  }).filter((r) => (r.lines || !account || (retailer && r.model.retailers.includes(retailer))) && hit(q, r.model.model, r.model.category, r.model.brand))
    .sort((a, b) => compare(a.model.brand, b.model.brand) || compare(a.model.category, b.model.category) || compare(a.model.model, b.model.model));
}

export function filterStores(m, { q = "", account = "", state = "" }, now = today()) {
  const special = { incident: (s) => s.incident, visit: (s) => visitDue(s, now), nodisplay: (s) => !m.displays.some((d) => d.store_id === s.id),
    nocount: (s) => !s.last_inventory, missing: (s) => missingModels(m, s).length }[state];
  return m.stores.filter((s) => (!account || s.retailer === account) && (!special || special(s)) && hit(q, s.name, s.retailer, s.city, s.code, s.display_group))
    .sort((a, b) => compare(a.retailer, b.retailer) || compare(a.name, b.name));
}

// ---------- Planned changes. Each returns { ops } or { error } ----------

const COLUMNS = {
  stores: ["retailer", "name", "city", "code", "display_group", "visit_frequency", "last_visit", "last_inventory", "incident", "notes"],
  models: ["model", "brand", "category", "retailers"],
  projects: ["name", "brand", "phase", "target_date", "supplier", "owner", "notes"],
  displays: ["project_id", "store_id", "status", "planned_date", "installed_date", "photo", "photo_url", "notes"],
  dummies: ["model_id", "store_id", "units", "status", "moved_on", "notes"],
  movements: ["model_id", "units", "recipient", "moved_on", "notes"],
  actions: ["name", "retailer", "type", "brand", "status", "owner", "start_date", "end_date", "products", "url", "next_step", "next_step_date", "result", "notes"],
};
const DEFAULTS = {
  stores: { visit_frequency: "none" }, models: { retailers: [] }, projects: { phase: "design" }, displays: { status: "pending", photo: false },
  dummies: { status: "ok" }, actions: { status: "idea" }, movements: {},
};
/** A whole row ready to save: known columns only, empty text as null. */
export function fullRow(kind, row) {
  const out = { id: row.id || newId(), active: row.active !== false };
  for (const c of COLUMNS[kind]) {
    const v = typeof row[c] === "string" ? row[c].trim() : row[c];
    out[c] = v === "" || v === undefined || v === null ? DEFAULTS[kind][c] ?? null : v;
  }
  return out;
}
const op = (table, rows) => ({ table, rows: rows.map((r) => fullRow(table, r)) });
const same = (a, b) => words(a) === words(b);
const isHttps = (url) => !url || /^https:\/\/\S+$/i.test(url);

/** Create or change one row from its form. Dummies have their own function (planUnits). */
export function planSave(m, kind, values, now = today()) {
  const old = values.id ? byId(m[kind], values.id) : null;
  const row = { ...old, ...values, id: values.id || newId() };
  const others = m[kind].filter((r) => r.id !== row.id);
  const text = (k) => String(row[k] ?? "").trim();
  if (kind === "stores") {
    if (!text("retailer") || !text("name")) return { error: "Faltan la cuenta y el nombre de la tienda." };
    row.retailer = accountName(m, row.retailer);
    if (others.some((s) => same(s.retailer, row.retailer) && same(s.name, row.name))) return { error: "Ya existe esa tienda en la cuenta." };
  } else if (kind === "projects") {
    if (!text("name")) return { error: "Falta el nombre del proyecto." };
    if (others.some((p) => same(p.name, row.name))) return { error: "Ya hay un proyecto con ese nombre." };
  } else if (kind === "models") {
    row.model = withoutPack(row.model);
    if (!row.model) return { error: "Falta el modelo." };
    if (others.some((x) => modelKey(x.model) === modelKey(row.model))) return { error: "Ese modelo ya está en la lista." };
  } else if (kind === "displays") {
    if (!row.project_id || !row.store_id) return { error: "Faltan el proyecto y la tienda." };
    if (others.some((d) => d.project_id === row.project_id && d.store_id === row.store_id)) return { error: "Esa tienda ya está en el proyecto." };
    if (!isHttps(text("photo_url"))) return { error: "El enlace a la foto tiene que empezar por https://" };
    if (row.status === "installed" && !row.installed_date) row.installed_date = now;
    if (text("photo_url")) row.photo = true;
  } else if (kind === "actions") {
    if (!text("name") || !text("retailer")) return { error: "Faltan el nombre de la acción y la cuenta." };
    row.retailer = accountName(m, row.retailer);
    if (!isHttps(text("url"))) return { error: "El enlace tiene que empezar por https://" };
    if (row.start_date && row.end_date && row.end_date < row.start_date) return { error: "La fecha de fin es anterior al inicio." };
  }
  return { ops: [op(kind, [row])], id: row.id };
}

/** Same status for one or several displays; the installation date is filled in when they become installed. */
export function planDisplayStatus(m, ids, status, now = today()) {
  const rows = m.displays.filter((d) => ids.includes(d.id) && d.status !== status)
    .map((d) => ({ ...d, status, installed_date: status === "installed" ? d.installed_date || now : d.installed_date }));
  return { ops: rows.length ? [op("displays", rows)] : [] };
}

export function planAssign(m, projectId, storeIds, plannedDate) {
  const taken = new Set(m.displays.filter((d) => d.project_id === projectId).map((d) => d.store_id));
  const rows = storeIds.filter((s) => !taken.has(s)).map((s) => ({ project_id: projectId, store_id: s, planned_date: plannedDate }));
  return rows.length ? { ops: [op("displays", rows)] } : { error: "Marca al menos una tienda." };
}

/** Working copy of the dummy lines: one line per model, place and status. Collects what changed in a single operation. */
function dummyLines(m) {
  const lines = m.dummies.map((d) => ({ ...d }));
  const changed = new Set();
  const at = (modelId, storeId, status) => lines.filter((d) => d.active !== false && d.model_id === modelId && (d.store_id || null) === (storeId || null) && d.status === status);
  const touch = (d) => { changed.add(d); return d; };
  return {
    at,
    add(modelId, storeId, status, units, date, notes) {
      let d = at(modelId, storeId, status)[0];
      if (!d) { d = { id: newId(), model_id: modelId, store_id: storeId || null, status, units: 0 }; lines.push(d); }
      Object.assign(touch(d), { units: d.units + units, moved_on: date || d.moved_on || null, notes: notes || d.notes || null });
    },
    /** Exact count: extra lines of the same model, place and status are merged into the first one. */
    set(modelId, storeId, status, units, date) {
      const [first, ...rest] = at(modelId, storeId, status);
      for (const d of rest) Object.assign(touch(d), { active: false });
      if (units > 0 && !first) this.add(modelId, storeId, status, units, date);
      else if (first) Object.assign(touch(first), units > 0 ? { units, moved_on: date } : { active: false });
    },
    take(id, units) {
      const d = touch(lines.find((x) => x.id === id));
      if (units >= d.units) d.active = false; else d.units -= units;
    },
    /** Takes good units out of a place; the caller has checked there are enough. */
    drain(modelId, storeId, units) {
      for (const d of at(modelId, storeId, "ok")) { const n = Math.min(units, d.units); if (n > 0) this.take(d.id, n); units -= n; }
    },
    // Lines that leave go first: the database checks "one line per model, place and status" row by row.
    ops: () => (changed.size ? [op("dummies", [...changed].sort((a, b) => (a.active !== false) - (b.active !== false)))] : []),
  };
}

const wholeUnits = (n) => Number.isInteger(n) && n > 0;

/** Add units of a model somewhere, or change a line. A new model name creates the model. `values.model` is free text. */
export function planUnits(m, values, now = today()) {
  const units = Number(values.units) * packUnits(values.model);
  if (!withoutPack(values.model)) return { error: "Falta el modelo." };
  if (!wholeUnits(units)) return { error: "Las unidades tienen que ser un número entero mayor que cero." };
  const ops = [];
  let model = findModel(m, values.model);
  if (!model) {
    model = fullRow("models", { model: withoutPack(values.model), brand: values.brand });
    ops.push({ table: "models", rows: [model] });
  }
  const lines = dummyLines(m);
  if (values.id) {
    const old = byId(m.dummies, values.id);
    if (!old) return { error: "Esa línea ya no existe. Vuelve a intentarlo con los datos actuales." };
    const moved = old.model_id !== model.id || (old.store_id || "") !== (values.store_id || "") || old.status !== values.status;
    if (!moved) return { ops: [op("dummies", [{ ...old, units, moved_on: values.moved_on, notes: values.notes }])] };
    lines.take(old.id, old.units);
  }
  lines.add(model.id, values.store_id, values.status || "ok", units, values.moved_on || now, values.notes);
  if (!values.id && !m.noMovements) ops.push(movement({ model_id: model.id, units, recipient: values.store_id ? storeLabel(storeOf(m, values.store_id)) : null, moved_on: values.moved_on || now, notes: values.notes }));
  return { ops: [...ops, ...lines.ops()] };
}

// ---------- Units that come in and go out of the warehouse ----------

export const storeLabel = (s) => (s ? [s.retailer, s.name, s.city].filter(Boolean).join(" · ") : "");
/** The note of the movement is saved before the stock, and taken back if the stock cannot be saved (applyOps). */
const movement = (row) => ({ ...op("movements", [row]), takeBack: true });
export const inWarehouse = (m, modelId) => sum(m.dummies.filter((d) => d.model_id === modelId && !d.store_id && d.status === "ok"));

/** Suggestions for "who are they for": stores, accounts and whoever has received units before. */
export function recipients(m) {
  const known = [...m.stores.map(storeLabel).sort(compare), ...accounts(m)];
  return [...known, ...[...new Set(m.movements.filter((x) => x.units < 0).map((x) => x.recipient))].filter((r) => r && !known.includes(r)).sort(compare)];
}

/**
 * Adds units to the warehouse (`out` false) or takes them out for somebody. When that is one of our stores the units are
 * now there; anybody else keeps them and they leave the stock. `undo(m)` plans the opposite on the data of that moment.
 */
export function planStock(m, { model_id, out, units, recipient, moved_on, notes }, now = today()) {
  if (!byId(m.models, model_id)) return { error: "Esa línea ya no existe. Vuelve a intentarlo con los datos actuales." };
  if (!wholeUnits(units)) return { error: "Las unidades tienen que ser un número entero mayor que cero." };
  const who = String(recipient ?? "").trim(), date = moved_on || now, store = out && m.stores.find((s) => same(storeLabel(s), who));
  const lines = dummyLines(m), row = fullRow("movements", { model_id, units: out ? -units : units, recipient: out ? (store ? storeLabel(store) : who) : null, moved_on: date, notes });
  if (out) {
    if (!who) return { error: "Indica a quién se destinan." };
    const have = inWarehouse(m, model_id);
    if (units > have) return { error: `En almacén hay ${have} unidades.` };
    lines.drain(model_id, null, units);
    if (store) lines.add(model_id, store.id, "ok", units, date);
  } else lines.add(model_id, null, "ok", units, date);
  const undo = (then) => {
    const back = dummyLines(then), from = out ? store?.id : null;
    if ((!out || store) && sum(back.at(model_id, from, "ok")) < units) return { error: "Las unidades ya se han movido: corrígelo a mano." };
    if (!out || store) back.drain(model_id, from, units);
    if (out) back.add(model_id, null, "ok", units, date);
    return { ops: [...back.ops(), op("movements", [{ ...row, active: false }])] };
  };
  return { ops: [movement(row), ...lines.ops()], undo };
}

export function filterMovements(m, { q = "" }) {
  return m.movements.filter((x) => hit(q, modelOf(m, x.model_id)?.model, x.recipient, x.notes))
    .sort((a, b) => compare(b.moved_on, a.moved_on) || compare(b.created_at, a.created_at));
}

export function planMove(m, id, { units, store_id, status, moved_on }) {
  const d = byId(m.dummies, id);
  if (!d) return { error: "Esa línea ya no existe. Vuelve a intentarlo con los datos actuales." };
  if (!wholeUnits(units) || units > d.units) return { error: `Indica entre 1 y ${d.units} unidades.` };
  if ((store_id || "") === (d.store_id || "") && status === d.status) return { error: "Cambia el destino o el estado." };
  const lines = dummyLines(m);
  lines.take(id, units);
  lines.add(d.model_id, store_id, status, units, moved_on, d.notes);
  return { ops: lines.ops() };
}

/** Models to count in a place: those its retailer shows plus whatever is recorded there. All of them in the warehouse. */
export function inventoryModels(m, storeId) {
  const retailer = storeOf(m, storeId)?.retailer;
  const there = new Set(m.dummies.filter((d) => (d.store_id || "") === (storeId || "")).map((d) => d.model_id));
  return m.models.filter((x) => !storeId || x.retailers.includes(retailer) || there.has(x.id))
    .sort((a, b) => compare(a.brand, b.brand) || compare(a.category, b.category) || compare(a.model, b.model));
}

/** `counts` = [{ model_id, status, units }]; what is not in it stays as it was. */
export function planInventory(m, storeId, date, counts) {
  if (!counts.length) return { error: "Escribe al menos una cantidad." };
  if (counts.some((c) => !Number.isInteger(c.units) || c.units < 0)) return { error: "Las cantidades tienen que ser números enteros, de 0 en adelante." };
  const lines = dummyLines(m);
  for (const c of counts) lines.set(c.model_id, storeId, c.status, c.units, date);
  const store = storeOf(m, storeId);
  return { ops: [...lines.ops(), ...(store ? [op("stores", [{ ...store, last_inventory: date }])] : [])] };
}

/** Removes a row (and the displays of a project). `undo` puts everything back. */
export function planRemove(m, kind, id) {
  const row = byId(m[kind], id);
  const count = (k, f) => m[k].filter(f).length;
  if (kind === "stores" && (count("displays", (d) => d.store_id === id) || count("dummies", (d) => d.store_id === id))) {
    return { error: "No se puede eliminar: la tienda tiene displays o dummies. Muévelos o elimínalos antes." };
  }
  if (kind === "models" && count("dummies", (d) => d.model_id === id)) return { error: "No se puede eliminar: hay unidades de este modelo." };
  const children = kind === "projects" ? m.displays.filter((d) => d.project_id === id) : [];
  const off = (r) => ({ ...r, active: false });
  return { children: children.length,
    ops: [...(children.length ? [op("displays", children.map(off))] : []), op(kind, [off(row)])],
    undo: [op(kind, [row]), ...(children.length ? [op("displays", children)] : [])] };
}

// ---------- Copy of the data (JSON) ----------

export const COPY_FORMAT = "tri-retail-marketing";
export const dataCopy = (m, now = new Date().toISOString()) => ({ format: COPY_FORMAT, version: 1, created_at: now,
  ...Object.fromEntries(KINDS.map((k) => [k, m[k].map((r) => fullRow(k, r))])) });

/** Reads a copy into an empty module. Rows keep their ids, so loading the same file twice changes nothing. */
export function planRestore(m, text) {
  let copy;
  try { copy = JSON.parse(text); } catch { return { error: "El archivo no es una copia de Retail Marketing." }; }
  if (copy && typeof copy === "object") copy.movements ??= [];   // copies made before this table existed
  if (copy?.format !== COPY_FORMAT || copy.version !== 1 || KINDS.some((k) => !Array.isArray(copy[k]))) return { error: "El archivo no es una copia de Retail Marketing." };
  if (KINDS.some((k) => m[k].length)) return { error: "Ya hay datos guardados: la copia solo se carga en un apartado vacío." };
  const ops = KINDS.filter((k) => copy[k].length).map((k) => op(k, copy[k]));
  return ops.length ? { ops, counts: Object.fromEntries(KINDS.map((k) => [k, copy[k].length])) } : { error: "La copia está vacía." };
}

// ---------- Database ----------

const MISSING = /could not find the table|does not exist/i;

/** Rows in use of every table, or `error`: "missing" while the tables have not been created, else the message. */
export async function loadMarketing(fetchTable) {
  try {
    let noMovements = false;   // the newest table: until the next automatic job creates it, the rest works without it
    const rows = await Promise.all(KINDS.map((k) => fetchTable(TABLES[k]).catch((err) => {
      if (k !== "movements" || !MISSING.test(err.message || "")) throw err;
      noMovements = true;
      return [];
    })));
    return { noMovements, ...Object.fromEntries(KINDS.map((k, i) => [k, rows[i].filter((r) => r.active)])), loadedAt: Date.now() };
  } catch (err) {
    const missing = MISSING.test(err.message || "");
    if (!missing) console.warn("Retail Marketing:", err.message || err);
    return { ...emptyMarketing(), error: missing ? "missing" : err.message || String(err), loadedAt: Date.now() };
  }
}

export async function applyOps(client, ops) {
  const takeBack = [];
  for (const { table, rows, takeBack: temporary } of ops) {
    const now = new Date().toISOString();
    const { error } = await client.from(TABLES[table]).upsert(rows.map((r) => ({ ...r, updated_at: now })), { onConflict: "id" });
    if (!error) { if (temporary) takeBack.push({ table, rows }); continue; }
    for (const t of takeBack) await client.from(TABLES[t.table]).upsert(t.rows.map((r) => ({ ...r, active: false, updated_at: now })), { onConflict: "id" });
    throw new Error(error.code === "23505" ? "Alguien ha guardado lo mismo mientras tanto. Los datos se han actualizado: revísalos y vuelve a intentarlo." : error.message);
  }
}
