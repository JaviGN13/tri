// Alertas: the user's notifications in the platform (Avisos) and what they want to hear about, when and where
// (Preferencias). Events are detected every hour by `python -m tri.cli notify`; see docs/notifications.md.

import { h, clear, append, keepFocus } from "../core/dom.js";

const fill = (el, ...children) => append(clear(el), children);
import { dateTime, num } from "../core/format.js";
import { pageHeader, chip, emptyState } from "../core/ui.js";
import { buildHash } from "../core/router.js";
import { TOPICS, TOPIC_BY_ID, FREQUENCIES, WEEKDAYS, BRANDS, defaultPrefs, loadPrefs, savePrefs, loadInbox, markRead }
  from "../data/notifications.js";

const SEVERITY = { critical: ["Crítico", "bad"], warning: ["Atención", "warn"], info: ["Info", "neutral"] };
const GROUPS = [...new Set(TOPICS.map((t) => t.group))];

/** Updates the unread badge on the Alertas menu item. */
export function setUnreadBadge(n) {
  const link = document.querySelector('.side-link[data-id="alerts"]');
  if (!link) return;
  link.querySelector(".nbadge")?.remove();
  if (n > 0) link.append(h("span", { class: "nbadge", title: `${n} sin leer` }, n > 99 ? "99+" : String(n)));
}

function tabs(current, set) {
  return h("div", { class: "segmented alert-tabs", role: "tablist" },
    [["inbox", "Avisos"], ["prefs", "Preferencias"]].map(([id, label]) =>
      h("button", { class: current === id ? "on" : "", role: "tab", "aria-selected": String(current === id),
        onclick: () => set({ tab: id === "inbox" ? "" : id }) }, label)));
}

// ---------- Inbox ----------

function itemView(d, onOpen) {
  const ev = d.event;
  const [sevLabel, sevTone] = SEVERITY[ev.severity] || SEVERITY.info;
  const topic = TOPIC_BY_ID[ev.topic];
  return h("li", { class: `alert-item ${d.read_at ? "" : "unread"}` },
    h("span", { class: `alert-dot ${sevTone}`, title: sevLabel }),
    h("div", { class: "alert-body" },
      h("div", { class: "alert-title", "data-no-i18n": "" }, ev.title),
      ev.body && h("div", { class: "muted small", "data-no-i18n": "" }, ev.body),
      h("div", { class: "alert-meta" },
        chip(topic?.label || ev.topic, "tag"), ev.retailer && chip(ev.retailer, "neutral"), ev.brand && chip(ev.brand, "neutral"),
        ev.severity !== "info" && chip(sevLabel, `status ${sevTone}`),
        d.frequency !== "instant" && chip(d.frequency === "daily" ? "Resumen diario" : "Resumen semanal", "neutral"),
        h("span", { class: "muted small" }, dateTime(ev.occurred_at || ev.detected_at)))),
    h("div", { class: "alert-actions" },
      ev.product_id && h("a", { class: "btn small", href: buildHash("product", { id: ev.product_id }), onclick: () => onOpen(d) }, "Ver producto"),
      ev.url && h("a", { class: "btn small ghost", href: ev.url, target: "_blank", rel: "noopener noreferrer", onclick: () => onOpen(d) }, "Abrir tienda"),
      !d.read_at && h("button", { class: "btn small ghost", onclick: () => onOpen(d) }, "Marcar leído")));
}

function inboxView(auth, params, set, box) {
  const client = auth.client;
  const filter = { topic: params.topic || "", unread: params.unread === "1" };
  fill(box, h("div", { class: "loading small" }, h("div", { class: "spinner" })));
  const load = async (problem = "") => {
    let rows;
    try { rows = await loadInbox(client); } catch (err) {
      fill(box, h("p", { class: "notice error" }, "No se pudieron cargar los avisos: ", err.message));
      return;
    }
    const unread = rows.filter((d) => !d.read_at);
    setUnreadBadge(unread.length);
    const shown = rows.filter((d) => (!filter.topic || d.event.topic === filter.topic) && (!filter.unread || !d.read_at));
    const mark = async (ids) => {
      let problem = "";
      try { await markRead(client, ids); } catch (err) { problem = err.message || String(err); }
      load(problem);
    };
    const open = (d) => { if (!d.read_at) mark([d.id]); };
    const byGroup = Object.fromEntries(GROUPS.map((g) => [g, rows.filter((d) => TOPIC_BY_ID[d.event.topic]?.group === g).length]));
    keepFocus(box, () => fill(box,
      problem && h("p", { class: "notice error", role: "alert" }, "No se pudo marcar como leído: ", problem),
      h("div", { class: "kpis alert-kpis" },
        h("div", { class: "kpi" }, h("div", { class: "kpi-label" }, "Sin leer"), h("div", { class: "kpi-value" }, num(unread.length))),
        GROUPS.filter((g) => byGroup[g]).map((g) => h("div", { class: "kpi" }, h("div", { class: "kpi-label" }, g), h("div", { class: "kpi-value" }, num(byGroup[g]))))),
      h("div", { class: "filters" },
        h("select", { "aria-label": "Tema del aviso", onchange: (e) => set({ topic: e.target.value }) },
          h("option", { value: "" }, "Todos los temas"),
          TOPICS.map((t) => h("option", { value: t.id, selected: t.id === filter.topic }, t.label))),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: filter.unread, onchange: (e) => set({ unread: e.target.checked ? "1" : "" }) }), "Solo sin leer"),
        unread.length > 0 && h("button", { class: "btn", onclick: () => mark(unread.map((d) => d.id)) }, "Marcar todo como leído")),
      shown.length
        ? h("section", { class: "card" }, h("ul", { class: "alert-list" }, shown.map((d) => itemView(d, open))))
        : emptyState(rows.length ? "No hay avisos con estos filtros." :
          "Aún no tienes avisos. Elige temas en Preferencias: los cambios se comprueban cada hora.")));
  };
  load();
}

