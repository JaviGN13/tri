// Motion (2026-12-21, J asked for animations that give the platform a more modern feel).
// CSS does the entrances (css/app.css, "Motion" section): when a page opens, `main` gets the class `enter` and its
// blocks fade and rise in a short cascade, bars and meters fill from the left. This file adds what CSS cannot:
// the big numbers count up to their value and the Índice TRI donut draws its arcs one after another.
// Everything runs once per page, never while typing in a filter, and nothing moves when the system asks for
// reduced motion (prefers-reduced-motion): then the page shows its final state at once.

const nf = new Intl.NumberFormat("es-ES");
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/** Numbers that count up from 0 when a page opens. */
const COUNTERS = ".kpi-card-value, .kpi-value, .sb-num, .donut-num, .facts-num, .sb-stats dd, .bar-val";

let lastKey = null;
let token = 0;   // a newer page cancels the counters still running on the previous one

/**
 * Plays the entrance of `main` when it shows a different page than last time (`key`: route and the id of the
 * product or retailer). Filter changes, a language or theme switch and late data keep the same key: no replay.
 */
export function enter(main, key, before = null) {
  if (key === lastKey) { if (before && !reduced()) morph(main, before); return; }
  lastKey = key;
  if (reduced()) return;
  const run = ++token;
  main.classList.remove("enter");
  void main.offsetWidth;   // restart the CSS animations when two pages in a row use them
  main.classList.add("enter");
  clearTimeout(main._enterTimer);
  main._enterTimer = setTimeout(() => main.classList.remove("enter"), 1600);
  main.querySelectorAll(COUNTERS).forEach((el, i) => countUp(el, run, 120 + Math.min(i, 10) * 40));
  main.querySelectorAll(".donut-svg").forEach((svg) => drawDonut(svg));
}

const BARS = ".meter > span, .bar-track > span, .histo-bar > div";
const numberOf = (el) => {
  const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.trim())?.data.trim() ?? "";
  const v = Number(t.replace(/\./g, ""));
  return Number.isInteger(v) && nf.format(v) === t ? v : null;
};

/**
 * What the page shows before a filter change redraws it: the big numbers and the bar widths, in page order.
 * `enter` then moves each one from its old value to the new one, so a filter visibly changes the figures.
 */
export function snapshot(main) {
  if (!main || reduced()) return null;
  return { nums: [...main.querySelectorAll(COUNTERS)].map(numberOf), bars: [...main.querySelectorAll(BARS)].map((b) => b.style.width) };
}

function morph(main, before) {
  const run = ++token;
  const nums = main.querySelectorAll(COUNTERS);
  if (nums.length === before.nums.length) nums.forEach((el, i) => {
    const from = before.nums[i];
    if (from !== null && from !== numberOf(el)) countUp(el, run, 0, from, 550);
  });
  const bars = main.querySelectorAll(BARS);
  if (bars.length === before.bars.length && bars[0]?.animate) bars.forEach((b, i) => {
    const from = before.bars[i];
    if (from && from !== b.style.width) b.animate([{ width: from }, { width: b.style.width }], { duration: 600, easing: "cubic-bezier(.2, .7, .2, 1)" });
  });
}

/** Counts a whole number up from 0 to the value already written in `el`, keeping its exact final text. */
function countUp(el, run, delay, from = 0, ms = 0) {
  const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.trim());
  if (!node) return;
  const text = node.data.trim();
  const target = Number(text.replace(/\./g, ""));
  if (!Number.isInteger(target) || target < 0 || (target === 0 && from === 0) || nf.format(target) !== text) return;
  const final = node.data;
  const duration = ms || Math.min(1100, 600 + Math.log10(target + 1) * 120);
  const start = performance.now() + delay;
  node.data = final.replace(text, nf.format(from));
  const step = (now) => {
    if (run !== token || !node.isConnected) { node.data = final; return; }
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    node.data = t < 1 ? final.replace(text, nf.format(Math.round(from + easeOut(t) * (target - from)))) : final;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Draws the arcs of a donut one after another, each from 0 to its length. */
function drawDonut(svg) {
  if (!svg.animate) return;
  let delay = 200;
  svg.querySelectorAll(".donut-arc").forEach((arc) => {
    const [len, rest] = (arc.getAttribute("stroke-dasharray") || "").split(/\s+/).map(Number);
    if (!(len > 0) || !rest) return;
    const duration = 250 + (len / rest) * 900;
    arc.animate([{ strokeDasharray: `0 ${rest}` }, { strokeDasharray: `${len} ${rest}` }],
      { duration, delay, easing: "cubic-bezier(.33, 0, .2, 1)", fill: "backwards" });
    delay += duration * 0.85;
  });
}

/** Swaps the light and dark themes with a short cross-fade where the browser supports it. */
export function crossFade(change) {
  if (reduced() || !document.startViewTransition) return change();
  quiet(document.startViewTransition(change));
}

/** A transition cut short by a newer one (fast clicks) rejects its promises: that is expected, not an error. */
function quiet(t) {
  for (const k of ["ready", "finished", "updateCallbackDone"]) t?.[k]?.catch?.(() => {});
}

/** Opens another page with a short slide of the old one out (View Transitions), where the browser supports it. */
export function pageChange(change) {
  if (reduced() || !document.startViewTransition) return change();
  quiet(document.startViewTransition(change));
}

/**
 * Teal pill behind the current menu item that glides to the new item when the page changes, instead of jumping.
 * The first placement is instant; later ones move (CSS transition on transform and height).
 */
export function glide(nav) {
  const glider = nav?.querySelector(".side-glider");
  const cur = nav?.querySelector(".side-link.current");
  if (!glider) return;
  if (!cur) { glider.style.opacity = "0"; return; }
  glider.style.opacity = "1";
  glider.style.height = `${cur.offsetHeight}px`;
  // measured against the menu: offsetTop is relative to the group, so every group's first item gave the same position
  glider.style.transform = `translateY(${cur.getBoundingClientRect().top - nav.getBoundingClientRect().top}px)`;
  if (!glider.classList.contains("ready")) requestAnimationFrame(() => glider.classList.add("ready"));
}

/**
 * Soft light that follows the pointer over clickable blocks (they read as clickable before the click).
 * One listener for the whole page; it only sets two CSS variables on the block under the pointer.
 */
export function spotlight(root = document) {
  if (reduced()) return;
  root.addEventListener("pointermove", (e) => {
    const el = e.target.closest?.("[data-pick]:not(.sb-inds > div), a.kpi-card");
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  }, { passive: true });
}
