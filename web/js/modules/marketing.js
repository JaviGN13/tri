// Retail Marketing: five pages over the same data (data/marketing.js). Resumen, Acciones, Displays, Dummies and Tiendas
// físicas. The dialogs that change something are in marketingForms.js. Filters live in the URL, under their own names,
// so they never mix with the scorecard ones.

import { can } from "../data/access.js";
import { h, select, extLink } from "../core/dom.js";
import { num, pct } from "../core/format.js";
import { buildHash } from "../core/router.js";
import { icon } from "../core/icons.js";
import { downloadXlsx } from "../core/xlsx.js";
import { kpiCards } from "../core/scorecard.js";
import { chip, emptyState, pageHeader, productHref, retailerLink, searchBox, thumb } from "../core/ui.js";
import { ACTION_STATUS, ACTION_TYPES, DISPLAY_STATUS, DUMMY_STATUS, FREQUENCY, PHASES, accounts, actionOverdue, addDays, attention, compare, dataCopy, dayText,
  filterActions, filterDisplays, filterDummies, filterMovements, filterStores, isLate, missingModels, modelOf, modelStock, placeName, productOf, projectOf, storeOf, sum, toReplace, today, visitDue } from "../data/marketing.js";
import { assignForm, bulkStatus, changeStatus, editForm, importForm, inventoryForm, moveForm, refreshIfOld, restoreForm, retry, selected, stockForm, unitsForm, use } from "./marketingForms.js";

const TONE = { installed: "ok", sent: "info", production: "warn", pending: "idle", incident: "bad", ok: "ok", transit: "info", damaged: "bad", lost: "warn",
  running: "ok", planned: "info", idea: "idle", done: "done", cancelled: "bad" };

/** Text typed by the team: shown as it is in every language. */
const raw = (text) => h("span", { dataset: { noI18n: "" } }, text);
const small = (...parts) => { const p = parts.filter(Boolean); return p.length > 0 && h("div", { class: "muted small", dataset: { noI18n: "" } }, p.join(" · ")); };
const button = (label, onclick, cls = "") => h("button", { class: `btn ${cls}`, onclick }, label);
const opener = (text, onclick) => h("button", { class: "mk-open", dataset: { noI18n: "" }, onclick }, text);
const table = (heads, rows, cls = "") => h("div", { class: "table-wrap" }, h("table", { class: `table mk-table ${cls}` },
  h("thead", {}, h("tr", {}, heads.map((t) => (t instanceof Node ? h("th", {}, t) : h("th", { class: t.startsWith("#") ? "num" : "" }, t.replace("#", "")))))),
  h("tbody", {}, rows)));
const counted = (n, one, many) => h("p", { class: "muted small mk-count" }, `${num(n)} ${n === 1 ? one : many}`);
const noMatch = (set, keys) => h("p", { class: "muted" }, "Nada coincide con estos filtros. ", h("button", { class: "btn small", onclick: () => set(Object.fromEntries(keys.map((k) => [k, ""]))) }, "Quitar filtros"));

function statusCell(ctx, kind, row, labels) {
  if (!ctx.live) return chip(labels[row.status] || row.status, `mk-${TONE[row.status]}`);
  return h("select", { class: `mk-status mk-${TONE[row.status]}`, "aria-label": "Estado", dataset: { focusKey: `st-${row.id}` }, onchange: (e) => changeStatus(kind, row.id, e.target.value) },
    Object.entries(labels).map(([k, l]) => h("option", { value: k, selected: k === row.status }, l)));
}

