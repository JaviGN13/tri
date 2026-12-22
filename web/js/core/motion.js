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
export function enter(main, key) {
  if (key === lastKey) return;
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

/** Counts a whole number up from 0 to the value already written in `el`, keeping its exact final text. */
function countUp(el, run, delay) {
  const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.trim());
  if (!node) return;
  const text = node.data.trim();
  const target = Number(text.replace(/\./g, ""));
  if (!Number.isInteger(target) || target <= 0 || nf.format(target) !== text) return;
  const final = node.data;
  const duration = Math.min(1100, 600 + Math.log10(target + 1) * 120);
  const start = performance.now() + delay;
  node.data = final.replace(text, "0");
  const step = (now) => {
    if (run !== token || !node.isConnected) { node.data = final; return; }
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    node.data = t < 1 ? final.replace(text, nf.format(Math.round(easeOut(t) * target))) : final;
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
  document.startViewTransition(change);
}
