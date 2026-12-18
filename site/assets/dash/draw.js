/* Draw my boundary: the farmer taps the corners of the farm on the map, and the report is worked out again inside that line.
   One drawing layer (SVG) lies over either map (the full one and the simple one, see views() in watch.js), so both behave the same.
   A corner can be dragged, removed (tap it, then "Remove this corner", or the Delete key), moved with the arrow keys, or added where the
   person is standing. Small dots between corners add a new one. Nothing leaves the device until the farmer sends it.
   inside() adds up the ten-year record of every 20 m square in the line: site/dash/years (scripts/farmwatch/latest.py). */
import { S, nf, $, reduce } from "./charts.js";
import { wx, wy } from "./flat.js";

const D = S.dr, SAND = 0.10, SLOTS = 12, NS = "http://www.w3.org/2000/svg";
const KX = 111320, KY = 110700;

/* ---------------------------------------------------------------- geometry on [lon, lat] points */
const flatXY = (pts) => { const la = pts.reduce((s, p) => s + p[1], 0) / pts.length, c = Math.cos(la * Math.PI / 180) * KX; return pts.map(([x, y]) => [(x - pts[0][0]) * c, (y - pts[0][1]) * KY]); };
export function hectares(pts) {
  if (pts.length < 3) return 0;
  const q = flatXY(pts); let a = 0;
  q.forEach(([x, y], i) => { const [u, v] = q[(i + 1) % q.length]; a += x * v - u * y; });
  return Math.abs(a) / 2e4;
}
export const within = (x, y, pts) => { let on = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) on = !on; } return on; };
export function crosses(pts) {
  const n = pts.length, side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[(j + 1) % n];
    if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true;
  }
  return false;
}
/* fewer corners, same shape (Douglas-Peucker), so a traced outline is easy to correct by hand */
export function simplify(ring, metres) {
  const pts = ring.slice(0, -1), q = flatXY(pts), far = q.reduce((m, p, i) => (Math.hypot(...p) > Math.hypot(...q[m]) ? i : m), 0);
  const run = (a, b) => {
    const i0 = a, i1 = b % q.length, n = b - a, [x, y] = q[i0], [u, v] = q[i1], len = Math.hypot(u - x, v - y) || 1e-9; let best = 0, at = -1;
    for (let k = 1; k < n; k++) { const [p, r] = q[(a + k) % q.length], d = Math.abs((u - x) * (y - r) - (x - p) * (v - y)) / len; if (d > best) { best = d; at = a + k; } }
    return best > metres ? [...run(a, at), ...run(at, b)] : [a];
  };
  return [...run(0, far), ...run(far, q.length)].map((i) => pts[i % pts.length]);
}
/* the line around several fields: their shared hull */
export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; list.forEach((q) => { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }); h.pop(); return h; };
  const h = [...half(p), ...half([...p].reverse())];
  return [...h, h[0]];
}
/* a short text for links and WhatsApp: about a metre per step. The bot reads the same code (src/advisor/boundary.py). */
export const encode = (pts) => pts.map(([x, y]) => `${Math.round((x - 53) * 1e5).toString(36)}.${Math.round((y - 22) * 1e5).toString(36)}`).join("_");
export function decode(code) {
  const pts = String(code).split("_").map((q) => q.split(".").map((v) => parseInt(v, 36)));
  return pts.length >= 3 && pts.length <= 80 && pts.every((q) => q.length === 2 && q.every((v) => isFinite(v) && v >= 0 && v < 2e5)) ? pts.map(([a, b]) => [53 + a / 1e5, 22 + b / 1e5]) : null;
}