/** Frame shared by the five pages: title, buttons and what to show when there is no data to work with. */
function page(def) {
  return { status: "ready", ...def, render(ctx) {
    const m = ctx.cat.marketing;
    const loaded = ctx.cat.auth?.mode === "supabase" && !!ctx.cat.auth.user && !!m && !m.error;
    const live = loaded && can(ctx.cat.access, "marketing", "edit");   // may change the data; otherwise only look and export
    const full = { ...ctx, m, live, now: today() };
    use(full);
    if (loaded) refreshIfOld();
    const head = pageHeader(def.title, def.description, loaded && [def.buttons(full)].flat().filter((b) => b && (live || b.classList.contains("mk-view"))));
    if (ctx.cat.auth?.mode !== "supabase") return [head, h("p", { class: "notice info" }, "Esta sección guarda sus datos en la base de datos: ábrela en la plataforma publicada, con tu usuario.")];
    if (m?.error === "missing") return [head, h("p", { class: "notice info" }, "Las tablas de Retail Marketing todavía no están creadas. Se crean solas con la próxima tarea automática de TRI.")];
    if (!m || m.error) return [head, h("p", { class: "notice warn", role: "status" }, "No se han podido cargar los datos de Retail Marketing."), button("Reintentar", retry)];
    return [head, def.body(full)];
  } };
}

// ---------- Resumen ----------

function displayBar(ds) {
  if (!ds.length) return h("div", { class: "muted small" }, "Sin tiendas asignadas");
  const parts = Object.keys(DISPLAY_STATUS).map((k) => [k, ds.filter((d) => d.status === k).length]).filter(([, n]) => n);
  return [h("div", { class: "mk-bar", "aria-hidden": "true" }, parts.map(([k, n]) => h("span", { class: `mk-${TONE[k]}`, style: `width:${n / ds.length * 100}%` }))),
    h("div", { class: "mk-legend" }, parts.map(([k, n]) => h("span", { class: `mk-${TONE[k]}` }, h("span", {}, DISPLAY_STATUS[k]), ` ${num(n)}`)))];
}

function firstSteps({ live }) {
  const step = (title, text, ...buttons) => h("li", {}, h("h3", {}, title), h("p", { class: "muted" }, text), live && buttons);
  return h("section", { class: "card" }, h("h2", {}, "Empieza por las tiendas"),
    h("p", { class: "muted" }, "Todo lo demás se engancha a ellas. Puedes pegar las filas directamente desde Excel."),
    h("ol", { class: "mk-steps" },
      step("Tiendas", "Cuenta, tienda, ciudad y frecuencia de visita.", button("Importar tiendas", () => importForm("stores"), "primary")),
      step("Displays", "Crea un proyecto y asígnale las tiendas donde se implanta.", button("Nuevo proyecto", () => editForm("projects"))),
      step("Dummies", "Modelo, unidades y dónde está cada una.", button("Añadir unidades", () => unitsForm())),
      step("Acciones", "Campañas y acciones por cuenta, con su próximo paso.", button("Nueva acción", () => editForm("actions")))),
    live && h("p", { class: "mk-restore" }, h("span", { class: "muted" }, "¿Tienes una copia de los datos?"), " ", button("Cargar copia", restoreForm, "small")));
}

const projectsSorted = (m) => [...m.projects].sort((a, b) => (a.phase === "closed") - (b.phase === "closed") || compare(a.target_date || "9", b.target_date || "9") || compare(a.name, b.name));

