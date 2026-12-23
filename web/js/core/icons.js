// Minimal stroke icons (24×24, currentColor) for the icon rail. Drawn here, no icon library.

const PATHS = {
  scorecard: ["M4 20V10", "M10 20V4", "M16 20v-7", "M22 20H2"],
  links: ["M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1", "M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"],
  stock: ["M3 7l9-4 9 4-9 4-9-4z", "M3 7v10l9 4 9-4V7", "M12 11v10"],
  promos: ["M20 12l-8 8-9-9V3h8l9 9z", "M7.5 7.5h.01"],
  analytics: ["M3 3v18h18", "M7 15l4-4 3 3 6-6"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M20 20l-4-4"],
  radar: ["M12 12l6-6", "M21 12a9 9 0 1 1-9-9", "M17 12a5 5 0 1 1-5-5", "M12 12h.01"],
  alerts: ["M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8", "M10 20a2 2 0 0 0 4 0"],
  coverage: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 17.5l2 2 4-4"],
  amazon: ["M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6", "M9 20h.01", "M17 20h.01"],
  shelf: ["M4 4h16v16H4z", "M4 12h16", "M8 8h3", "M8 16h3", "M15.5 15.5l2.5 2.5"],
  calendar: ["M4 5h16v15H4z", "M4 10h16", "M8 3v4", "M16 3v4"],
  display: ["M4 4h16v11H4z", "M12 15v5", "M8 20h8"],
  key: ["M15 14a5 5 0 1 0-4.6-3L4 17.4V20h3v-2h2v-2h2l1.4-1.4a5 5 0 0 0 2.6-.6z", "M16 8h.01"],
  logout: ["M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4", "M10 16l-4-4 4-4", "M6 12h11"],
  store: ["M3 9l1.5-5h15L21 9", "M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z", "M5 13v7h14v-7", "M10 20v-4h4v4"],
  box: ["M21 8l-9-5-9 5 9 5 9-5z", "M3 8v8l9 5 9-5V8", "M12 13v8"],
  grid: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  back: ["M15 18l-6-6 6-6"],
  sun: ["M12 4V2", "M12 22v-2", "M4.9 4.9L3.5 3.5", "M20.5 20.5l-1.4-1.4", "M4 12H2", "M22 12h-2", "M4.9 19.1l-1.4 1.4", "M20.5 3.5l-1.4 1.4", "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z"],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"],
  star: ["M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
};

export function icon(name, size = 20) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  for (const d of PATHS[name] || []) {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}
