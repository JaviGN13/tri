// Dialogs of Retail Marketing. Every change follows the same path (`commit`): read the shared data again, plan the change
// on it (data/marketing.js), save it and draw the page, so two people working at once do not overwrite each other.

import { h, clear } from "../core/dom.js";
import { num } from "../core/format.js";
import { parseHash } from "../core/router.js";
import { ACTION_STATUS, ACTION_TYPES, BRANDS, DISPLAY_STATUS, DUMMY_STATUS, FREQUENCY, PHASES, accounts, applyOps, compare, findModel, inWarehouse, inventoryModels, missingModels, modelOf, placeName,
  planAssign, planDisplayStatus, planInventory, planMove, planRemove, planRestore, planSave, planStock, planUnits, projectOf, recipients, storeLabel, storeOf, sum, today } from "../data/marketing.js";
import { IMPORT_COLUMNS, planImport } from "../data/marketingImport.js";
import { reloadMarketing } from "../data/source.js";

let ctx = null;          // context of the page on screen
let busy = false;
let loading = false;
export const selected = new Set();   // displays ticked in the table

export function use(next) {
  if (ctx && ctx.cat.marketing !== next.cat.marketing && !next.live) selected.clear();
  ctx = next;
}

const onPage = () => /^mkt(-|$)/.test(parseHash().route);
const redraw = () => { if (onPage()) ctx.set({}); };
const reload = () => reloadMarketing(ctx.cat);
export const retry = () => reload().then(redraw);

const MAX_AGE = 60000;
/** A page opened with data older than a minute asks for it again, unless somebody is in the middle of something. */
export function refreshIfOld() {
  if (loading || busy || Date.now() - ctx.m.loadedAt < MAX_AGE) return;
  loading = true;
  reload().finally(() => {
    loading = false;
    if (!document.querySelector("dialog[open]") && !document.activeElement?.closest?.(".content :is(input, select)")) redraw();
  });
}

// ---------- Saving ----------

let toastTimer;
function toast(text, undo) {
  document.querySelector(".mk-toast")?.remove();
  clearTimeout(toastTimer);
  const el = h("div", { class: "mk-toast", role: "status" }, h("span", {}, text), undo && h("button", { onclick: () => { el.remove(); commit((m) => (typeof undo === "function" ? undo(m) : { ops: undo }), "Recuperado"); } }, "Deshacer"));
  document.getElementById("app").append(el);
  toastTimer = setTimeout(() => el.remove(), undo ? 10000 : 4500);
}

/** Plans with fresh data, saves and draws. Errors go to the open dialog, or to a short message at the bottom. */
async function commit(plan, done, after) {
  if (busy) return;
  busy = true;
  setBusy(true);
  let error = "";
  try {
    await reload();
    if (ctx.cat.marketing.error) throw new Error("No hay conexión con los datos.");
    const p = plan(ctx.cat.marketing);
    if (p.error) error = p.error;
    else {
      try { await applyOps(ctx.cat.auth.client, p.ops); } finally { await reload(); }
      closeDialog();
      after?.(p);
      toast(typeof done === "function" ? done(p) : done, p.undo);
    }
  } catch (err) {
    console.error(err);
    error = `No se ha guardado: ${err.message}`;
  }
  busy = false;
  setBusy(false);
  if (error) { if (dialog) showError(error); else toast(error); }
  redraw();
}

export const changeStatus = (kind, id, status) => commit((m) => (kind === "displays" ? planDisplayStatus(m, [id], status) : planSave(m, kind, { id, status })), "Guardado");
export const bulkStatus = (status) => commit((m) => planDisplayStatus(m, [...selected], status), "Guardado", () => selected.clear());

// ---------- Dialog ----------

let dialog = null;
const showError = (text) => { const el = dialog?.querySelector(".mk-error"); if (el) el.textContent = text; };
function setBusy(on) {
  dialog?.querySelectorAll(".mk-dialog-foot button").forEach((b) => { b.disabled = on; });
  dialog?.setAttribute("aria-busy", String(on));
}
function closeDialog() { const d = dialog; dialog = null; d?.close(); d?.remove(); }