const summary = page({
  id: "mkt", title: "Resumen de marketing", icon: "scorecard", description: "Cómo va retail marketing y qué hay que atender primero.",
  buttons: ({ m }) => (m.models.length || m.stores.length || m.actions.length || m.projects.length) && button("Descargar copia", () => {
    const a = h("a", { download: `TRI_retail_marketing_${today()}.json` });
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dataCopy(m), null, 1)], { type: "application/json" }));   // set directly: h() only lets http(s) links through
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }, "mk-view"),
  body(ctx) {
    const { m, now, live } = ctx;
    if (!m.models.length && !m.stores.length && !m.actions.length && !m.projects.length) return firstSteps(ctx);
    const running = projectsSorted(m).filter((p) => p.phase !== "closed");
    const ids = new Set(running.map((p) => p.id));
    const ds = m.displays.filter((d) => ids.has(d.project_id));
    const installed = ds.filter((d) => d.status === "installed").length;
    const due = m.stores.filter((s) => visitDue(s, now)).length;
    const todo = attention(m, now);
    return [
      h("div", { class: "scoreboard" }, kpiCards([
        { label: "Acciones en marcha", value: num(m.actions.filter((a) => a.status === "running").length), hint: [num(m.actions.filter((a) => a.status === "planned").length), " ", h("span", {}, "planificadas")], icon: "calendar", href: buildHash("mkt-actions") },
        { label: "Displays instalados", value: ds.length ? pct(installed / ds.length) : "—", hint: ds.length ? `${num(installed)} de ${num(ds.length)}` : "Sin displays asignados", icon: "display", href: buildHash("mkt-displays") },
        { label: "Dummies en almacén", value: num(sum(m.dummies.filter((d) => !d.store_id && d.status === "ok"))), hint: [num(sum(m.dummies.filter((d) => d.store_id))), " ", h("span", {}, "en tienda")], icon: "box", href: buildHash("mkt-dummies") },
        { label: "Tiendas físicas", value: num(m.stores.length), hint: m.stores.length ? [num(due), " ", h("span", {}, "con la visita vencida")] : "Falta cargar el listado", icon: "store", href: buildHash("mkt-stores") },
      ])),
      h("div", { class: "mk-two" },
        h("section", { class: "card" }, h("h2", {}, "Displays en marcha"),
          running.map((p) => h("a", { class: "mk-project", href: buildHash("mkt-displays", { project: p.id }) },
            h("div", { class: "mk-project-head" }, h("strong", {}, raw(p.name)), h("span", { class: "muted small" }, PHASES[p.phase], p.target_date && ` · ${dayText(p.target_date)}`)),
            displayBar(m.displays.filter((d) => d.project_id === p.id)))),
          !running.length && h("p", { class: "muted" }, "Sin proyectos de display en marcha."),
          !running.length && live && button("Nuevo proyecto", () => editForm("projects"))),
        h("section", { class: "card" }, h("h2", {}, "Qué atender"),
          todo.map((t) => h("a", { class: "mk-todo", href: buildHash(t.route, t.params) }, h("strong", { class: `mk-n ${t.tone}` }, num(t.n)), h("span", {}, h("span", {}, t.text), h("span", { class: "muted small" }, t.detail)))),
          !todo.length && h("p", { class: "muted" }, "Nada pendiente: sin retrasos, incidencias ni visitas vencidas."))),
      h("section", {}, h("h2", {}, "Por cuenta"),
        table(["Cuenta", "#Acciones en marcha", "#Tiendas físicas", "#Con display instalado", "#Dummies en tienda", "#Visitas vencidas"], accounts(m).map((r) => {
          const ss = m.stores.filter((s) => s.retailer === r), here = new Set(ss.map((s) => s.id));
          return h("tr", {}, h("td", {}, ctx.cat.retailers.includes(r) && can(ctx.cat.access, "intelligence") ? retailerLink(r) : h("strong", {}, raw(r))),
            [m.actions.filter((a) => a.retailer === r && a.status === "running").length, ss.length,
              new Set(m.displays.filter((d) => d.status === "installed" && here.has(d.store_id)).map((d) => d.store_id)).size,
              sum(m.dummies.filter((d) => here.has(d.store_id))), ss.filter((s) => visitDue(s, now)).length].map((n) => h("td", { class: "num" }, num(n))));
        }))),
    ];
  },
});

// ---------- Acciones ----------