/* ---------------------------------------------------------------- ten years inside the line */
const tiles = new Map();
function tile(base, x, y) {
  const k = `${x}_${y}`;
  if (!tiles.has(k)) tiles.set(k, new Promise((ok) => {
    const im = new Image();
    im.onload = () => { const c = document.createElement("canvas"); c.width = 256; c.height = 1024; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0); ok(g.getImageData(0, 0, 256, 1024).data); };
    im.onerror = () => ok(null); im.src = `${base}years/${k}.png`;
  }));
  return tiles.get(k);
}
/* -> { ha, seen (share of the area with a record), yr: [share of its own best year], in: {weak, green, side}, fields: Map(id -> hectares inside) } */
export async function inside(pts, base, feats, years) {
  const N = 2 ** 13 * 256, px = pts.map(([a, b]) => [wx(a) * N, wy(b) * N]), xs = px.map((p) => p[0]), ys = px.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs)), y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  const need = new Set(); for (let x = x0 >> 8; x <= x1 >> 8; x++) for (let y = y0 >> 8; y <= y1 >> 8; y++) need.add(`${x}_${y}`);
  const got = new Map(await Promise.all([...need].map(async (k) => [k, await tile(base, ...k.split("_"))])));
  const near = feats.map((f) => ({ id: f.properties.id, r: (f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates]).map((poly) => poly.map((ring) => ring.map(([a, b]) => [wx(a) * N, wy(b) * N]))) }))
    .map((f) => { const all = f.r.flat(2); return { ...f, b: [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))] }; })
    .filter((f) => f.b[0] < x1 && f.b[2] > x0 && f.b[1] < y1 && f.b[3] > y0);
  const sum = Array(years).fill(0), cnt = Array(years).fill(0), cls = Array(7).fill(0), fields = new Map(), weak = [0, 0, 0], mid = [0, 0, 0]; let all = 0, seen = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const cx = x + 0.5, cy = y + 0.5;
    if (!within(cx, cy, px)) continue;
    all++;
    const own = near.find((f) => cx >= f.b[0] && cx <= f.b[2] && cy >= f.b[1] && cy <= f.b[3] && f.r.some((poly) => within(cx, cy, poly[0]) && !poly.slice(1).some((h) => within(cx, cy, h))));
    if (own) fields.set(own.id, (fields.get(own.id) || 0) + 1);
    const d = got.get(`${x >> 8}_${y >> 8}`); if (!d) continue;
    const at = (s) => d[(((s / 3 | 0) * 256 + (y & 255)) * 256 + (x & 255)) * 4 + s % 3];
    let any = false;
    for (let s = 0; s < years; s++) { const v = at(s); if (v) { sum[s] += (v - 1) / 250 - 0.05; cnt[s]++; any = true; } }
    const c = at(SLOTS - 1); if (c) { cls[c]++; mid[0] += cx; mid[1] += cy; mid[2]++; if (c <= 2) { weak[0] += cx; weak[1] += cy; weak[2]++; } }
    if (any) seen++;
  }
  const ha = hectares(pts), v = sum.map((q, i) => (cnt[i] >= Math.max(4, seen * 0.3) ? Math.max(0, q / cnt[i] - SAND) : null)), best = Math.max(0.02, ...v.filter((q) => q != null));
  const n = mid[2], share = n ? weak[2] / n : 0; let side = null;
  if (n >= 12 && share >= 0.1 && share <= 0.7 && weak[2] >= 5) {       // the same rule as for the fields (publish.within)
    const dx = weak[0] / weak[2] - mid[0] / n, dy = mid[1] / n - weak[1] / weak[2];
    if (Math.hypot(dx, dy) >= 0.3 * Math.sqrt(n / Math.PI)) side = ["e", "ne", "n", "nw", "w", "sw", "s", "se"][(Math.round(Math.atan2(dy, dx) * 4 / Math.PI) + 8) % 8];
  }
  fields.forEach((q, id) => fields.set(id, q / all * ha));
  return { ha, seen: all ? seen / all : 0, yr: v.map((q) => (q == null ? null : q / best)), in: n >= 12 ? { weak: share * 100, green: (cls[5] + cls[6]) / n * 100, side } : null, fields };
}

/* ---------------------------------------------------------------- when was the sharp photo taken? Asked once per place. */
const asked = new Map();
export function photoDate(lon, lat) {
  const k = `${lon.toFixed(2)},${lat.toFixed(2)}`, d = 0.004;
  if (!asked.has(k)) asked.set(k, fetch(`https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/identify?f=json&geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=1&mapExtent=${lon - d},${lat - d},${lon + d},${lat + d}&imageDisplay=800,800,96&returnGeometry=false`)
    .then((r) => r.json()).then((j) => { const v = (j.results || []).map((r) => r.attributes["DATE (YYYYMMDD)"]).find((q) => /^\d{8}$/.test(q)); return v ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : null; }).catch(() => null));
  return asked.get(k);
}

/* ---------------------------------------------------------------- the drawing itself
   v: { box, project([lon, lat]) -> [x, y], unproject([x, y]) -> [lon, lat], moved(fn) -> stop(), tapped(fn) -> stop(), centre() -> [lon, lat], go([lon, lat]), close() -> is the map near enough to draw } */