// ---------- Preferences ----------

function toggle(checked, onChange, label) {
  return h("label", { class: "switch", title: label }, h("input", { type: "checkbox", checked, "aria-label": label, onchange: (e) => onChange(e.target.checked) }), h("span", {}));
}

function multi(options, chosen, onChange, allLabel) {
  return h("div", { class: "multi" },
    h("span", { class: "muted small" }, chosen.length ? "" : allLabel),
    options.map((o) => h("label", { class: `pick ${chosen.includes(o) ? "on" : ""}` },
      h("input", { type: "checkbox", checked: chosen.includes(o), onchange: (e) => {
        onChange(e.target.checked ? [...chosen, o] : chosen.filter((x) => x !== o));
        e.target.parentElement.classList.toggle("on", e.target.checked);
      } }), o)));
}

/** Preferences being edited and not saved yet: they survive a change of theme, language or section. */
let draft = null;

function prefsView(auth, cat, box) {
  const live = auth.mode === "supabase" && auth.user;
  let prefs = defaultPrefs(auth.user?.email);
  const msg = h("div", { role: "status" });
  const keepDraft = () => { if (live) draft = { user: auth.user.id, prefs }; };
  const draw = () => {
    const s = prefs.settings;
    const hours = Array.from({ length: 24 }, (_, i) => [i, `${String(i).padStart(2, "0")}:00`]);
    const rowFor = (t) => {
      const x = prefs.subs[t.id];
      const filters = h("details", { class: "sub-filters" },
        h("summary", {}, "Filtros", (x.brands.length || x.retailers.length || x.min_change_pct) ? chip("activos", "tag") : null),
        h("div", { class: "filter-grid" },
          h("div", {}, h("div", { class: "muted small" }, "Marcas"), multi(BRANDS, x.brands, (v) => { x.brands = v; }, "Todas")),
          !["job_failed", "source_stopped"].includes(t.id) && h("div", {}, h("div", { class: "muted small" }, "Tiendas"), multi(cat.retailers, x.retailers, (v) => { x.retailers = v; }, "Todas")),
          t.threshold && h("label", { class: "muted small" }, "Cambio mínimo (%)",
            h("input", { type: "number", min: 0, max: 100, step: 0.5, value: x.min_change_pct ?? "", placeholder: "cualquiera",
              oninput: (e) => { x.min_change_pct = e.target.value === "" ? null : Number(e.target.value); } }))));
      const active = toggle(x.enabled, (v) => {   // an active topic always has somewhere to arrive
        x.enabled = v;
        if (v && !x.in_app && !x.email) x.in_app = true;
        sync();
      }, "Activar");
      const inApp = toggle(x.in_app, (v) => { x.in_app = v; sync(); }, "Plataforma");
      const byEmail = toggle(x.email, (v) => { x.email = v; sync(); }, "Email");
      const sync = () => {
        if (!x.in_app && !x.email) x.enabled = false;
        for (const [el, v] of [[active, x.enabled], [inApp, x.in_app], [byEmail, x.email]]) el.querySelector("input").checked = v;
        row.classList.toggle("off", !x.enabled);
      };
      const row = h("tr", { class: x.enabled ? "" : "off" },
        h("td", {}, active),
        h("td", {}, h("strong", {}, t.label), h("div", { class: "muted small" }, t.hint), filters),
        h("td", { class: "center" }, inApp),
        h("td", { class: "center" }, byEmail),
        h("td", {}, h("select", { "aria-label": "Cuándo", onchange: (e) => { x.frequency = e.target.value; } },
          FREQUENCIES.map(([v, l]) => h("option", { value: v, selected: x.frequency === v }, l)))));
      return row;
    };
    fill(box, 
      !live && h("p", { class: "notice warn" }, "Las preferencias se guardan por usuario en la plataforma con sesión iniciada. " +
        "En la copia local puedes verlas, pero no guardarlas."),
      live && draft && h("p", { class: "notice warn until-saved" }, "Tienes cambios sin guardar. ",
        h("button", { class: "btn link", onclick: () => { draft = null; start(); } }, "Descartar cambios")),
      live && !prefs.saved && h("p", { class: "notice until-saved" }, "Aún no has guardado tus preferencias: no recibirás avisos hasta que lo hagas. " +
        "Te proponemos todo en la plataforma y nada por email."),
      h("section", { class: "card" },
        h("h2", {}, "Cuándo y dónde"),
        h("div", { class: "pref-grid" },
          h("div", {}, h("div", { class: "muted small" }, "Email de envío"), h("strong", { "data-no-i18n": "" }, auth.user?.email || "—"),
            h("div", { class: "muted small" }, "El de tu cuenta de TRI.")),
          h("label", {}, h("span", { class: "muted small" }, "Hora de los resúmenes (Madrid)"),
            h("select", { onchange: (e) => { s.digest_hour = Number(e.target.value); } },
              hours.map(([v, l]) => h("option", { value: v, selected: Number(s.digest_hour) === v }, l)))),
          h("label", {}, h("span", { class: "muted small" }, "Día del resumen semanal"),
            h("select", { onchange: (e) => { s.digest_weekday = Number(e.target.value); } },
              WEEKDAYS.map((d, i) => h("option", { value: i, selected: Number(s.digest_weekday) === i }, d)))),
          h("label", { class: "check" }, toggle(!!s.paused, (v) => { s.paused = v; }, "Pausar todos los avisos"), "Pausar todos los avisos")),
        h("p", { class: "notice warn" }, "El envío por email aún no está activado: de momento los avisos solo llegan a la plataforma. " +
          "Si marcas Email, se enviarán cuando se active (los de más de 3 días no se envían)."),
        h("p", { class: "muted small" }, "«Al momento» llega en la siguiente comprobación (cada hora). Los resúmenes agrupan " +
          "todos los avisos del día o de la semana en un solo email y aparecen en Avisos a esa hora.")),
      GROUPS.map((g) => h("section", { class: "card" },
        h("h2", {}, g),
        h("div", { class: "table-scroll" }, h("table", { class: "table prefs-table" },
          h("thead", {}, h("tr", {}, ["Activo", "Aviso", "Plataforma", "Email", "Cuándo"].map((x) => h("th", {}, x)))),
          h("tbody", {}, TOPICS.filter((t) => t.group === g).map(rowFor)))))),
      msg,
      h("div", { class: "actions save-bar" },
        h("button", { class: "btn primary", disabled: !live, onclick: async (e) => {
          e.target.disabled = true;
          clear(msg);
          try {
            await savePrefs(auth.client, auth.user, prefs);
            prefs.saved = true;
            draft = null;
            box.querySelectorAll(".until-saved").forEach((el) => el.remove());
            msg.append(h("p", { class: "notice ok" }, "Preferencias guardadas."));
          } catch (err) {
            msg.append(h("p", { class: "notice error" }, "No se pudieron guardar: ", err.message));
          }
          e.target.disabled = false;
        } }, "Guardar preferencias")));
  };
  box.addEventListener("input", keepDraft);
  box.addEventListener("change", keepDraft);
  const start = () => {
    if (!live) return draw();
    if (draft?.user === auth.user.id) { prefs = draft.prefs; return draw(); }
    draft = null;
    fill(box, h("div", { class: "loading small" }, h("div", { class: "spinner" })));
    loadPrefs(auth.client, auth.user).then((p) => { prefs = p; draw(); })
      .catch((err) => fill(box, h("p", { class: "notice error" }, "No se pudieron cargar tus preferencias: ", err.message)));
  };
  start();
}

export default {
  id: "alerts",
  title: "Alertas",
  icon: "alerts",
  status: "ready",
  description: "Avisos de cambios de precio, stock, promociones, enlaces y Buy Box, a tu medida.",
  render({ cat, params, set }) {
    const auth = cat.auth || { mode: "local" };
    const tab = params.tab === "prefs" ? "prefs" : "inbox";
    const box = h("div", { class: "alerts" });
    if (tab === "prefs") prefsView(auth, cat, box);
    else if (auth.mode === "supabase" && auth.user) inboxView(auth, params, set, box);
    else box.append(emptyState("Los avisos se ven en la plataforma con sesión iniciada (datos en vivo)."));
    return [pageHeader("Alertas", "Elige de qué temas quieres avisos, cuándo (al momento o en resumen) y dónde (aquí o por email).", tabs(tab, set)), box];
  },
};
