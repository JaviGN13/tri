// Animated network (2026-12-21, J: "motion graphics, algo más"): TP-Link builds networks, so the motion graphic of
// the platform is one. Points drift slowly, nearby points join with thin lines and small "data packets" in the
// palette colours travel along the links. Drawn on a canvas in the page header and behind the login.
// Cheap by design: about 40 points, it pauses while the tab is hidden or the canvas is off screen, and with
// reduced motion (prefers-reduced-motion) it draws one still frame.

const PACKET_COLORS = ["#4acbd6", "#7e84fa", "#f68511", "#de3d82", "#72e06a"];
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * A canvas with the moving network. `density` = points per 10 000 px² (capped), `link` = max link length in px.
 * The same element can be moved to a new parent (the header is redrawn on every filter change) and keeps going.
 */
export function networkCanvas({ className = "net", density = 0.9, link = 120, max = 46 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = className;
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  let w = 0, hgt = 0, dpr = 1, nodes = [], packets = [], raf = 0, visible = true, last = 0;

  const seed = () => {
    const n = Math.max(12, Math.min(max, Math.round((w * hgt) / 10000 * density)));
    nodes = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * hgt,
      vx: (Math.random() - .5) * 12, vy: (Math.random() - .5) * 12, r: 1.4 + Math.random() * 1.8 }));
    packets = [];
  };
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const nw = Math.round(r.width), nh = Math.round(r.height);
    if (nw === w && nh === hgt) return;
    w = nw; hgt = nh;
    canvas.width = w * dpr; canvas.height = hgt * dpr;
    seed();
    draw(0);
  };

  const ink = () => getComputedStyle(document.documentElement).getPropertyValue("--text").trim() || "#eef1f5";
  function draw(dt) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    for (const p of nodes) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.x < 0 || p.x > w) p.vx *= -1;
      if (p.y < 0 || p.y > hgt) p.vy *= -1;
    }
    const color = ink();
    const pairs = [];
    ctx.lineWidth = 1;
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > link) continue;
      pairs.push([a, b]);
      ctx.globalAlpha = (1 - d / link) * .38;
      ctx.strokeStyle = color;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = .75;
    ctx.fillStyle = color;
    for (const p of nodes) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
    // Data packets: a few at a time, each runs along one link and fades at the end.
    if (dt && pairs.length && packets.length < 10 && Math.random() < dt * 5) {
      const [a, b] = pairs[Math.floor(Math.random() * pairs.length)];
      packets.push({ a, b, t: 0, c: PACKET_COLORS[Math.floor(Math.random() * PACKET_COLORS.length)] });
    }
    packets = packets.filter((k) => (k.t += dt * .9) < 1);
    for (const k of packets) {
      const x = k.a.x + (k.b.x - k.a.x) * k.t, y = k.a.y + (k.b.y - k.a.y) * k.t;
      ctx.globalAlpha = Math.sin(Math.PI * k.t);
      ctx.fillStyle = k.c;
      ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha *= .25; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const loop = (now) => {
    raf = 0;
    if (!canvas.isConnected || !visible || document.hidden || reduced()) return;
    const dt = last ? Math.min(.05, (now - last) / 1000) : 0;
    last = now;
    draw(dt);
    raf = requestAnimationFrame(loop);
  };
  const start = () => { if (!raf && !reduced()) { last = 0; raf = requestAnimationFrame(loop); } };

  new ResizeObserver(() => { resize(); start(); }).observe(canvas);
  // A theme switch changes the line colour: redraw at once (with reduced motion there is no next frame to do it).
  new MutationObserver(() => draw(0)).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  // Turning reduced motion on while the page is open stops the loop (it checks every frame); turning it off restarts it.
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", start);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }).observe(canvas);
  document.addEventListener("visibilitychange", start);
  canvas.restart = start;   // after the canvas moves to a new header
  return canvas;
}

let hero = null;
/** The one network canvas of the page headers (kept between renders so it never restarts on a filter change). */
export function heroNetwork() {
  hero ||= networkCanvas({ className: "net hero-net", density: 2.2, link: 120, max: 48 });
  queueMicrotask(() => hero.restart());
  return hero;
}