/** `extra` = buttons on the right of the footer. `submit(form)` runs when the main button is pressed; without it the dialog only shows data. */
function openDialog(title, body, { label = "Guardar", submit = null, extra = [] } = {}) {
  closeDialog();
  const form = h("form", { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (busy || !submit) return; showError(""); submit(form); } },
    h("div", { class: "mk-dialog-head" }, h("h2", { id: "mk-dialog-title" }, title), h("button", { class: "btn small", type: "button", "aria-label": "Cerrar", onclick: () => !busy && closeDialog() }, "✕")),
    body, h("p", { class: "mk-error", role: "alert" }),
    h("div", { class: "mk-dialog-foot" }, submit && h("button", { class: "btn primary", type: "submit" }, label), h("button", { class: "btn", type: "button", onclick: () => !busy && closeDialog() }, submit ? "Cancelar" : "Cerrar"),
      h("span", { class: "mk-space" }), extra));
  dialog = h("dialog", { class: "mk-dialog", "aria-labelledby": "mk-dialog-title", oncancel: (e) => { e.preventDefault(); if (!busy) closeDialog(); } }, form);
  document.getElementById("app").append(dialog);
  dialog.showModal();
  return form;
}

const optionList = (options, value) => options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h("option", { value: v, selected: String(v) === String(value ?? "") }, l); });

/** One field: [name, label, type, options]. Types: text, area, date, number, check, checks (several), select, suggest. */
function field([name, label, type = "text", options = []], value) {
  const ro = !ctx.live;
  const common = { name, disabled: ro };
  if (type === "check") return h("label", { class: "mk-check" }, h("input", { type: "checkbox", ...common, checked: !!value }), h("span", {}, label));
  if (type === "checks") return h("fieldset", { class: "wide" }, h("legend", {}, label), options.map((o) => h("label", { class: "mk-check" }, h("input", { type: "checkbox", ...common, value: o, checked: (value || []).includes(o) }), h("span", {}, o))));
  const control = type === "area" ? h("textarea", { ...common, rows: 3 }, value ?? "")
    : type === "select" ? h("select", common, optionList(options, value))
      : h("input", { ...common, type: type === "suggest" ? "text" : type, value: value ?? "", autocomplete: "off", ...(type === "number" ? { min: 1, step: 1, inputmode: "numeric" } : {}), ...(type === "suggest" ? { list: `mk-${name}` } : {}) });
  return h("label", { class: type === "area" ? "wide" : "" }, h("span", {}, label), control, type === "suggest" && h("datalist", { id: `mk-${name}` }, options.map((o) => h("option", { value: o }))));
}
const fields = (defs, row) => h("div", { class: "mk-fields" }, defs.map((d) => field(d, row[d[0]])));
function read(form, defs) {
  return Object.fromEntries(defs.map(([name, , type]) => {
    const els = [...form.querySelectorAll(`[name="${name}"]`)];
    if (type === "checks") return [name, els.filter((e) => e.checked).map((e) => e.value)];
    return [name, type === "check" ? els[0].checked : els[0].value.trim()];
  }));
}

const storeOptions = (m) => [...m.stores].sort((a, b) => compare(a.retailer, b.retailer) || compare(a.name, b.name)).map((s) => [s.id, storeLabel(s)]);
const places = (m) => [["", "Almacén"], ...storeOptions(m)];
const groups = (m) => [...new Set(m.stores.map((s) => s.display_group).filter(Boolean))].sort(compare);

