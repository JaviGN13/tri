// Tiny DOM helpers. All text goes through textContent, so scraped data can never inject HTML.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "href") el.setAttribute("href", safeHref(v));
    else if (k === "src") el.setAttribute("src", safeHref(v));
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Only http(s), relative and hash links are rendered; anything else becomes inert. */
export function safeHref(url) {
  const s = String(url ?? "").trim();
  if (s.startsWith("#")) return s;
  try {
    const u = new URL(s, globalThis.location?.href);   // relative paths resolve against the app
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "#";
  } catch {
    return "#";
  }
}

export function extLink(url, text, cls = "") {
  return h("a", { href: url, target: "_blank", rel: "noopener noreferrer", class: cls, title: url }, text ?? url);
}

export function select(label, options, value, onChange) {
  const sel = h("select", { "aria-label": label, onchange: (e) => onChange(e.target.value) },
    h("option", { value: "" }, label),
    options.map((o) => {
      const [val, txt] = Array.isArray(o) ? o : [o, o];
      return h("option", { value: val, selected: String(val) === String(value ?? "") }, txt);
    }));
  if (value) sel.classList.add("active");
  return sel;
}

const FOCUSABLE = "a[href], button, input, select, summary, textarea, [tabindex]";

/** How to find a control again after its container is drawn anew: its focus key, or its tag, name and position. */
function focusMark(root, el) {
  if (!el || el === root || !root.contains(el)) return null;
  const name = (e) => e.getAttribute("aria-label") || e.name || e.textContent.trim();
  const same = (e) => e.tagName === el.tagName && name(e) === name(el);
  const list = [...root.querySelectorAll(FOCUSABLE)];
  const text = el.selectionStart !== null && el.selectionStart !== undefined ? [el.selectionStart, el.selectionEnd] : null;
  return { key: el.dataset.focusKey, tag: el.tagName, name: name(el), nth: list.filter(same).indexOf(el), text, nameOf: name };
}

/** Runs `draw` (which replaces the content of `root`) and gives the keyboard focus and caret back to the same control. */
export function keepFocus(root, draw) {
  const mark = focusMark(root, document.activeElement);
  draw();
  if (!mark) return;
  queueMicrotask(() => {   // after the interface language has been applied to the new content
    if (document.activeElement && document.activeElement !== document.body) return;
    const list = [...root.querySelectorAll(FOCUSABLE)];
    const el = mark.key ? list.find((e) => e.dataset.focusKey === mark.key)
      : list.filter((e) => e.tagName === mark.tag && mark.nameOf(e) === mark.name)[mark.nth];
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
    if (mark.text) try { el.setSelectionRange(...mark.text); } catch { /* not a text field */ }
  });
}

/**
 * Attributes of a table row that opens something with `go`: click anywhere on it or Enter on the row. Links and
 * buttons inside the row keep their own action.
 */
export function rowAction(go) {
  return { tabindex: 0,
    onclick: (e) => { if (!e.target.closest("a, button")) go(); },
    onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); go(); } } };
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