const MONTHS = 6;
function calendar({ m, params, set, now }, rows) {
  const shift = Math.trunc(Number(params.months)) || 0;
  const [y, mo] = now.split("-").map(Number);
  const day = (n) => { const d = new Date(Date.UTC(y, mo - 2 + shift + n, 1)); return d.toISOString().slice(0, 10); };
  const from = day(0), to = day(MONTHS), t = (d) => Date.parse(`${d}T00:00:00Z`);
  const pos = (d) => Math.max(0, Math.min(100, (t(d) - t(from)) / (t(to) - t(from)) * 100));
  const last = (a) => (a.end_date && a.end_date >= a.start_date ? a.end_date : a.start_date);
  const shown = rows.filter((a) => a.start_date && a.status !== "cancelled" && a.start_date < to && last(a) >= from);
  const undated = rows.filter((a) => !a.start_date).length;
  const go = (n) => set({ months: n || "" });
  const month = new Intl.DateTimeFormat("es-ES", { month: "short", timeZone: "UTC" });
  return h("section", { class: "card" },
    h("div", { class: "panel-head" }, h("h2", {}, "Calendario"), h("div", { class: "actions" },
      h("button", { class: "btn small", "aria-label": "Tres meses antes", onclick: () => go(shift - 3) }, "◀"), button("Hoy", () => go(0), "small"),
      h("button", { class: "btn small", "aria-label": "Tres meses después", onclick: () => go(shift + 3) }, "▶"))),
    h("div", { class: "mk-cal-row mk-cal-head" }, h("span"), h("div", {}, Array.from({ length: MONTHS }, (_, i) => h("span", {}, `${month.format(t(day(i)))} ${day(i).slice(2, 4)}`)))),
    shown.map((a) => h("button", { class: "mk-cal-row", onclick: () => editForm("actions", a.id) },
      h("span", {}, h("strong", {}, raw(a.name)), small(a.retailer, `${dayText(a.start_date).slice(0, 5)}${a.end_date ? ` – ${dayText(a.end_date).slice(0, 5)}` : ""}`)),
      h("div", { class: "mk-cal-track" }, now >= from && now < to && h("i", { class: "mk-now", style: `left:${pos(now)}%` }),
        h("span", { class: `mk-${TONE[a.status]}`, style: `left:${pos(a.start_date)}%;width:${Math.max(1, pos(addDays(last(a), 1)) - pos(a.start_date))}%` })))),
    !shown.length && h("p", { class: "muted" }, "No hay acciones en estos meses."),
    h("div", { class: "mk-legend" }, Object.keys(ACTION_STATUS).filter((k) => k !== "cancelled").map((k) => h("span", { class: `mk-${TONE[k]}` }, ACTION_STATUS[k]))),
    undated > 0 && h("p", { class: "muted small" }, `Acciones sin fecha de inicio: ${num(undated)}`));
}

const excel = (name, columns, rows) => button("Exportar Excel", () => downloadXlsx(`TRI_${name}_${today()}.xlsx`, [{ name, columns, rows }]), "mk-view");