const FORM = {
  stores: (m) => [["retailer", "Cuenta *", "suggest", accounts(m)], ["name", "Tienda *"], ["city", "Ciudad"], ["code", "Código de tienda"], ["display_group", "Grupo o tipo de display", "suggest", groups(m)],
    ["visit_frequency", "Visita GPV", "select", Object.entries(FREQUENCY)], ["last_visit", "Última visita", "date"], ["last_inventory", "Último inventario de dummies", "date"], ["incident", "Incidencia abierta"], ["notes", "Notas", "area"]],
  projects: () => [["name", "Proyecto *"], ["brand", "Marca", "select", BRANDS], ["phase", "Fase", "select", Object.entries(PHASES)], ["target_date", "Fecha objetivo", "date"], ["supplier", "Proveedor"], ["owner", "Responsable"], ["notes", "Notas", "area"]],
  models: (m) => [["model", "Modelo *"], ["brand", "Marca", "select", BRANDS], ["category", "Categoría", "suggest", [...new Set(m.models.map((x) => x.category).filter(Boolean))].sort(compare)], ["retailers", "Cuentas donde se expone", "checks", accounts(m)]],
  displays: (m) => [["project_id", "Proyecto *", "select", m.projects.map((p) => [p.id, p.name])], ["store_id", "Tienda *", "select", storeOptions(m)], ["status", "Estado", "select", Object.entries(DISPLAY_STATUS)], ["planned_date", "Fecha prevista", "date"],
    ["installed_date", "Fecha de instalación", "date"], ["photo_url", "Enlace a la foto (https)"], ["photo", "Foto recibida", "check"], ["notes", "Notas", "area"]],
  actions: (m) => [["name", "Acción *"], ["retailer", "Cuenta *", "suggest", accounts(m)], ["type", "Tipo", "select", Object.entries(ACTION_TYPES)], ["brand", "Marca", "select", [...BRANDS, "Varias"]], ["status", "Estado", "select", Object.entries(ACTION_STATUS)], ["owner", "Responsable"],
    ["start_date", "Inicio", "date"], ["end_date", "Fin", "date"], ["products", "Productos"], ["url", "Enlace (https)"], ["next_step", "Próximo paso"], ["next_step_date", "Fecha del próximo paso", "date"], ["result", "Resultado", "area"], ["notes", "Notas", "area"]],
};
const TITLES = { stores: ["Nueva tienda", "Tienda"], projects: ["Nuevo proyecto", "Proyecto"], models: ["Nuevo modelo", "Modelo"], displays: ["Nuevo display", "Display"], actions: ["Nueva acción", "Acción"] };

const removeButton = (kind, id) => {
  const children = planRemove(ctx.m, kind, id).children || 0;
  const label = children ? `Eliminar con sus displays (${children})` : "Eliminar";
  let sure = false;
  const b = h("button", { class: "btn mk-bad-text", type: "button", onclick: () => {
    if (!sure) { sure = true; b.textContent = "Pulsa otra vez para eliminar"; return; }
    commit((m) => planRemove(m, kind, id), "Eliminado");
  } }, label);
  return b;
};

/** What a store has: its displays, its dummies and what is missing. */
function storeContents(m, s) {
  const ds = m.displays.filter((d) => d.store_id === s.id), us = m.dummies.filter((d) => d.store_id === s.id), missing = missingModels(m, s);
  const list = (rows, text) => (rows.length ? h("ul", {}, rows.map((r) => h("li", {}, text(r)))) : h("p", { class: "muted" }, "Ninguno"));
  const own = (t) => h("span", { dataset: { noI18n: "" } }, t);
  return h("div", { class: "mk-contents" },
    h("h3", {}, "Displays"), list(ds, (d) => [own(projectOf(m, d.project_id)?.name), ": ", h("span", {}, DISPLAY_STATUS[d.status])]),
    h("h3", {}, "Dummies"), list(us, (d) => [own(`${num(d.units)} × ${modelOf(m, d.model_id)?.model}`), ": ", h("span", {}, DUMMY_STATUS[d.status])]),
    missing.length > 0 && [h("h3", {}, "Modelos sin dummy"), h("p", { class: "muted" }, own(missing.map((x) => x.model).join(", ")))],
    ctx.live && h("button", { class: "btn small", type: "button", onclick: () => inventoryForm(s.id) }, "Hacer inventario"));
}

export function editForm(kind, id = null, start = {}) {
  const { m } = ctx;
  const row = id ? m[kind].find((r) => r.id === id) : start;
  const defs = FORM[kind](m);
  openDialog(TITLES[kind][id ? 1 : 0], [fields(defs, row), kind === "stores" && id && storeContents(m, row)], {
    submit: ctx.live ? (form) => commit((now) => planSave(now, kind, { id, ...read(form, defs) }), "Guardado", (p) => { if (kind === "projects" && !id) ctx.set({ project: p.id }); }) : null,
    extra: ctx.live && id ? removeButton(kind, id) : [] });
}