export function start(v, first, on) {
  let pts = first ? first.map((p) => [...p]) : [], pick = -1, past = [], held = false;
  const svg = document.createElementNS(NS, "svg"), area = document.createElementNS(NS, "polygon"), back = document.createElementNS(NS, "polyline"), line = document.createElementNS(NS, "polyline"), dots = document.createElementNS(NS, "g");
  svg.setAttribute("class", "dr-svg"); area.setAttribute("class", "dr-a"); back.setAttribute("class", "dr-b"); line.setAttribute("class", "dr-l"); svg.append(area, back, line, dots); v.box.append(svg);
  const keep = () => { past.push(pts.map((p) => [...p])); if (past.length > 60) past.shift(); };
  const tell = () => on({ n: pts.length, ha: hectares(pts), crossed: pts.length > 3 && crosses(pts), pick, undo: past.length > 0 });
  const circle = (c, p, r) => { const e = document.createElementNS(NS, "circle"); e.setAttribute("class", c); e.setAttribute("cx", p[0]); e.setAttribute("cy", p[1]); e.setAttribute("r", r); return e; };

  function shape() {
    const q = pts.map(v.project), t = q.map((p) => p.map((n) => n.toFixed(1)).join(",")), ring = pts.length > 2 ? [...t, t[0]] : t;
    area.setAttribute("points", pts.length > 2 ? t.join(" ") : ""); [back, line].forEach((l) => l.setAttribute("points", ring.join(" ")));
    svg.classList.toggle("bad", pts.length > 3 && crosses(pts));
    return q;
  }
  function paint() {
    const q = shape(), focus = document.activeElement && dots.contains(document.activeElement) ? +document.activeElement.dataset.i : -1;
    dots.replaceChildren();
    if (pts.length > 2) q.forEach((a, i) => { const b = q[(i + 1) % q.length]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 46) return; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], g = document.createElementNS(NS, "g"); g.setAttribute("class", "dr-m"); g.append(circle("hit", m, 18), circle("dot", m, 5)); g.addEventListener("pointerdown", (e) => { keep(); pts.splice(i + 1, 0, v.unproject(m)); pick = i + 1; grab(e, i + 1); }); dots.append(g); });
    q.forEach((p, i) => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "dr-p" + (i === pick ? " on" : "")); g.setAttribute("tabindex", "0"); g.setAttribute("role", "button"); g.dataset.i = i; g.setAttribute("aria-label", D.corner.replace("{i}", nf(i + 1)));
      g.append(circle("hit", p, 22), circle("dot", p, i === pick ? 10 : 8));
      g.addEventListener("pointerdown", (e) => { keep(); grab(e, i); });
      g.addEventListener("keydown", (e) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], k = e.shiftKey ? 10 : 2;
        if (d) { e.preventDefault(); e.stopPropagation(); keep(); const w = v.project(pts[i]); pts[i] = v.unproject([w[0] + d[0] * k, w[1] + d[1] * k]); pick = i; paint(); tell(); }
        else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); pick = i; api.remove(); }
        else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick = pick === i ? -1 : i; paint(); tell(); }
      });
      dots.append(g);
    });
    if (focus >= 0) { const e = $(`[data-i="${Math.min(focus, pts.length - 1)}"]`, dots); if (e) e.focus({ preventScroll: true }); }
  }
  function grab(e, i) {
    e.preventDefault(); e.stopPropagation();
    const r = v.box.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let moved = false; held = true;
    const move = (m) => { if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return; moved = true; pts[i] = v.unproject([m.clientX - r.left, m.clientY - r.top]); pick = i; const q = shape(); dots.querySelectorAll(`[data-i="${i}"] circle`).forEach((c) => { c.setAttribute("cx", q[i][0]); c.setAttribute("cy", q[i][1]); }); tell(); };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); if (!moved) { past.pop(); pick = pick === i ? -1 : i; } setTimeout(() => { held = false; }, 60); paint(); tell(); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }
  const add = (p) => {
    if (pts.length >= 80) return;
    keep(); pick = -1;
    // a tap near an existing side puts the corner into that side; otherwise it goes after the last one
    const q = pts.map(v.project), t = v.project(p); let at = pts.length;
    if (pts.length > 2) { let best = 22; q.forEach((a, i) => { const b = q[(i + 1) % q.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = Math.max(0, Math.min(1, ((t[0] - a[0]) * (b[0] - a[0]) + (t[1] - a[1]) * (b[1] - a[1])) / L / L)), d = Math.hypot(a[0] + u * (b[0] - a[0]) - t[0], a[1] + u * (b[1] - a[1]) - t[1]); if (d < best && i < q.length - 1) { best = d; at = i + 1; } }); }
    pts.splice(at, 0, p); paint(); tell();
  };
  const stops = [v.moved(paint), v.tapped((p) => { if (held) return; if (pick >= 0) { pick = -1; paint(); tell(); return; } if (!v.close()) { v.go(p); return; } add(p); })];
  const api = {
    get points() { return pts.map((p) => [...p]); },
    undo() { if (past.length) { pts = past.pop(); pick = -1; paint(); tell(); } },
    clear() { if (pts.length) { keep(); pts = []; pick = -1; paint(); tell(); } },
    remove() { if (pick >= 0 && pts.length) { keep(); pts.splice(pick, 1); pick = -1; paint(); tell(); } },
    centre() { add(v.centre()); },
    here() { return new Promise((ok, no) => { if (!navigator.geolocation) { no(); return; } navigator.geolocation.getCurrentPosition((g) => { const p = [g.coords.longitude, g.coords.latitude]; v.go(p, true); add(p); ok(g.coords.accuracy); }, no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); }); },
    stop() { stops.forEach((f) => f()); svg.remove(); },
  };
  paint(); tell(); void reduce;
  return api;
}