const actions = page({
  id: "mkt-actions", title: "Acciones", icon: "calendar", description: "Qué se hace con cada retailer, cuándo y cuál es el siguiente paso.",
  buttons: ({ m, params }) => [button("Nueva acción", () => editForm("actions", null, { retailer: params.account }), "primary"), button("Importar", () => importForm("actions")),
    m.actions.length > 0 && excel("Acciones", [{ label: "Acción", key: "name", width: 34 }, { label: "Cuenta", key: "retailer" }, { label: "Tipo", value: (a) => ACTION_TYPES[a.type] }, { label: "Marca", key: "brand" },
      { label: "Estado", value: (a) => ACTION_STATUS[a.status] }, { label: "Responsable", key: "owner" }, { label: "Inicio", value: (a) => dayText(a.start_date) }, { label: "Fin", value: (a) => dayText(a.end_date) },
      { label: "Productos", key: "products", width: 30 }, { label: "Enlace", key: "url" }, { label: "Próximo paso", key: "next_step", width: 30 }, { label: "Fecha del próximo paso", value: (a) => dayText(a.next_step_date) },
      { label: "Resultado", key: "result", width: 30 }, { label: "Notas", key: "notes", width: 30 }], filterActions(m, params))],
  body(ctx) {
    const { m, params, set, now } = ctx;
    if (!m.actions.length) return emptyState("Sin acciones todavía. Apunta cada campaña con su cuenta, sus fechas y el próximo paso.");
    const rows = filterActions(m, params, now);
    return [
      h("div", { class: "filters" }, searchBox(params.q, "Buscar acción, producto o nota…", set),
        select("Cuenta", accounts(m), params.account, (v) => set({ account: v })), select("Tipo", Object.entries(ACTION_TYPES), params.type, (v) => set({ type: v })),
        select("Estado", [...Object.entries(ACTION_STATUS), ["overdue", "Fecha de fin pasada"], ["step", "Próximo paso esta semana"], ["start", "Deberían arrancar"], ["noresult", "Terminadas sin resultado"]], params.state, (v) => set({ state: v }))),
      calendar(ctx, rows),
      rows.length ? [counted(rows.length, "acción", "acciones"), table(["Acción", "Cuenta", "Estado", "Fechas", "Próximo paso", "Resultado"], rows.map((a) => h("tr", {},
        h("td", {}, opener(a.name, () => editForm("actions", a.id)), h("div", { class: "muted small" }, ACTION_TYPES[a.type], a.type && (a.brand || a.products) && " · ", raw([a.brand, a.products].filter(Boolean).join(" · ")))),
        h("td", {}, ctx.cat.retailers.includes(a.retailer) && can(ctx.cat.access, "intelligence") ? retailerLink(a.retailer) : raw(a.retailer)),
        h("td", {}, statusCell(ctx, "actions", a, ACTION_STATUS)),
        h("td", { class: `nowrap ${actionOverdue(a, now) ? "mk-bad-text" : ""}` }, a.start_date || a.end_date ? `${dayText(a.start_date) || "…"} – ${dayText(a.end_date) || "…"}` : "—"),
        h("td", {}, raw(a.next_step || ""), a.next_step_date && h("div", { class: `small ${a.next_step_date < now && !["done", "cancelled"].includes(a.status) ? "mk-bad-text" : "muted"}` }, dayText(a.next_step_date)),
          a.url && h("div", { class: "small" }, extLink(a.url, "abrir"))),
        h("td", {}, raw(a.result || "")))))] : noMatch(set, ["q", "account", "type", "state"]),
    ];
  },
});

// ---------- Displays ----------