export function unitsForm(id = null) {
  const { m } = ctx;
  const d = id ? m.dummies.find((x) => x.id === id) : { units: 1, status: "ok", moved_on: today() };
  const model = modelOf(m, d.model_id);
  const defs = [["model", "Modelo *", "suggest", m.models.map((x) => x.model).sort(compare)], ["brand", "Marca", "select", BRANDS], ["units", "Unidades *", "number"], ["status", "Estado", "select", Object.entries(DUMMY_STATUS)],
    ["store_id", "Ubicación", "select", places(m)], ["moved_on", "Fecha del último movimiento", "date"], ["notes", "Notas", "area"]];
  const form = openDialog(id ? "Dummies" : "Añadir unidades", fields(defs, { ...d, model: model?.model, brand: model?.brand }), {
    submit: ctx.live ? (f) => commit((now) => planUnits(now, { id, ...read(f, defs) }), "Guardado") : null, extra: ctx.live && id ? removeButton("dummies", id) : [] });
  // The brand belongs to the model: it can only be chosen for a new one.
  const brand = form.querySelector('[name="brand"]'), name = form.querySelector('[name="model"]');
  const sync = () => { const x = findModel(m, name.value); brand.disabled = !!x || !ctx.live; if (x) brand.value = x.brand || ""; };
  name.addEventListener("input", sync);
  sync();
}

/** Quick change of the warehouse stock of one model: units that arrive, or that go out for somebody. */
export function stockForm(modelId, out) {
  const { m } = ctx;
  const defs = [["units", "Unidades *", "number"], ["moved_on", "Fecha", "date"], ...(out ? [["recipient", "A quién se destinan *", "suggest", recipients(m)]] : []), ["notes", "Notas", "area"]];
  const form = openDialog(out ? "Quitar unidades" : "Añadir unidades", [
    h("p", { class: "muted" }, h("strong", { dataset: { noI18n: "" } }, modelOf(m, modelId)?.model), " · ", h("span", {}, `En almacén: ${num(inWarehouse(m, modelId))}`)), fields(defs, { moved_on: today() }),
    out && h("p", { class: "muted small" }, "Una tienda, un evento, una persona… Si eliges una tienda dada de alta, las unidades pasan a ella.")], {
    label: out ? "Quitar" : "Añadir", submit: (f) => commit((now) => { const v = read(f, defs); return planStock(now, { ...v, model_id: modelId, out, units: Number(v.units) }); }, out ? "Unidades retiradas" : "Unidades añadidas") });
  form.querySelector("[name=units]").focus();
}

export function moveForm(id) {
  const { m } = ctx;
  const d = m.dummies.find((x) => x.id === id);
  const defs = [["units", "Unidades", "number"], ["store_id", "Destino", "select", places(m)], ["status", "Estado", "select", Object.entries(DUMMY_STATUS)], ["moved_on", "Fecha", "date"]];
  openDialog("Mover dummies", [h("p", { class: "muted", dataset: { noI18n: "" } }, `${modelOf(m, d.model_id)?.model} · ${num(d.units)} · ${placeName(m, d.store_id)}`), fields(defs, { ...d, moved_on: today() })], {
    label: "Mover", submit: (form) => commit((now) => { const v = read(form, defs); return planMove(now, id, { ...v, units: Number(v.units) }); }, "Unidades movidas") });
}

