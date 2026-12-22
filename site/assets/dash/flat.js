/* The simple farm map: a plain 2D canvas, for computers and phones that cannot run the full map smoothly.
   Same fields, same colours, same clicks; no WebGL, no outside tiles (only the project's own satellite pictures).
   watch.js decides when to use it and tells it what to draw. Arrow keys move it, + and - zoom, like the full map. */
const T = 256, rad = Math.PI / 180;
// longitude, latitude -> world position 0..1 (the same projection the picture tiles use)
export const wx = (lon) => (lon + 180) / 360, wy = (lat) => (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2;

/* o: { box, tiles, dash, bounds [[w,s],[e,n]], fields, parts, style(props) -> {fill, alpha, line, width, dash, dot}, pick(id), tip(e, props), untip(),
        pad() -> {top,right,bottom,left}, showParts() -> bool, soil() -> {shapes: [{pts, hatch}]} | null, bare() -> true to hide the field outlines, name } */
export function flatMap(o) {
  const cv = document.createElement("canvas"), cx = cv.getContext("2d", { alpha: false });
  cv.className = "fw-flat"; cv.tabIndex = 0; cv.setAttribute("role", "application"); cv.setAttribute("aria-label", o.name);
  o.box.append(cv);
  const minZ = 7, taps = new Set(), seen = new Set();
  let maxZ = 16;
  const W = [wx(o.bounds[0][0]), wy(o.bounds[1][1])], E = [wx(o.bounds[1][0]), wy(o.bounds[0][1])];
  let z = 9, x = (W[0] + E[0]) / 2, y = (W[1] + E[1]) / 2, w = 1, h = 1, dpr = 1, raf = 0, sel = null;
  const size = () => T * 2 ** z;

  // every field once, as a path in world units around its own corner (so big numbers never reach the canvas)
  const shapes = o.fields.map((f) => {
    const rings = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates.flat() : f.geometry.coordinates;
    const pts = rings.map((r) => r.map(([a, b]) => [wx(a), wy(b)]));
    let a = 1, b = 1, c = 0, d = 0;
    pts[0].forEach(([p, q]) => { a = Math.min(a, p); b = Math.min(b, q); c = Math.max(c, p); d = Math.max(d, q); });
    return { p: f.properties, pts, a, b, c, d, cx: wx(f.properties.lon), cy: wy(f.properties.lat) };
  });
  const byId = new Map(shapes.map((s) => [s.p.id, s]));

  // pictures, loaded once and kept; a missing one is simply left out
  const pens = new Map(), pen = (c) => { if (!pens.has(c)) pens.set(c, cx.createPattern(c, "repeat")); return pens.get(c); };
  const pics = new Map();
  function pic(url) {
    let p = pics.get(url);
    if (!p) {
      p = { im: new Image(), ok: false }; pics.set(url, p);
      p.im.onload = () => { p.ok = true; draw(); }; p.im.decoding = "async"; p.im.src = url;
    }
    return p.ok ? p.im : null;
  }

  function trace(pts) {
    const s = size(), ox = w / 2 - x * s, oy = h / 2 - y * s;
    cx.beginPath();
    pts.forEach((r) => { r.forEach(([p, q], i) => (i ? cx.lineTo(p * s + ox, q * s + oy) : cx.moveTo(p * s + ox, q * s + oy))); cx.closePath(); });
  }

  function paint() {
    raf = 0;
    const s = size(), ox = w / 2 - x * s, oy = h / 2 - y * s;
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.globalAlpha = 1; cx.fillStyle = "#c9ab7c"; cx.fillRect(0, 0, w, h);
    // satellite picture: a coarse level first, so there is never a hole while the sharp one loads
    const sharp = Math.max(8, Math.min(13, Math.round(z + (dpr > 1 ? 0.4 : 0))));
    for (const tz of sharp > 9 ? [9, sharp] : [sharp]) {
      const n = 2 ** tz, px = s / n;
      const x0 = Math.max(Math.floor(W[0] * n), Math.floor(-ox / px)), x1 = Math.min(Math.floor(E[0] * n), Math.floor((w - ox) / px));
      const y0 = Math.max(Math.floor(W[1] * n), Math.floor(-oy / px)), y1 = Math.min(Math.floor(E[1] * n), Math.floor((h - oy) / px));
      for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) {
        const im = pic(`${o.tiles}satellite/${tz}/${i}/${j}.webp`);
        if (im) cx.drawImage(im, i * px + ox, j * px + oy, px + 0.6, px + 0.6);
      }
    }
    const g = o.ground && o.ground();        // while drawing: a sharper picture on top, as far in as it goes
    if (g && z > 11.5) {
      const tz = Math.max(g.min, Math.min(g.max, Math.round(z + (dpr > 1 ? 0.4 : 0)))), n = 2 ** tz, px = s / n;
      for (let i = Math.floor(-ox / px); i <= Math.floor((w - ox) / px); i++) for (let j = Math.floor(-oy / px); j <= Math.floor((h - oy) / px); j++) { const im = pic(g.url(tz, i, j)); if (im) cx.drawImage(im, i * px + ox, j * px + oy, px + 0.6, px + 0.6); }
    }
    if (o.showParts()) o.parts.forEach((q) => {
      const im = pic(o.dash + q.file), a = q.corners[0], b = q.corners[2];
      if (im) { cx.imageSmoothingEnabled = false; cx.drawImage(im, wx(a[0]) * s + ox, wy(a[1]) * s + oy, (wx(b[0]) - wx(a[0])) * s, (wy(b[1]) - wy(a[1])) * s); cx.imageSmoothingEnabled = true; }
    });
    const soil = o.soil();
    if (soil) { cx.globalAlpha = 0.7; soil.shapes.forEach((q) => { trace(q.pts); cx.fillStyle = pen(q.hatch); cx.fill("evenodd"); }); }
    const l = -ox / s, r = (w - ox) / s, t = -oy / s, b = (h - oy) / s, dots = [], near = z > 11, bare = o.bare && o.bare();
    if (!bare) shapes.forEach((q) => {
      if (q.c < l || q.a > r || q.d < t || q.b > b) return;
      const st = o.style(q.p), pw = (q.c - q.a) * s, ph = (q.d - q.b) * s;
      if (pw < 4 && ph < 4) {       // from far away a field is a speck: a small square is the same picture, many times faster
        cx.globalAlpha = Math.max(st.alpha, st.lineAlpha * 0.8); cx.fillStyle = st.fill; cx.fillRect(q.a * s + ox, q.b * s + oy, Math.max(1.4, pw), Math.max(1.4, ph));
        if (st.dot && !near) dots.push([q, st]);
        return;
      }
      trace(q.pts);
      cx.globalAlpha = st.alpha; cx.fillStyle = st.fill; cx.fill("evenodd");
      cx.globalAlpha = st.lineAlpha; cx.strokeStyle = st.line; cx.lineWidth = near ? st.width * 1.6 : st.width; cx.setLineDash(st.dash ? [4, 3] : []); cx.stroke();
      if (st.dot && !near) dots.push([q, st]);
    });
    cx.setLineDash([]); cx.globalAlpha = 1;
    dots.sort((a, b2) => a[1].dot - b2[1].dot).forEach(([q, st]) => {
      cx.beginPath(); cx.arc(q.cx * s + ox, q.cy * s + oy, st.dot, 0, 7); cx.fillStyle = st.fill; cx.fill(); cx.strokeStyle = "#fff"; cx.lineWidth = 1.2; cx.stroke();
    });
    (sel || []).forEach((id) => { const g = byId.get(id); if (g) { trace(g.pts); cx.strokeStyle = "#fff"; cx.lineWidth = 4; cx.stroke(); } });
    // names: villages from far away, field numbers close up
    const say = (text, px, py, big) => {
      cx.font = `700 ${big ? 14 : 12}px system-ui, sans-serif`; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.lineJoin = "round";
      cx.lineWidth = 3.5; cx.strokeStyle = "#12181b"; cx.strokeText(text, px, py); cx.fillStyle = "#fff"; cx.fillText(text, px, py);
    };
    const used = [];
    if (z < 14 && !g) (o.places || []).forEach((q) => {
      const px = wx(q.lon) * s + ox, py = wy(q.lat) * s + oy - 14, half = q.name.length * 4.6;
      if (used.some(([a, b2, n]) => Math.abs(a - px) < half + n && Math.abs(b2 - py) < 18)) return;       // two names never share a spot
      used.push([px, py, half]); say(q.name, px, py, true);
    });
    if (z >= 13.8 && !g && !bare) shapes.forEach((q) => { if (q.c > l && q.a < r && q.d > t && q.b < b && (q.c - q.a) * s > 42) say(q.p.id, q.cx * s + ox, q.cy * s + oy); });
    const own = o.line && o.line();
    if (own) { cx.beginPath(); own.forEach(([a, b2], i) => (i ? cx.lineTo(wx(a) * s + ox, wy(b2) * s + oy) : cx.moveTo(wx(a) * s + ox, wy(b2) * s + oy))); cx.closePath(); cx.lineJoin = "round"; cx.lineWidth = 6; cx.strokeStyle = "#12181b"; cx.stroke(); cx.lineWidth = 3; cx.strokeStyle = "#f2c14e"; cx.stroke(); }
    seen.forEach((fn) => fn());
  }
  const project = ([a, b]) => { const s = size(); return [wx(a) * s + w / 2 - x * s, wy(b) * s + h / 2 - y * s]; };
  const unproject = ([px, py]) => { const s = size(), u = x + (px - w / 2) / s, t = y + (py - h / 2) / s; return [u * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * t))) / rad]; };
  const listen = (set) => (fn) => { set.add(fn); return () => set.delete(fn); };
  function draw() { if (!raf) raf = requestAnimationFrame(paint); }
  function clamp() {
    maxZ = o.ground && o.ground() ? 18 : 16;
    z = Math.max(minZ, Math.min(maxZ, z));
    x = Math.max(W[0], Math.min(E[0], x)); y = Math.max(W[1], Math.min(E[1], y));
  }
  let want = null;        // asked to show a place before the map had a size: do it as soon as it has one
  function fit([[a, b], [c, d]], top = maxZ) {
    if (first) { want = [[[a, b], [c, d]], top]; return; }
    const p = o.pad(), iw = Math.max(80, w - p.left - p.right), ih = Math.max(80, h - p.top - p.bottom);
    const x0 = wx(a), x1 = wx(c), y0 = wy(d), y1 = wy(b);
    z = Math.min(top, Math.log2(Math.min(iw / (x1 - x0), ih / (y1 - y0)) / T)); z = Math.max(minZ, z);
    const s = size();
    x = (x0 + x1) / 2 + (p.right - p.left) / 2 / s; y = (y0 + y1) / 2 + (p.bottom - p.top) / 2 / s;
    clamp(); draw();
  }
  function zoomAt(f, px = w / 2, py = h / 2) {
    const s = size(), lx = x + (px - w / 2) / s, ly = y + (py - h / 2) / s;
    z += f; clamp();
    const n = size(); x = lx - (px - w / 2) / n; y = ly - (py - h / 2) / n; clamp(); draw();
  }
  function hit(px, py) {
    const s = size(), ux = x + (px - w / 2) / s, uy = y + (py - h / 2) / s, m = 12 / s;
    let best = null, bd = m;
    for (const q of shapes) {
      if (ux >= q.a && ux <= q.c && uy >= q.b && uy <= q.d) { trace(q.pts); if (cx.isPointInPath(px * dpr, py * dpr, "evenodd")) return q; }
      const d = Math.hypot(q.cx - ux, q.cy - uy);
      if (z <= 11 && d < bd && o.style(q.p).dot) { bd = d; best = q; }
    }
    return best;
  }

  // one finger or the mouse moves the map, two fingers zoom; a short press without movement opens a field
  const ps = new Map(); let moved = 0, pinch = 0;
  const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener("pointerdown", (e) => { ps.set(e.pointerId, at(e)); if (ps.size === 1) moved = 0; try { cv.setPointerCapture(e.pointerId); } catch (_) { /* already released */ } });
  cv.addEventListener("pointermove", (e) => {
    const p = at(e), q = ps.get(e.pointerId);
    if (!q) { if (e.pointerType === "mouse") { const f = hit(...p); cv.style.cursor = f ? "pointer" : "grab"; if (f) o.tip(e, f.p); else o.untip(); } return; }
    if (ps.size === 1) { const s = size(); x -= (p[0] - q[0]) / s; y -= (p[1] - q[1]) / s; moved += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]); clamp(); draw(); }
    ps.set(e.pointerId, p);
    if (ps.size === 2) {
      const [a, b] = [...ps.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt(Math.log2(d / pinch), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = d; moved = 99;
    }
  });
  const up = (e) => {
    const p = ps.get(e.pointerId); ps.delete(e.pointerId); if (ps.size < 2) pinch = 0;
    if (e.type === "pointerup" && p && moved < 8 && !ps.size) { if (taps.size) { taps.forEach((fn) => fn(unproject(p))); return; } const f = hit(...p); if (f) o.pick(f.p.id); }
  };
  ["pointerup", "pointercancel"].forEach((k) => cv.addEventListener(k, up));
  cv.addEventListener("pointerleave", o.untip);
  cv.addEventListener("wheel", (e) => { if (!o.wheel() && !e.ctrlKey) return; e.preventDefault(); zoomAt(-Math.sign(e.deltaY) * 0.35, ...at(e)); }, { passive: false });
  cv.addEventListener("dblclick", (e) => zoomAt(1, ...at(e)));
  cv.addEventListener("keydown", (e) => {
    const s = 90 / size(), k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    if (k) { x += k[0]; y += k[1]; clamp(); draw(); e.preventDefault(); } else if (e.key === "+" || e.key === "=") zoomAt(0.7); else if (e.key === "-") zoomAt(-0.7);
  });

  let first = true;
  const ro = new ResizeObserver(() => {
    w = o.box.clientWidth; h = o.box.clientHeight; if (!w || !h) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    if (first) { first = false; fit(...(want || [o.bounds])); }
    draw();
  });
  ro.observe(o.box);
  return { draw, fit, project, unproject, moved: listen(seen), tapped: listen(taps), get z() { return z; }, centre: () => unproject([w / 2, h / 2]), go: ([a, b], to) => { x = wx(a); y = wy(b); z = Math.max(z, to); clamp(); draw(); }, zoom: (f) => zoomAt(f), select: (id) => { sel = id; draw(); }, remove: () => { ro.disconnect(); cancelAnimationFrame(raf); cv.remove(); } };
}

export const shapeOf = (g) => (g.type === "MultiPolygon" ? g.coordinates.flat() : g.coordinates).map((r) => r.map(([a, b]) => [wx(a), wy(b)]));