const displays = page({
  id: "mkt-displays", title: "Displays", icon: "display", description: "Implantación de cada proyecto, tienda a tienda.",
  buttons: ({ m, params }) => [button("Nuevo proyecto", () => editForm("projects"), "primary"), button("Asignar tiendas", () => assignForm(params.project)), button("Importar", () => importForm("displays")),
    m.displays.length > 0 && excel("Displays", [{ label: "Proyecto", value: (d) => projectOf(m, d.project_id)?.name, width: 28 }, { label: "Cuenta", value: (d) => storeOf(m, d.store_id)?.retailer }, { label: "Tienda", value: (d) => placeName(m, d.store_id), width: 28 },
      { label: "Ciudad", value: (d) => storeOf(m, d.store_id)?.city }, { label: "Estado", value: (d) => DISPLAY_STATUS[d.status] }, { label: "Fecha prevista", value: (d) => dayText(d.planned_date) }, { label: "Fecha de instalación", value: (d) => dayText(d.installed_date) },
      { label: "Foto", value: (d) => (d.photo ? "Sí" : "No"), width: 8 }, { label: "Enlace a la foto", key: "photo_url", width: 30 }, { label: "Notas", key: "notes", width: 30 }], filterDisplays(m, params))],
  body(ctx) {
    const { m, params, set, now, live } = ctx;
    if (!m.projects.length) return emptyState("Sin proyectos todavía. Un proyecto es un modelo de display que se implanta en varias tiendas.");
    const rows = filterDisplays(m, params, now);
    for (const id of [...selected]) if (!rows.some((d) => d.id === id)) selected.delete(id);
    const pick = (ids, on) => { for (const id of ids) selected[on ? "add" : "delete"](id); set({}); };
    return [
      h("section", { class: "card" }, projectsSorted(m).filter((p) => !params.project || p.id === params.project).map((p) => h("div", { class: "mk-project" },
        h("div", { class: "mk-project-head" }, opener(p.name, () => editForm("projects", p.id)),
          h("span", { class: "muted small" }, PHASES[p.phase], [p.brand, p.supplier, dayText(p.target_date)].filter(Boolean).map((x) => ` · ${x}`))),
        displayBar(m.displays.filter((d) => d.project_id === p.id))))),
      h("div", { class: "filters" }, searchBox(params.q, "Buscar tienda o nota…", set),
        select("Proyecto", projectsSorted(m).map((p) => [p.id, p.name]), params.project, (v) => set({ project: v })), select("Cuenta", accounts(m), params.account, (v) => set({ account: v })),
        select("Estado", [...Object.entries(DISPLAY_STATUS), ["late", "Con la fecha pasada"], ["soon", "Próximos 7 días"], ["nophoto", "Instalados sin foto"]], params.state, (v) => set({ state: v }))),
      live && selected.size > 0 && h("div", { class: "mk-bulk", role: "status" }, h("strong", {}, `Seleccionados: ${selected.size}`),
        select("Cambiar estado", Object.entries(DISPLAY_STATUS), "", (v) => v && bulkStatus(v)), button("Quitar selección", () => pick([...selected], false))),
      rows.length ? [counted(rows.length, "display", "displays"), table([live ? h("input", { type: "checkbox", "aria-label": "Seleccionar todos", checked: selected.size === rows.length, onchange: (e) => pick(rows.map((d) => d.id), e.target.checked) }) : "",
        "Tienda física", "Proyecto", "Estado", "Fecha prevista", "Instalado", "Foto"], rows.map((d) => { const s = storeOf(m, d.store_id); return h("tr", {},
        h("td", {}, live && h("input", { type: "checkbox", "aria-label": `Seleccionar ${s?.name}`, dataset: { focusKey: `sel-${d.id}` }, checked: selected.has(d.id), onchange: (e) => pick([d.id], e.target.checked) })),
        h("td", {}, opener(placeName(m, d.store_id), () => editForm("displays", d.id)), small(s?.retailer, s?.city)),
        h("td", {}, raw(projectOf(m, d.project_id)?.name || "—")), h("td", {}, statusCell(ctx, "displays", d, DISPLAY_STATUS)),
        h("td", { class: isLate(d, now) ? "mk-bad-text" : "" }, dayText(d.planned_date) || "—"), h("td", {}, dayText(d.installed_date) || "—"),
        h("td", {}, d.photo_url ? extLink(d.photo_url, "abrir") : d.photo ? "Sí" : "No")); }))]
        : m.displays.length ? noMatch(set, ["q", "account", "project", "state"]) : h("p", { class: "muted" }, "Todavía no hay tiendas asignadas a ningún proyecto."),
    ];
  },
});

// ---------- Dummies ----------