export function assignForm(projectId = "") {
  const { m } = ctx;
  if (!m.projects.length) { editForm("projects"); return; }
  if (!m.stores.length) { toast("Primero carga las tiendas."); return; }
  const defs = [["project", "Proyecto", "select", m.projects.map((p) => [p.id, p.name])], ["date", "Fecha prevista", "date"], ["account", "Cuenta", "select", [["", "Todas"], ...accounts(m)]], ["group", "Grupo", "select", [["", "Todos"], ...groups(m)]]];
  const list = h("div", { class: "mk-pick" });
  const form = openDialog("Asignar tiendas", [fields(defs, { project: projectId || m.projects[0].id }), list], { label: "Asignar",
    submit: (f) => { const v = read(f, defs), ids = [...list.querySelectorAll("[name=store]:checked")].map((e) => e.value); commit((now) => planAssign(now, v.project, ids, v.date), "Tiendas asignadas", () => ctx.set({ project: v.project, q: "", account: "", state: "" })); } });
  const draw = () => {
    const v = read(form, defs), taken = new Set(m.displays.filter((d) => d.project_id === v.project).map((d) => d.store_id));
    const free = [...m.stores].filter((s) => !taken.has(s.id) && (!v.account || s.retailer === v.account) && (!v.group || s.display_group === v.group)).sort((a, b) => compare(a.retailer, b.retailer) || compare(a.name, b.name));
    clear(list).append(...(free.length ? [h("label", { class: "mk-check" }, h("input", { type: "checkbox", onchange: (e) => list.querySelectorAll("[name=store]").forEach((x) => { x.checked = e.target.checked; }) }), h("strong", {}, `Todas (${free.length})`)),
      ...free.map((s) => h("label", { class: "mk-check" }, h("input", { type: "checkbox", name: "store", value: s.id }), h("span", { dataset: { noI18n: "" } }, `${s.retailer} · ${s.name}`)))]
      : [h("p", { class: "muted" }, "No quedan tiendas por asignar con este filtro.")]));
  };
  form.querySelectorAll("select").forEach((s) => s.addEventListener("change", draw));
  draw();
}

// ---------- Inventory ----------

const draftKey = (storeId) => `tri.mkt.inventory.${storeId || "warehouse"}`;
const readDraft = (storeId) => { try { return JSON.parse(localStorage.getItem(draftKey(storeId))) || {}; } catch { return {}; } };
function writeDraft(storeId, values) {
  try { if (Object.keys(values).length) localStorage.setItem(draftKey(storeId), JSON.stringify(values)); else localStorage.removeItem(draftKey(storeId)); } catch { /* private mode */ }
}

/** Counting in a store (or the warehouse). What is typed stays in this device until it is saved. */
export function inventoryForm(storeId = "") {
  const { m } = ctx;
  const defs = [["place", "Dónde estás contando", "select", places(m)], ["date", "Fecha", "date"]];
  const list = h("div");
  const inputs = () => [...list.querySelectorAll("input[data-model]")];
  const form = openDialog("Inventario de dummies", [fields(defs, { place: storeId, date: today() }),
    h("p", { class: "muted small" }, "Escribe lo que hay de cada modelo. En gris ves lo registrado ahora. Lo que dejes en blanco no se toca. Cuenta unidades sueltas: un pack de 2 Deco son 2."), list,
    h("label", { class: "mk-check" }, h("input", { type: "checkbox", name: "zero" }), h("span", {}, "Contar como 0 lo que quede en blanco"))], { label: "Guardar inventario",
    submit: (f) => {
      const { place, date } = read(f, defs), zero = f.querySelector("[name=zero]").checked;
      if (inputs().some((i) => i.validity.badInput)) { showError("Las cantidades tienen que ser números enteros, de 0 en adelante."); return; }
      const counts = inputs().filter((i) => i.value !== "" || zero).map((i) => ({ model_id: i.dataset.model, status: i.dataset.status, units: Number(i.value || 0) }));
      commit((now) => planInventory(now, place, date || today(), counts), "Inventario guardado", () => writeDraft(place, {}));
    } });
  const place = form.querySelector("[name=place]");
  const draw = () => {
    const draft = readDraft(place.value), models = inventoryModels(m, place.value);
    clear(list).append(models.length ? h("table", { class: "table compact mk-inventory" }, h("thead", {}, h("tr", {}, ["Modelo", "Bien", "Dañados"].map((t) => h("th", {}, t)))), h("tbody", {}, models.map((x) => h("tr", {},
      h("td", { dataset: { noI18n: "" } }, h("strong", {}, x.model), h("div", { class: "muted small" }, [x.brand, x.category].filter(Boolean).join(" · "))),
      ["ok", "damaged"].map((status) => h("td", {}, h("input", { type: "number", min: 0, step: 1, inputmode: "numeric", dataset: { model: x.id, status }, "aria-label": `${x.model} · ${status === "ok" ? "Bien" : "Dañados"}`,
        placeholder: String(sum(m.dummies.filter((d) => d.model_id === x.id && (d.store_id || "") === place.value && d.status === status))), value: draft[`${x.id}|${status}`] ?? "",
        oninput: () => writeDraft(place.value, Object.fromEntries(inputs().filter((i) => i.value !== "").map((i) => [`${i.dataset.model}|${i.dataset.status}`, i.value]))) })))))))
      : h("p", { class: "notice info" }, "Esta cuenta no tiene modelos asignados. Márcalos en Dummies, en la ficha de cada modelo."));
  };
  place.addEventListener("change", draw);
  draw();
}

