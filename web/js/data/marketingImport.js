// Retail Marketing: rows pasted from Excel (or a CSV file) → planned operations. Pure functions.

import { TABLES, ACTION_STATUS, ACTION_TYPES, BRANDS, DISPLAY_STATUS, DUMMY_STATUS, FREQUENCY, accountName, addDays, findModel, fullRow, modelKey, newId, packUnits, withoutPack, words } from "./marketing.js";

const brands = Object.fromEntries(BRANDS.map((b) => [b, b]));
const store = { store: { label: "Tienda", names: "ubicacion centro nombre" }, retailer: { label: "Cuenta", names: "retailer cliente cadena" }, code: { label: "Código de tienda", names: "codigo cod" } };
const notes = { label: "Notas", names: "comentarios observaciones" };

/** Columns of each import: label on screen, other accepted headers, type, options and whether it is needed. */
export const IMPORT_COLUMNS = {
  stores: { retailer: { ...store.retailer, need: true }, name: { label: "Tienda", names: "nombre centro", need: true }, city: { label: "Ciudad", names: "poblacion localidad" }, code: store.code,
    display_group: { label: "Grupo", names: "tipo" }, visit_frequency: { label: "Visita GPV", names: "frecuencia", options: FREQUENCY }, last_visit: { label: "Última visita", type: "date" },
    incident: { label: "Incidencia" }, notes },
  displays: { project: { label: "Proyecto", names: "display", need: true }, ...store, store: { ...store.store, need: true }, status: { label: "Estado", names: "status", options: DISPLAY_STATUS },
    planned_date: { label: "Fecha prevista", names: "fecha", type: "date" }, installed_date: { label: "Fecha de instalación", names: "instalacion instalado", type: "date" }, photo: { label: "Foto", type: "check" }, notes },
  dummies: { model: { label: "Modelo", names: "producto sku referencia", need: true }, brand: { label: "Marca", options: brands }, units: { label: "Unidades", names: "uds ud cantidad qty", type: "units", need: true },
    status: { label: "Estado", names: "status", options: DUMMY_STATUS }, ...store, moved_on: { label: "Fecha", type: "date" }, notes },
  actions: { name: { label: "Acción", names: "nombre campana titulo", need: true }, retailer: { ...store.retailer, need: true }, type: { label: "Tipo", options: ACTION_TYPES }, brand: { label: "Marca", options: { ...brands, Varias: "Varias" } },
    status: { label: "Estado", names: "status", options: ACTION_STATUS }, owner: { label: "Responsable" }, start_date: { label: "Inicio", names: "desde", type: "date" }, end_date: { label: "Fin", names: "hasta", type: "date" },
    products: { label: "Productos", names: "modelos" }, next_step: { label: "Próximo paso", names: "siguiente" }, next_step_date: { label: "Fecha del próximo paso", type: "date" }, result: { label: "Resultado" }, notes },
};