const SHOWN = 50;
const dummies = page({
  id: "mkt-dummies", title: "Dummies", icon: "box", description: "Cuántas maquetas hay de cada modelo y dónde están. Se cuentan en unidades sueltas: un pack de 2 son 2.",
  buttons: ({ m, params }) => [button("Hacer inventario", () => inventoryForm(), "primary"), button("Añadir unidades", () => unitsForm()), button("Nuevo modelo", () => editForm("models")), button("Importar", () => importForm("dummies")),
    m.dummies.length > 0 && excel("Dummies", [{ label: "Modelo", value: (d) => modelOf(m, d.model_id)?.model, width: 24 }, { label: "Marca", value: (d) => modelOf(m, d.model_id)?.brand }, { label: "Categoría", value: (d) => modelOf(m, d.model_id)?.category, width: 24 },
      { label: "Unidades", key: "units", width: 10 }, { label: "Estado", value: (d) => DUMMY_STATUS[d.status] }, { label: "Cuenta", value: (d) => storeOf(m, d.store_id)?.retailer }, { label: "Tienda", value: (d) => placeName(m, d.store_id), width: 28 },
      { label: "Fecha", value: (d) => dayText(d.moved_on) }, { label: "Notas", key: "notes", width: 34 }], filterDummies(m, params))],
  body(ctx) {
    const { m, params, set, live, cat } = ctx;
    if (!m.models.length) return emptyState("Sin dummies registrados. Añade los modelos que se exponen en cada cuenta y luego haz el inventario.");
    const stock = params.state ? [] : modelStock(m, params), lines = filterDummies(m, params), moves = filterMovements(m, params);
    const editable = live && !m.noMovements;
    return [
      h("div", { class: "filters" }, searchBox(params.q, "Buscar modelo, tienda o nota…", set),
        select("Ubicación", [["warehouse", "Almacén"], ...accounts(m)], params.account, (v) => set({ account: v })),
        select("Estado", [...Object.entries(DUMMY_STATUS), ["replace", "Por reponer"]], params.state, (v) => set({ state: v }))),
      stock.length > 0 && [counted(stock.length, "modelo", "modelos"), table(["Modelo", "Se expone en", "#Total", "#En almacén", "#En tienda", "#En camino", "#Por reponer", ...(editable ? [""] : [])], stock.map((r) => {
        const p = productOf(cat, r.model.model);
        return h("tr", {}, h("td", {}, h("div", { class: "prod-cell" }, p && can(cat.access, "intelligence") ? h("a", { href: productHref(p), "aria-label": `Ver ficha de ${p.model}`, title: `Ver ficha de ${p.model}` }, thumb(p.imageUrl)) : thumb(p?.imageUrl || ""),
          h("div", {}, opener(r.model.model, () => editForm("models", r.model.id)), small(r.model.brand, r.model.category)))),
        h("td", {}, r.model.retailers.length ? r.model.retailers.map((x) => chip(x)) : h("span", { class: "muted" }, "—")),
        h("td", { class: "num" }, h("strong", {}, num(r.total))), [r.warehouse, r.stores, r.transit].map((n) => h("td", { class: "num" }, num(n))), h("td", { class: `num ${r.replace ? "mk-bad-text" : ""}` }, num(r.replace)),
          editable && h("td", { class: "nowrap mk-plus" }, h("button", { class: "btn small", "aria-label": `Añadir unidades de ${r.model.model}`, title: "Añadir unidades", onclick: () => stockForm(r.model.id, false) }, "+"),
            h("button", { class: "btn small", "aria-label": `Quitar unidades de ${r.model.model}`, title: "Quitar unidades", disabled: !r.warehouse, onclick: () => stockForm(r.model.id, true) }, "−")));
      }))],
      m.dummies.length > 0 && h("h2", { class: "mk-gap" }, "Dónde está cada uno"),
      lines.length ? [h("p", { class: "muted small mk-count" }, `${num(sum(lines))} unidades`), table(["Modelo", "Ubicación", "#Unidades", "Estado", "Último movimiento", "Notas", ""], lines.map((d) => h("tr", {},
        h("td", {}, opener(modelOf(m, d.model_id)?.model || "—", () => unitsForm(d.id))), h("td", {}, d.store_id ? raw(placeName(m, d.store_id)) : "Almacén", small(storeOf(m, d.store_id)?.retailer)),
        h("td", { class: "num" }, num(d.units)), h("td", {}, chip(DUMMY_STATUS[d.status], `mk-${TONE[d.status]}`)), h("td", {}, dayText(d.moved_on) || "—"), h("td", { class: "small" }, raw(d.notes || "")),
        h("td", {}, live && button("Mover", () => moveForm(d.id), "small")))))]
        : m.dummies.length ? noMatch(set, ["q", "account", "state"]) : h("p", { class: "muted" }, "Todavía no hay unidades contadas. Empieza con «Hacer inventario»."),
      m.movements.length > 0 && [h("div", { class: "panel-head mk-gap" }, h("h2", {}, "Entradas y salidas"), excel("Dummies_movimientos", [{ label: "Fecha", value: (x) => dayText(x.moved_on) }, { label: "Modelo", value: (x) => modelOf(m, x.model_id)?.model, width: 24 },
        { label: "Unidades", key: "units", width: 10 }, { label: "Destino", key: "recipient", width: 34 }, { label: "Notas", key: "notes", width: 34 }], moves)),
        moves.length > SHOWN && h("p", { class: "muted small" }, `Se muestran ${SHOWN} de ${num(moves.length)}. El Excel incluye todos.`),
        moves.length ? table(["Fecha", "Modelo", "#Unidades", "Destino", "Notas"], moves.slice(0, SHOWN).map((x) => h("tr", {}, h("td", { class: "nowrap" }, dayText(x.moved_on) || "—"), h("td", {}, raw(modelOf(m, x.model_id)?.model || "—")),
          h("td", { class: "num" }, h("strong", {}, `${x.units > 0 ? "+" : "−"}${num(Math.abs(x.units))}`)), h("td", {}, x.recipient ? raw(x.recipient) : "Almacén"), h("td", { class: "small" }, raw(x.notes || "")))))
          : h("p", { class: "muted" }, "Ningún movimiento coincide con la búsqueda.")],
    ];
  },
});