// ---------- Import and copy ----------

const IMPORT_TITLE = { stores: "Importar tiendas", displays: "Importar displays", dummies: "Importar dummies", actions: "Importar acciones" };

async function fileText(file) {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }   // CSV saved by Excel in Spanish
}

export function importForm(kind) {
  const preview = h("div", { "aria-live": "polite" });
  const area = h("textarea", { rows: 8, spellcheck: "false", class: "mk-paste", oninput: () => show() });
  const names = (title, list) => list.length > 0 && h("p", {}, h("span", {}, title), " ", h("span", { dataset: { noI18n: "" } }, `${list.slice(0, 8).join(", ")}${list.length > 8 ? "…" : ""} (${list.length})`));
  const show = () => {
    clear(preview);
    if (!area.value.trim()) return;
    const p = planImport(ctx.cat.marketing, kind, area.value);
    preview.append(h("div", { class: `notice ${p.error ? "warn" : "info"}` }, p.error ? h("p", {}, p.error) : [h("p", {}, h("strong", {}, `Nuevas: ${p.created} · Se actualizan: ${p.updated}`)),
      names("Tiendas que se crean:", p.stores), names("Proyectos que se crean:", p.projects), names("Modelos que se crean:", p.models), names("Columnas que se ignoran:", p.ignored)],
    (p.warnings || []).slice(0, 12).map((w) => h("div", { class: "small" }, w)), p.warnings?.length > 12 && h("div", { class: "small" }, `Y ${p.warnings.length - 12} avisos más`)));
  };
  openDialog(IMPORT_TITLE[kind], [
    h("p", {}, "Copia las filas en Excel, con la cabecera incluida, y pégalas aquí. Si repites la importación, se actualiza lo que ya está."),
    h("p", { class: "muted small" }, h("span", {}, "Columnas que reconoce:"), " ", Object.values(IMPORT_COLUMNS[kind]).map((c, i) => [i > 0 && ", ", h("span", {}, c.label)])),
    h("label", {}, h("span", {}, "Filas de Excel"), area),
    h("label", {}, h("span", {}, "O elige un archivo CSV"), h("input", { type: "file", accept: ".csv,.txt,.tsv", onchange: async (e) => { if (e.target.files[0]) { area.value = await fileText(e.target.files[0]); show(); } } })), preview],
  { label: "Importar", submit: () => commit((m) => planImport(m, kind, area.value), (p) => `Filas importadas: ${p.created + p.updated}`) });
}

/** Loads a copy made with «Descargar copia» into an empty module. */
export function restoreForm() {
  let text = "";
  const preview = h("div", { "aria-live": "polite" });
  openDialog("Cargar copia", [h("p", {}, "Elige el archivo .json de la copia. Solo se puede cargar mientras no haya datos guardados."),
    h("input", { type: "file", accept: ".json,application/json", "aria-label": "Archivo de la copia", onchange: async (e) => {
      text = e.target.files[0] ? await e.target.files[0].text() : "";
      const p = text ? planRestore(ctx.cat.marketing, text) : {};
      clear(preview);
      if (p.error) preview.append(h("p", { class: "notice warn" }, p.error));
      else if (p.counts) preview.append(h("p", { class: "notice info" }, h("strong", {}, `${p.counts.models} modelos · ${num(sum(p.ops.find((o) => o.table === "dummies")?.rows || []))} unidades · ${p.counts.stores} tiendas · ${p.counts.displays} displays · ${p.counts.actions} acciones`)));
    } }), preview],
  { label: "Cargar", submit: () => (text ? commit((m) => planRestore(m, text), "Datos cargados") : showError("Elige un archivo.")) });
}
