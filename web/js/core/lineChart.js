// Step-line chart of prices over time (SVG, no dependencies): one line per retailer in its own fixed colour, broken
// where there are no readings, with a legend, labels at the line ends and a tooltip with every retailer at that moment.

import { h } from "./dom.js";
import { valueAt } from "../data/priceHistory.js";

// A colour belongs to a retailer, whatever else is drawn. Checked for colour-blind readers in both themes (app.css, --s-…).
const COLOR = { Amazon: "var(--s-1)", MediaMarkt: "var(--s-2)", "Tienda Oficial Tapo": "var(--s-3)", PcComponentes: "var(--s-4)" };
export const seriesColor = (retailer) => COLOR[retailer] || "var(--muted)";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const day = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "numeric", timeZone: "Europe/Madrid" });
const moment = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
const DAY = 86400000, H = 250, TOP = 14, BOTTOM = 26, LEFT = 58;

/** Round axis steps (1, 2, 5 × 10ⁿ) covering lo…hi with about `n` lines. */
export function niceTicks(lo, hi, n = 4) {
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((x) => x >= raw);
  const out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

/** Moves labels apart so that they never overlap. */
export function spread(ys, gap, lo, hi) {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + gap);
  const over = order.length ? order.at(-1).y - hi : 0;
  if (over > 0) {
    order.at(-1).y = hi;
    for (let k = order.length - 2; k >= 0; k--) order[k].y = Math.min(order[k].y, order[k + 1].y - gap);
  }
  const out = [];
  for (const o of order) out[o.i] = Math.max(lo, o.y);
  return out;
}

/** series = histories of data/priceHistory.js (chartSeries). */
export function priceChart(series, { now = Date.now(), label = "" } = {}) {
  const pts = series.flatMap((x) => x.segments.flat());
  const t1 = now, t0 = Math.min(Math.min(...pts.map((p) => p.t)), now - 7 * DAY);
  const prices = pts.map((p) => p.price), ticks = niceTicks(Math.min(...prices), Math.max(...prices));
  const lo = ticks[0], hi = ticks.at(-1);
  const plot = h("div", { class: "lchart-plot" }), tip = h("div", { class: "lchart-tip", hidden: true });
  const box = h("div", { class: "lchart" },
    h("ul", { class: "lchart-key" }, series.map((x) => h("li", {}, h("i", { style: `background:${seriesColor(x.retailer)}` }), h("span", {}, x.retailer)))),
    h("div", { class: "lchart-box" }, plot, tip));

  const draw = (width) => {
    const named = width >= 560, right = named ? 150 : 14;
    const x = (t) => LEFT + ((t - t0) / (t1 - t0)) * (width - LEFT - right);
    const y = (v) => TOP + (1 - (v - lo) / (hi - lo)) * (H - TOP - BOTTOM);
    const svg = s("svg", { width, height: H, role: "img", "aria-label": label, tabindex: "0" });
    for (const v of ticks) svg.append(s("line", { x1: LEFT, x2: width - right, y1: y(v), y2: y(v), class: "lchart-grid" }),
      s("text", { x: LEFT - 8, y: y(v) + 4, "text-anchor": "end" }, `${v.toLocaleString("es-ES")} €`));
    const span = Math.round((t1 - t0) / DAY), every = Math.max(1, Math.ceil(span / Math.max(2, Math.floor((width - LEFT - right) / 80))));
    for (let d = 0; d <= span; d += every) svg.append(s("text", { x: x(t1 - d * DAY), y: H - 6, "text-anchor": "middle" }, day.format(t1 - d * DAY)));
    const ends = spread(series.map((q) => y(q.segments.at(-1).at(-1).price)), 15, TOP, H - BOTTOM);
    series.forEach((q, i) => {
      const color = seriesColor(q.retailer);
      for (const seg of q.segments) {
        let d = `M${x(seg[0].t)} ${y(seg[0].price)}`;
        for (const p of seg.slice(1)) d += `H${x(p.t)}V${y(p.price)}`;
        if (seg.at(-1).t - seg[0].t < 3 * 3600000) svg.append(s("circle", { cx: x(seg[0].t), cy: y(seg.at(-1).price), r: 4, style: `fill:${color}` }));
        else svg.append(s("path", { d, class: "lchart-line", style: `stroke:${color}` }));
      }
      if (named) {
        const at = x(q.segments.at(-1).at(-1).t), py = y(q.segments.at(-1).at(-1).price), tx = width - right + 14;
        svg.append(s("path", { d: `M${at + 3} ${py}L${tx - 4} ${ends[i]}`, class: "lchart-lead" }),
          s("text", { x: tx, y: ends[i] + 4, class: "lchart-name" }, q.retailer));
      }
    });
    const cursor = s("line", { y1: TOP, y2: H - BOTTOM, class: "lchart-cursor", visibility: "hidden" });
    svg.append(cursor);
    const show = (t) => {
      const cx = x(t);
      cursor.setAttribute("x1", cx); cursor.setAttribute("x2", cx); cursor.setAttribute("visibility", "visible");
      tip.replaceChildren(h("strong", {}, moment.format(t)), ...series.map((q) => {
        const v = valueAt(q, t);
        return h("div", {}, h("i", { style: `background:${seriesColor(q.retailer)}` }), h("span", {}, q.retailer),
          h("b", {}, v ? eur.format(v.price) : "sin lectura"), v?.stock === "out_of_stock" && h("span", { class: "muted" }, "Agotado"));
      }));
      tip.hidden = false;
      const w = tip.offsetWidth;
      tip.style.left = `${cx + 14 + w > width ? Math.max(0, cx - w - 14) : cx + 14}px`;
    };
    const hide = () => { tip.hidden = true; cursor.setAttribute("visibility", "hidden"); };
    let at = t1;
    svg.addEventListener("pointermove", (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      at = Math.min(t1, Math.max(t0, t0 + ((px - LEFT) / (width - LEFT - right)) * (t1 - t0)));
      show(at);
    });
    svg.addEventListener("pointerleave", hide);
    svg.addEventListener("focus", () => { if (svg.matches(":focus-visible")) show(at); });
    svg.addEventListener("blur", hide);
    svg.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      at = Math.min(t1, Math.max(t0, at + step * DAY));
      show(at);
    });
    plot.replaceChildren(svg);
  };

  let last = 0;
  new ResizeObserver(([e]) => {
    const w = Math.floor(e.contentRect.width);
    if (w > 0 && w !== last) { last = w; draw(w); }
  }).observe(plot);
  return box;
}