// ---------- Tiendas físicas ----------

const stores = page({
  id: "mkt-stores", title: "Tiendas físicas", icon: "store", description: "Qué tiene cada tienda y cuándo se ha visitado.",
  buttons: ({ m, params }) => [button("Añadir tienda", () => editForm("stores", null, { retailer: params.account }), "primary"), button("Importar", () => importForm("stores")),
    m.stores.length > 0 && excel("Tiendas", [{ label: "Cuenta", key: "retailer" }, { label: "Tienda", key: "name", width: 28 }, { label: "Ciudad", key: "city" }, { label: "Código de tienda", key: "code" }, { label: "Grupo", key: "display_group" },
      { label: "Visita GPV", value: (s) => FREQUENCY[s.visit_frequency] }, { label: "Última visita", value: (s) => dayText(s.last_visit) }, { label: "Último inventario", value: (s) => dayText(s.last_inventory) },
      { label: "Incidencia", key: "incident", width: 30 }, { label: "Notas", key: "notes", width: 30 }], filterStores(m, params))],
  body(ctx) {
    const { m, params, set, now } = ctx;
    if (!m.stores.length) return emptyState("Sin tiendas todavía. Importa tu listado desde Excel o añade la primera a mano.");
    const rows = filterStores(m, params, now);
    return [
      h("div", { class: "filters" }, searchBox(params.q, "Buscar tienda, ciudad o código…", set), select("Cuenta", accounts(m), params.account, (v) => set({ account: v })),
        select("Mostrar", [["incident", "Con incidencia"], ["visit", "Visita vencida"], ["nodisplay", "Sin display"], ["nocount", "Sin inventario de dummies"], ["missing", "Con modelos sin dummy"]], params.state, (v) => set({ state: v }))),
      rows.length ? [counted(rows.length, "tienda física", "tiendas físicas"), table(["Tienda física", "Grupo", "Displays instalados", "#Dummies", "Modelos sin dummy", "Visita GPV", "Incidencia"], rows.map((s) => {
        const ds = m.displays.filter((d) => d.store_id === s.id), late = visitDue(s, now);
        return h("tr", {}, h("td", {}, opener(s.name, () => editForm("stores", s.id)), small(s.retailer, s.city, s.code)), h("td", {}, raw(s.display_group || "—")),
          h("td", {}, ds.length ? `${ds.filter((d) => d.status === "installed").length} de ${ds.length}` : "—"),
          h("td", { class: "num" }, num(sum(m.dummies.filter((d) => d.store_id === s.id && !toReplace(d)))), s.last_inventory && h("div", { class: "muted small" }, dayText(s.last_inventory))),
          h("td", {}, s.last_inventory ? num(missingModels(m, s).length) : h("span", { class: "muted" }, "Sin inventario")),
          h("td", {}, FREQUENCY[s.visit_frequency], h("div", { class: `small ${late ? "mk-warn-text" : "muted"}` }, dayText(s.last_visit), late && (s.last_visit ? [" ", h("span", {}, "vencida")] : "Sin visitas registradas"))),
          h("td", { class: "mk-bad-text" }, raw(s.incident || "")));
      }))] : noMatch(set, ["q", "account", "state"]),
    ];
  },
});

export const marketingModules = [summary, actions, displays, dummies, stores];