/** Cells of a pasted block: tabs, ";" or ",", with quoted cells. */
export function cells(text) {
  const s = String(text ?? "").replace(/^\ufeff/, "");
  const head = s.split(/\r?\n/)[0];
  const sep = ["\t", ";", ","].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  rows.push([...row, cell]);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

/** "23/12/2026", "23-12-26" or "2026-12-23" → "2026-12-23"; null when it is not a real date. */
export function readDate(text) {
  let y, mo, d;
  let k = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (k) [, y, mo, d] = k;
  else if ((k = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(text))) { [, d, mo, y] = k; if (y.length === 2) y = `20${y}`; } else return null;
  const day = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return Number(mo) <= 12 && Number(d) >= 1 && addDays(day, 0) === day ? day : null;
}

/** Units as written in Excel: "1.200" and "1200" are the same; "2,5" is not a number of units. */
const readUnits = (text) => (/^\d+$|^\d{1,3}(\.\d{3})+$/.test(text) ? Number(text.replace(/\./g, "")) : NaN);

function matchHeader(head, columns) {
  const at = {}, used = new Set(), keys = head.map(words);
  for (const exact of [true, false]) {
    for (const [id, c] of Object.entries(columns)) {
      if (id in at) continue;
      const names = [words(c.label), ...(c.names || "").split(" ").filter(Boolean)];
      const i = keys.findIndex((h, n) => h && !used.has(n) && names.some((x) => (exact ? h === x : h.startsWith(`${x} `) || h.endsWith(` ${x}`))));
      if (i >= 0) { at[id] = i; used.add(i); }
    }
  }
  return { at, ignored: head.filter((x, i) => x && !used.has(i)) };
}

/**
 * Plan of an import: { ops, created, updated, stores, projects, models (names that will be created), ignored, warnings } or
 * { error }. Importing again updates the rows that are already there. A cell left empty does not erase what was saved.
 */
export function planImport(m, kind, text) {
  const columns = IMPORT_COLUMNS[kind];
  const rows = cells(text);
  if (rows.length < 2) return { error: "Pega al menos la cabecera y una fila." };
  const { at, ignored } = matchHeader(rows[0], columns);
  for (const [id, c] of Object.entries(columns)) if (c.need && !(id in at)) return { error: `No encuentro la columna «${c.label}» en la cabecera.` };

  const warnings = [];
  const fresh = { stores: new Map(), projects: new Map(), models: new Map() };
  const make = (table, key, row) => { if (!fresh[table].has(key)) fresh[table].set(key, fullRow(table, row)); return fresh[table].get(key); };

  /** Store of a row: null = warehouse, a store row, or a text with the reason why there is none. */
  const findStore = (v) => {
    if (!v.store || words(v.store) === "almacen") return null;
    const inAccount = m.stores.filter((s) => !v.retailer || s.retailer === v.retailer);
    let found = v.code ? inAccount.filter((s) => words(s.code) === words(v.code)) : [];
    if (!found.length) found = inAccount.filter((s) => words(s.name) === words(v.store));
    if (found.length === 1) return found[0];
    if (found.length) return `la tienda «${v.store}» está en varias cuentas, añade la columna Cuenta`;
    if (!v.retailer) return `no existe la tienda «${v.store}»`;
    return make("stores", `${v.retailer}|${words(v.store)}`, { retailer: v.retailer, name: v.store, code: v.code });
  };

  const planned = new Map();   // key → row
  let repeated = 0;
  rows.slice(1).forEach((r, i) => {
    const line = `Fila ${i + 2}`;
    const v = {};
    let bad = "";
    for (const [id, n] of Object.entries(at)) {
      const c = columns[id], raw = r[n] ?? "";
      if (!raw) continue;
      if (c.type === "date") {
        v[id] = readDate(raw);
        if (!v[id]) { delete v[id]; warnings.push(`${line}: fecha «${raw}» no válida, se deja como estaba`); }
      } else if (c.type === "units") {
        v[id] = readUnits(raw);
        if (!(v[id] > 0)) bad = `unidades «${raw}» no válidas`;
      } else if (c.type === "check") v[id] = /^(si|s|x|1|true|ok|yes)$/.test(words(raw));
      else if (c.options) {
        const code = Object.keys(c.options).find((k) => words(c.options[k]) === words(raw));
        if (code) v[id] = code; else warnings.push(`${line}: ${c.label.toLowerCase()} «${raw}» no existe, se deja como estaba`);
      } else v[id] = raw;
    }
    for (const [id, c] of Object.entries(columns)) if (!bad && c.need && !v[id]) bad = `falta ${c.label.toLowerCase()}`;
    if (v.retailer) v.retailer = accountName(m, v.retailer);

    let key, row, before;
    if (!bad && kind === "stores") {
      key = `${words(v.retailer)}|${words(v.name)}`;
      before = m.stores.find((s) => `${words(s.retailer)}|${words(s.name)}` === key);
      row = v;
    } else if (!bad && kind === "actions") {
      key = `${words(v.retailer)}|${words(v.name)}|${v.start_date || ""}`;
      before = m.actions.find((a) => `${words(a.retailer)}|${words(a.name)}|${a.start_date || ""}` === key);
      row = v;
    } else if (!bad) {
      const s = findStore(v);
      const { store: _s, retailer: _r, code: _c, project, model, brand, ...rest } = v;
      if (typeof s === "string") bad = s;
      else if (kind === "displays") {
        if (!s) bad = "falta la tienda";
        else {
          const p = m.projects.find((x) => words(x.name) === words(project))
            || make("projects", words(project), { name: project, brand: /tapo/i.test(project) ? "Tapo" : "TP-Link", phase: "rollout" });
          key = `${p.id}|${s.id}`;
          before = m.displays.find((d) => d.project_id === p.id && d.store_id === s.id);
          row = { ...rest, project_id: p.id, store_id: s.id };
        }
      } else {
        const pack = packUnits(model);
        const x = findModel(m, model) || make("models", modelKey(model), { model: withoutPack(model), brand });
        const status = v.status || "ok";
        key = `${x.id}|${s?.id || ""}|${status}`;
        before = m.dummies.find((d) => d.model_id === x.id && (d.store_id || "") === (s?.id || "") && d.status === status);
        row = { ...rest, status, model_id: x.id, store_id: s?.id || null, units: v.units * pack };
        if (pack > 1) warnings.push(`${line}: pack de ${pack}, se apuntan ${row.units} unidades de ${x.model}`);
      }
    }
    if (bad) { warnings.push(`${line} no se importa: ${bad}`); return; }
    const twin = planned.get(key);
    if (twin) {
      repeated++;
      if (kind === "dummies") row.units += twin.units;
    }
    planned.set(key, { ...(twin || before || { id: newId() }), ...row, isNew: !before });
  });
  if (repeated) warnings.push(kind === "dummies" ? `Filas repetidas: ${repeated}. Se suman las unidades` : `Filas repetidas: ${repeated}. Vale la última`);
  const all = [...planned.values()];
  if (!all.length) return { error: "No hay ninguna fila que se pueda importar.", warnings };

  const inUse = new Set(all.flatMap((r) => [r.store_id, r.project_id, r.model_id]));   // a row that failed creates nothing
  const parents = Object.keys(TABLES).filter((k) => fresh[k]).map((k) => ({ table: k, rows: [...fresh[k].values()].filter((x) => inUse.has(x.id)) })).filter((o) => o.rows.length);
  const names = (k) => (parents.find((o) => o.table === k)?.rows || []).map((x) => x.name || x.model);
  return { ops: [...parents, { table: kind, rows: all.map((r) => fullRow(kind, r)) }],
    created: all.filter((r) => r.isNew).length, updated: all.filter((r) => !r.isNew).length,
    stores: names("stores"), projects: names("projects"), models: names("models"), ignored, warnings };
}
