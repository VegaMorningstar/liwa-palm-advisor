/* The farm report (dashboard page): everything the satellites and the forecast can say about one farm, under the map.
   A farm is one or more fields the visitor tapped. Numbers of several fields are averaged by their size in hectares.
   Data: site/dash/fields.json, series/<n>.json (scripts/farmwatch/publish.py) and Open-Meteo. Every sentence under "What stands out"
   comes from a rule on those numbers (insights), and each rule only speaks when its number is clear. */
import { S, nf, pc, df, fill, $, $$, hover, head, svg, asTable, nearest, path, fieldChart } from "./charts.js";
import { wx, wy } from "./flat.js";

const R = S.r, D = S.dr, lang = document.documentElement.lang;
const num = (v, d = 0, u = "") => `<bdi dir="ltr">${v < 0 ? "−" : ""}${nf(Math.abs(v), d)}${u}</bdi>`;
const signed = (v, d = 0, u = "") => `<bdi dir="ltr">${v > 0 ? "+" : v < 0 ? "−" : ""}${nf(Math.abs(v), d)}${u}</bdi>`;
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const med = (a) => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (b[n >> 1] + b[(n - 1) >> 1]) / 2 : null; };
const judged = (p) => p.status === "normal" || p.status === "watch" || p.status === "flag";
const km = (a, b) => Math.hypot((a.lon - b.lon) * 102.3, (a.lat - b.lat) * 110.7);

/* ---------------------------------------------------------------- several fields as one farm */
export function merge(ps, packs, dates) {
  const ha = ps.reduce((s, p) => s + p.ha, 0);
  // the average by size of one number; null when the fields that have it cover less than half of the farm
  const by = (get) => { let s = 0, w = 0; ps.forEach((p) => { const v = get(p); if (v != null && isFinite(v)) { s += v * p.ha; w += p.ha; } }); return w >= ha * 0.5 ? s / w : null; };
  const pk = (p) => packs.get(p.id) || {};
  const yr = ps[0].yr.map((_, i) => by((p) => (p.status === "unknown" ? null : p.yr[i])));
  const m = { ps, ha, n: ps.length, id: ps.map((p) => p.id).join(" + "), lon: by((p) => p.lon), lat: by((p) => p.lat), yr, status: ps.length === 1 ? ps[0].status : null,
    loss: by((p) => p.loss), risk: by((p) => p.risk), hot: by((p) => p.hot), zm: by((p) => p.zm), gi: by((p) => p.gi),
    trend: by((p) => (p.trend == null ? null : p.p != null && p.p < 0.05 ? p.trend : 0)) };
  const a = yr.slice(1, 4).filter((v) => v != null), b = yr.slice(-3).filter((v) => v != null);
  m.since = a.length >= 2 && b.length >= 2 && mean(a) > 0.1 ? mean(b) / mean(a) - 1 : null;
  m.rank = by((p) => (pk(p).rk || [])[0]);
  const inn = [0, 1].map((k) => by((p) => (pk(p).in || [])[k]));
  m.in = inn[0] == null ? null : { weak: inn[0], green: inn[1], side: ps.length === 1 ? (pk(ps[0]).in || [])[2] : null };
  const ht = ps.map((p) => pk(p).ht).filter(Boolean);
  m.heat = ht.length ? ht[0].map((_, i) => by((p) => (pk(p).ht || [])[i])) : null;
  if (m.heat && m.heat.filter((v) => v != null).length < 4) m.heat = null;
  // one series: on every date, the fields seen that day, as long as they are most of the farm
  const cols = new Map();
  ps.forEach((p) => {
    const s = pk(p);
    (s.d || []).forEach((d, i) => {
      const c = cols.get(d) || { w: 0, v: 0, uw: 0, u: 0, s: 0, f: 0 };
      c.w += p.ha; c.v += s.v[i] * p.ha; if (s.f[i]) c.f += p.ha;
      if (s.u[i] != null) { c.uw += p.ha; c.u += s.u[i] * p.ha; c.s += s.s[i] * p.ha; }
      cols.set(d, c);
    });
  });
  const full = (share) => [...cols].filter(([, c]) => c.w >= ha * share).sort((x, y) => x[0] - y[0]);
  let use = full(0.8);
  if (use.length < 12) use = full(0.5);
  m.series = { d: use.map(([d]) => d), v: use.map(([, c]) => c.v / c.w), u: use.map(([, c]) => (c.uw ? c.u / c.uw : null)), s: use.map(([, c]) => (c.uw ? c.s / c.uw : null)), f: use.map(([, c]) => (c.f > c.w / 2 ? 1 : 0)) };
  m.last = use.length ? dates[use[use.length - 1][0]] : null;
  return m;
}

/* ---------------------------------------------------------------- what stands out: at most five, the most important first */
export function insights(m, A) {
  const out = [], add = (k, t, go) => out.push({ k, t, go }), P = (v) => nf(Math.abs(v));
  const st = new Set(m.ps.map((p) => p.status)), only = (s) => st.size === 1 && st.has(s);
  if (only("gone")) add("bad", R.f_gone);
  if (only("crop")) add("info", R.f_crop);
  if (only("unknown")) add("info", R.f_thin);
  // bare in the first years, green later: say when the planting appeared, or its ten-year numbers would puzzle the reader
  const first = m.yr.findIndex((v) => v != null && v >= 0.25);
  if (first >= 2 && m.yr.slice(0, first).every((v) => v == null || v < 0.2)) m.from = A.years[first].y;
  // in a farm of several fields an average can hide one bad field: name the ones that need a look
  const look = m.n > 1 && st.size > 1 ? m.ps.filter((p) => ["flag", "watch", "gone"].includes(p.status)) : [];
  if (look.length) add("bad", fill(R.f_some, { n: nf(look.length), all: nf(m.n), ids: `<bdi dir="ltr">${look.slice(0, 6).map((p) => p.id).join(", ")}${look.length > 6 ? " …" : ""}</bdi>` }));
  if (m.ps.some(judged)) {
    const weak = m.loss != null && m.loss >= 0.15, near = m.gi != null && m.gi <= -1.96;
    if (weak) add("bad", fill(near ? R.f_near : R.f_alone, { p: P(m.loss * 100) }), near ? R.do_well : R.do_drip);
    if (weak && m.in && m.in.side) add("bad", fill(R.f_part, { dir: R.dir[m.in.side], p: P(m.in.weak) }), R.do_look);
    if (m.hot != null && m.hot >= A.hot_line) add("warn", fill(R.f_hot, { d: nf(m.hot, 1) }), weak && !near ? "" : R.do_drip);
    if (weak && m.zm != null && m.zm <= -1.5) add("warn", R.f_dry);
    if (m.risk != null && m.risk >= A.watch_line) add("warn", fill(R.f_risk, { p: P(m.risk * 100) }));
    if (m.trend != null && m.trend <= -1) add("warn", fill(R.f_down, { p: nf(Math.abs(m.trend), 1) }));
    if (!out.some((x) => x.k !== "info")) add("good", R.f_ok);
    if (m.trend != null && m.trend >= 1 && !m.from) add("good", fill(R.f_up, { p: nf(m.trend, 1) }));
    if (m.rank != null && m.rank >= 75) add("good", fill(R.f_top, { p: P(m.rank) }));
  }
  const keep = out.slice(0, m.from ? 3 : 4);
  if (m.from) keep.push({ k: "info", t: fill(R.f_new, { y: `<bdi>${m.from}</bdi>` }) });
  if (keep.length < 4 && m.ps.some((p) => ["moderate", "strong", "very_strong"].includes(p.soil))) keep.push({ k: "info", t: R.f_soil });
  keep.push({ k: "ask", t: R.f_miss, go: R.do_test });
  return keep;
}
const MARK = { bad: "!", warn: "!", good: "✓", info: "i", ask: "?" };
export const insightList = (list) => `<ul class="fr-find">${list.map((x) => `<li class="k-${x.k}"><i aria-hidden="true">${MARK[x.k]}</i><p>${x.t}${x.go ? ` <b>${x.go}</b>` : ""}</p></li>`).join("")}</ul>`;

/* ---------------------------------------------------------------- charts */
function yearChart(el, m, A, all) {
  const ys = A.years.map((y) => y.y), liwa = ys.map((_, i) => med(all.filter(judged).map((p) => p.yr[i]).filter((v) => v != null)));
  if (m.yr.filter((v) => v != null).length < 3) { el.hidden = true; return; }
  const W = 520, H = 260, L = 44, RR = 6, T = 14, B = 24, slot = (W - L - RR) / ys.length, bw = Math.min(40, slot * 0.6);
  const max = Math.max(1.05, ...m.yr.filter((v) => v != null), ...liwa) * 1.04, X = (i) => L + (i + 0.5) * slot, Y = (v) => T + (1 - Math.max(0, v) / max) * (H - T - B);
  let g = "";
  for (let q = 0; q <= max; q += 0.25) g += `<line class="g" x1="${L}" x2="${W - RR}" y1="${Y(q)}" y2="${Y(q)}"/><text x="${L - 6}" y="${Y(q) + 4}" text-anchor="end">${Math.round(q * 100)}%</text>`;
  ys.forEach((y, i) => {
    const v = m.yr[i];
    g += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${y}</text>`;
    if (v == null) return;
    g += `<rect class="yb" x="${X(i) - bw / 2}" y="${Y(v)}" width="${bw}" height="${Math.max(1, H - B - Y(v))}" rx="4"/>`;
    const tall = H - B - Y(v) > 26;        // the value stands at the foot of its own bar, clear of the Liwa line, or just above a short bar
    if (tall || i === 0 || i === ys.length - 1) g += `<text class="vl${tall ? " in" : ""}" x="${X(i)}" y="${tall ? H - B - 8 : Y(v) - 6}" text-anchor="middle">${Math.max(0, Math.round(v * 100))}%</text>`;
  });
  g += `<path class="lwl" d="${path(liwa.map((v, i) => [X(i), Y(v)]))}"/>` + liwa.map((v, i) => `<circle class="lwd" cx="${X(i)}" cy="${Y(v)}" r="4"/>`).join("");
  el.innerHTML = head(R.y_t, R.y_p) + `<p class="fw-key"><span><i class="kb"></i>${R.y_me}</span><span><i class="kl"></i>${R.y_liwa}</span></p>` + svg(W, H, R.y_t, g)
    + asTable([S.year, R.y_me, R.y_liwa], ys.map((y, i) => [y, m.yr[i] == null ? "–" : pc(m.yr[i]), pc(liwa[i])]));
  hover($("svg", el), W, (x) => { const i = Math.max(0, Math.min(ys.length - 1, Math.floor((x - L) / slot))); return { html: `<b>${ys[i]}</b><span>${R.y_me}: ${m.yr[i] == null ? "–" : pc(m.yr[i])}</span><span>${R.y_liwa}: ${pc(liwa[i])}</span>` }; });
}

function lineChart(el, m, A) {
  const draw = (years) => {
    fieldChart(el, { id: m.id }, m.series, A.dates, { W: 520, H: 260, years, title: R.l_t, sub: R.l_p });
    if (el.hidden) return;
    const bar = document.createElement("div");
    bar.className = "fr-seg"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", R.l_t);
    [[0, R.l_10], [2, R.l_2]].forEach(([y, t]) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = t; b.dataset.y = y; b.setAttribute("aria-pressed", y === years);
      b.addEventListener("click", () => { draw(y); $(`[data-y="${y}"]`, el).focus(); });
      bar.append(b);
    });
    $("figcaption", el).after(bar);
  };
  draw(0);
}

/* the farm from above: the satellite picture, the change in 20 m squares, the outlines and their numbers */
function insideMap(el, m, A, feats, where) {
  if (!m.in) { el.hidden = true; return; }
  const W = 640, H = 420, dpr = Math.min(2, devicePixelRatio || 1), same = Math.max(0, 100 - m.in.weak - m.in.green);
  const cv = document.createElement("canvas");
  cv.width = W * dpr; cv.height = H * dpr; cv.setAttribute("role", "img");
  cv.setAttribute("aria-label", `${R.in_t}: ${R.in_weak} ${nf(m.in.weak)}%, ${R.in_same} ${nf(same)}%, ${R.in_green} ${nf(m.in.green)}%`);
  const c = cv.getContext("2d");
  c.direction = "ltr"; c.scale(dpr, dpr); c.fillStyle = "#c9ab7c"; c.fillRect(0, 0, W, H);
  const rings = feats.map((f) => (f.geometry.type === "MultiPolygon" ? f.geometry.coordinates.flat() : f.geometry.coordinates).map((r) => r.map(([a, b]) => [wx(a), wy(b)])));
  const pts = rings.flat(2), lim = (k, f) => pts.reduce((v, p) => f(v, p[k]), pts[0][k]), x0 = lim(0, Math.min), x1 = lim(0, Math.max), y0 = lim(1, Math.min), y1 = lim(1, Math.max);
  const s = Math.min(W * 0.8 / (x1 - x0), H * 0.8 / (y1 - y0), 256 * 2 ** 17.4), ox = W / 2 - (x0 + x1) / 2 * s, oy = H / 2 - (y0 + y1) / 2 * s, X = (v) => v * s + ox, Y = (v) => v * s + oy;
  const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; setTimeout(() => ok(null), 9000); });
  const cover = (z) => { const n = 2 ** z, t = []; for (let i = Math.floor(-ox / s * n); i <= Math.floor((W - ox) / s * n); i++) for (let j = Math.floor(-oy / s * n); j <= Math.floor((H - oy) / s * n); j++) t.push([i, j, n]); return t; };
  const put = (list, url) => Promise.all(list.map(([i, j]) => load(url(i, j)))).then((ims) => ims.forEach((im, k) => { const [i, j, n] = list[k]; if (im) c.drawImage(im, X(i / n), Y(j / n), s / n + 0.5, s / n + 0.5); }));
  // the aerial photo is only the ground to find your way by; the project's own Sentinel-2 picture lies under it in case it cannot load
  const sharp = Math.max(14, Math.min(17, Math.round(Math.log2(s / 256) + 0.5)));
  const outline = (r) => r.forEach((q) => { q.forEach(([a, b], i) => (i ? c.lineTo(X(a), Y(b)) : c.moveTo(X(a), Y(b)))); c.closePath(); });
  const words = (t, x, y, size = 15) => { c.font = `700 ${size}px system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round"; c.lineWidth = 4; c.strokeStyle = "#12181b"; c.strokeText(t, x, y); c.fillStyle = "#fff"; c.fillText(t, x, y); };
  (async () => {
    await put(cover(13), (i, j) => `${where.tiles}satellite/13/${i}/${j}.webp`);
    await put(cover(sharp), (i, j) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${sharp}/${j}/${i}`);
    const hit = A.inside.parts.filter((q) => X(wx(q.corners[0][0])) < W && X(wx(q.corners[2][0])) > 0 && Y(wy(q.corners[0][1])) < H && Y(wy(q.corners[2][1])) > 0);
    const ims = await Promise.all(hit.map((q) => load(where.dash + q.file)));
    c.save(); c.beginPath(); rings.forEach(outline); c.clip("evenodd");
    c.imageSmoothingEnabled = false; c.globalAlpha = 0.66;
    hit.forEach((q, i) => { const a = q.corners[0], b = q.corners[2]; if (ims[i]) c.drawImage(ims[i], X(wx(a[0])), Y(wy(a[1])), (wx(b[0]) - wx(a[0])) * s, (wy(b[1]) - wy(a[1])) * s); });
    c.restore();
    rings.forEach((r) => { c.beginPath(); outline(r); c.lineWidth = 5; c.strokeStyle = "#12181b"; c.stroke(); c.lineWidth = 2.5; c.strokeStyle = "#fff"; c.stroke(); });
    if (feats.length > 1) feats.forEach((f) => words(f.properties.id, X(wx(f.properties.lon)), Y(wy(f.properties.lat))));
    const metre = s / (40075016.686 * Math.cos(m.lat * Math.PI / 180)), len = [5000, 2000, 1000, 500, 200, 100, 50, 20].find((d) => d * metre < W * 0.28) || 20;
    c.fillStyle = "#12181bd9"; c.fillRect(12, H - 44, len * metre + 24, 32); c.fillStyle = "#fff"; c.fillRect(24, H - 20, len * metre, 3);
    c.font = "600 14px system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(len >= 1000 ? `${len / 1000} km` : `${len} m`, 24 + len * metre / 2, H - 32);
    c.fillStyle = "#12181bd9"; c.beginPath(); c.arc(W - 30, 30, 19, 0, 7); c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.moveTo(W - 30, 14); c.lineTo(W - 24, 28); c.lineTo(W - 36, 28); c.fill(); c.font = "700 12px system-ui, sans-serif"; c.fillText("N", W - 30, 38);
  })();
  const seg = (k, v) => (v >= 0.5 ? `<i class="${k}" style="flex:${v}"></i>` : ""), key = (k, t, v) => `<span><i class="${k}"></i>${t} ${num(v, 0, "%")}</span>`;
  el.innerHTML = head(R.in_t, R.in_p);
  el.append(cv);
  el.insertAdjacentHTML("beforeend", `<div class="fr-bar" aria-hidden="true">${seg("in-w", m.in.weak)}${seg("in-s", same)}${seg("in-g", m.in.green)}</div><p class="fw-key">${key("in-w", R.in_weak, m.in.weak)}${key("in-s", R.in_same, same)}${key("in-g", R.in_green, m.in.green)}</p><p class="fw-s">Imagery © Esri, Maxar, Earthstar Geographics</p>`);
}

function neighbours(el, m, all) {
  const mine = new Set(m.ps.map((p) => p.id)), list = all.filter((p) => !mine.has(p.id) && km(p, m) <= 2.5);
  if (list.length < 5) { el.hidden = true; return; }
  const count = ["flag", "watch", "gone", "normal", "crop", "unknown"].map((s) => [s, list.filter((p) => p.status === s).length]).filter((x) => x[1]);
  el.innerHTML = head(R.n_t, fill(R.n_p, { n: nf(list.length) }))
    + `<div class="fr-bar tall" role="img" aria-label="${count.map(([s, n]) => `${S["s_" + s]} ${nf(n)}`).join(", ")}">${count.map(([s, n]) => `<i class="b-${s}" style="flex:${n}"></i>`).join("")}</div>
    <ul class="fr-count">${count.map(([s, n]) => `<li><i class="fw-dot s-${s}" aria-hidden="true"></i><span>${S["s_" + s]}</span><b>${nf(n)}</b></li>`).join("")}</ul>`;
}

function heatChart(el, m, A) {
  if (!m.heat) { el.hidden = true; return; }
  const ys = A.years.map((y) => y.y).slice(0, m.heat.length), v = m.heat, W = 340, H = 210, L = 34, RR = 6, T = 14, B = 24, slot = (W - L - RR) / ys.length, bw = slot * 0.62;
  const top = Math.max(1.5, ...v.filter((q) => q != null).map(Math.abs)) * 1.15, st = top > 5 ? 4 : top > 2.5 ? 2 : 1, X = (i) => L + (i + 0.5) * slot, Y = (q) => T + (1 - (q + top) / (2 * top)) * (H - T - B);
  let g = "";
  for (let q = -Math.floor(top / st) * st; q <= top; q += st) g += `<line class="${q ? "g" : "g zero"}" x1="${L}" x2="${W - RR}" y1="${Y(q)}" y2="${Y(q)}"/><text x="${L - 5}" y="${Y(q) + 4}" text-anchor="end">${q > 0 ? "+" : q < 0 ? "−" : ""}${Math.abs(q)}°</text>`;
  ys.forEach((y, i) => {
    if (v[i] != null) g += `<rect class="${v[i] >= 0 ? "cool" : "warm"}" x="${X(i) - bw / 2}" y="${Math.min(Y(0), Y(v[i]))}" width="${bw}" height="${Math.max(1.5, Math.abs(Y(v[i]) - Y(0)))}" rx="3"/>`;
    if (i % 3 === 0) g += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${y}</text>`;
  });
  const word = (q) => (q == null ? "–" : `${num(Math.abs(q), 1, " °C")} ${q >= 0 ? R.cooler : R.warmer}`);
  el.innerHTML = head(R.h_t, R.h_p) + `<p class="fw-key"><span><i class="cool"></i>${R.cooler}</span><span><i class="warm"></i>${R.warmer}</span></p>` + svg(W, H, R.h_t, g) + asTable([S.year, "°C"], ys.map((y, i) => [y, word(v[i])]));
  hover($("svg", el), W, (x) => { const i = Math.max(0, Math.min(ys.length - 1, Math.floor((x - L) / slot))); return { html: `<b>${ys[i]}</b>${word(v[i])}` }; });
}

/* ---------------------------------------------------------------- weather and water: live, at the farm's own place */
const cache = new Map();
function fetched(u) {
  if (!cache.has(u)) cache.set(u, fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).catch((e) => { cache.delete(u); throw e; }));
  return cache.get(u);
}
function weather(el, m, A, at, alive) {
  const h = A.hazards, ms = Object.keys(h.models);
  el.innerHTML = head(R.wx_t, R.wx_p) + "<p>…</p>";
  const day = new Intl.DateTimeFormat(lang === "ar" ? "ar-AE-u-nu-latn" : lang, { weekday: "short", timeZone: "UTC" });
  fetched(`https://api.open-meteo.com/v1/forecast?${at}&forecast_days=7&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation&models=${ms.join(",")}`).then((j) => {
    if (!alive()) return;
    const q = j.hourly, get = (f, k, d) => q[`${f}_${k}`].slice(d * 24, d * 24 + 24).filter((v) => v != null), avg = (f) => mean(ms.map((k) => f(k, h.models[k])).filter((v) => v != null && isFinite(v)));
    const here = new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 16), now = Math.max(0, q.time.filter((t) => t <= here).length - 1);
    // the same corrections as the bot's warnings: each model's usual error, and how Liwa differs (data/fao_constants.yaml)
    const thi = (k) => q["temperature_2m_" + k].map((t, i) => 0.8 * t + q["relative_humidity_2m_" + k][i] / 100 * (t - 14.4) + 46.4);
    const danger = (d) => d < 3 && avg((k, o) => Math.max(...thi(k).slice(d * 24, d * 24 + 24)) - o.day - h.liwa.day) >= h.animals_thi_day - h.margin.animals
      && avg((k, o) => Math.min(...thi(k).slice(d * 24 + 19, d * 24 + 32)) - o.night - h.liwa.night) >= h.animals_thi_night - h.margin.animals;
    const whole = (a, f) => (a.length >= 20 ? f(a) : null);
    const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => ms.some((k) => get("temperature_2m", k, d).length >= 20)).map((d) => ({
      name: day.format(new Date(q.time[d * 24].slice(0, 10) + "T00:00:00Z")), bad: danger(d),
      hi: avg((k, o) => whole(get("temperature_2m", k, d), (a) => Math.max(...a) - o.tmax - h.liwa.tmax)),
      lo: avg((k) => whole(get("temperature_2m", k, d), (a) => Math.min(...a))),
      rain: avg((k) => whole(get("precipitation", k, d), (a) => a.reduce((x, y) => x + y, 0))) }));
    const at0 = (f) => avg((k) => q[f + "_" + k][now]), hi = Math.max(...days.map((d) => d.hi)), lo = Math.min(...days.map((d) => d.lo)), span = Math.max(1, hi - lo);
    const box = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;
    el.innerHTML = head(R.wx_t, R.wx_p) + `<dl class="fr-now">${box(R.now, num(at0("temperature_2m"), 0, " °C"))}${box(R.hum, num(at0("relative_humidity_2m"), 0, "%"))}${box(R.wind, num(at0("wind_speed_10m"), 0, " km/h"))}</dl>
      <ol class="fr-days">${days.map((d) => `<li${d.bad ? ' class="bad"' : ""}><b>${d.name}</b><span><span class="sr-only">${R.lo} </span>${num(d.lo, 0, "°")}</span><i dir="ltr" aria-hidden="true"><i style="left:${(d.lo - lo) / span * 100}%;right:${(hi - d.hi) / span * 100}%"></i></i><span><span class="sr-only">${R.hi} </span>${num(d.hi, 0, "°")}</span>${d.rain >= 0.5 || d.bad ? `<small>${d.rain >= 0.5 ? `${R.rain} ${num(d.rain, 0, " mm")} ` : ""}${d.bad ? R.animals : ""}</small>` : ""}</li>`).join("")}</ol>`;
  }).catch(() => { if (alive()) el.innerHTML = head(R.wx_t, S.w_off); });
}
function waterNeed(el, at, alive) {
  el.innerHTML = head(R.wn_t, R.wn_p) + "<p>…</p>";
  fetched(`https://api.open-meteo.com/v1/forecast?${at}&models=ecmwf_ifs025&daily=et0_fao_evapotranspiration&past_days=7&forecast_days=7`).then((j) => {
    if (!alive()) return;
    const e = j.daily.et0_fao_evapotranspiration.map((x) => x * 0.95), d = j.daily.time, sum = (a) => a.reduce((x, y) => x + y, 0), a = sum(e.slice(0, 7)), b = sum(e.slice(7)), ch = (b - a) / a * 100;
    const W = 340, H = 190, L = 26, RR = 4, T = 14, B = 26, slot = (W - L - RR) / e.length, bw = slot * 0.66, max = Math.max(...e) * 1.12, Y = (q) => T + (1 - q / max) * (H - T - B), st = max > 8 ? 4 : 2;
    let g = "";
    for (let q = 0; q <= max; q += st) g += `<line class="g" x1="${L}" x2="${W - RR}" y1="${Y(q)}" y2="${Y(q)}"/><text x="${L - 5}" y="${Y(q) + 4}" text-anchor="end">${q}</text>`;
    e.forEach((q, i) => { g += `<rect class="${i < 7 ? "wa" : "wb"}" x="${L + (i + 0.5) * slot - bw / 2}" y="${Y(q)}" width="${bw}" height="${H - B - Y(q)}" rx="3"/>`; });
    g += `<text x="${L + 3.5 * slot}" y="${H - 8}" text-anchor="middle">${R.wn_past}</text><text class="vl" x="${L + 10.5 * slot}" y="${H - 8}" text-anchor="middle">${R.wn_next}</text>`;
    el.innerHTML = head(R.wn_t, R.wn_p) + svg(W, H, R.wn_t, g) + `<p class="fr-sum"><b>${fill(R.wn_sum, { mm: num(b), m3: num(b * 10) })}</b> ${Math.abs(ch) < 5 ? S.w_same : fill(ch > 0 ? S.w_more : S.w_less, { p: nf(Math.abs(ch)) })}</p>`;
    hover($("svg", el), W, (x) => { const i = Math.max(0, Math.min(e.length - 1, Math.floor((x - L) / slot))); return { html: `<b>${df(d[i])}</b>${num(e[i], 1, " mm")}` }; });
  }).catch(() => { if (alive()) el.innerHTML = head(R.wn_t, S.w_off); });
}

/* ---------------------------------------------------------------- what joining adds: the example chart is plainly marked as invented */
function joinPanel(href) {
  const v = [4.6, 4.8, 5.0, 5.1, 5.2, 5.5], W = 300, H = 124, X = (i) => 40 + i * 49, Y = (q) => 14 + (1 - (q - 4.2) / 1.6) * 84, line = (q) => `<line class="g" x1="30" x2="294" y1="${Y(q)}" y2="${Y(q)}"/><text x="25" y="${Y(q) + 4}" text-anchor="end">${q}</text>`;
  return `<h3>${R.s_t}</h3><p class="sub">${R.s_p}</p><div class="fr-join"><table><thead><tr><th scope="col">${R.s_now}</th><th scope="col">${R.s_with}</th></tr></thead><tbody>${R.s_rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody></table>
    <figure class="fr-ex"><figcaption><b>${R.s_ex}</b><span>${R.s_ex_p}</span></figcaption>${svg(W, H, R.s_ex, `${line(4.5)}${line(5.5)}<path class="exl" d="${path(v.map((q, i) => [X(i), Y(q)]))}"/>${v.map((q, i) => `<circle class="exd" cx="${X(i)}" cy="${Y(q)}" r="4"/>`).join("")}<text x="294" y="${H - 4}" text-anchor="end">dS/m</text>`)}</figure></div>
    <a class="btn btn-primary" target="_blank" rel="noopener" href="${href}"><svg aria-hidden="true"><use href="#i-chat"/></svg>${R.s_go}</a>`;
}

/* ---------------------------------------------------------------- put together */
export function placeName(p, places) {
  const q = places && places.length ? nearest(places, (x) => km(x, p)) : null;
  return q && km(q, p) <= 8 ? (lang === "ar" || lang === "ur" ? q.ar : q.en) : "";
}
export function kpis(m, A) {
  const out = [], t = (cls, k, v, p) => out.push(`<div class="${cls}"><span>${k}</span><b>${v}</b><small>${p}</small></div>`);
  if (m.loss != null) t(m.loss >= 0.15 ? "bad" : m.loss <= -0.05 ? "good" : "", R.k_now, signed(Math.round(-m.loss * 100), 0, "%"), R.k_now_p);
  if (m.since != null) t(m.since <= -0.2 ? "bad" : m.since >= 0.1 ? "good" : "", R.k_since, signed(Math.round(m.since * 100), 0, "%"), R.k_since_p);
  if (m.rank != null) t("", R.k_rank, num(m.rank, 0, "%"), R.k_rank_p);
  if (m.risk != null && m.status !== "gone" && m.status !== "crop") t(m.risk >= A.watch_line ? "warn" : "", R.k_risk, pc(m.risk), R.k_risk_p);
  if (m.hot == null) t("off", R.k_heat, "–", R.k_small);
  else t(m.hot >= A.hot_line ? "warn" : "", R.k_heat, `${num(Math.abs(m.hot), 1, " °C")}${Math.abs(m.hot) < 0.05 ? "" : ` <em>${m.hot >= 0 ? R.warmer : R.cooler}</em>`}`, R.k_heat_p);
  return out.join("");
}

/* o: { box, m, A, all, feats, places, where: {tiles, dash}, href, chip, saved, on: {add, remove, save} } */
export function report(o) {
  const { box, m, A } = o, token = String(Math.random()), alive = () => box.dataset.t === token, place = placeName(m, o.places), ha = (v) => fill(S.ha, { ha: nf(v, 1) });
  box.dataset.t = token; box.hidden = false;
  const btn = (k, t) => `<button type="button" class="btn-small" data-do="${k}">${t}</button>`, card = (id) => `<figure class="fw-card" id="${id}"></figure>`;
  box.innerHTML = `<div class="wrap fw-wrap">
    <header class="fr-head"><div><p class="fr-kick">${R.t}</p><h2 tabindex="-1">${o.own ? D.mine : m.n === 1 ? fill(S.field, { id: m.id }) : fill(R.t_many, { n: nf(m.n) })}</h2>
      <p class="fr-meta">${o.chip}<span>${ha(m.ha)}</span>${place ? `<span>${fill(R.near_to, { p: place })}</span>` : ""}${m.last ? `<span>${df(m.last)}</span>` : ""}</p></div>
      <div class="fr-acts">${btn("draw", o.own ? D.edit : D.fix)}${o.own ? btn("geo", D.geo) : btn("add", "+ " + R.add) + btn("save", o.saved ? R.saved : R.save)}${btn("csv", R.dl)}${btn("print", R.print)}${btn("link", R.share)}</div></header>
    <p class="fr-note">${o.own ? `${fill(D.note, { n: nf(m.n) })} ${o.own.seen < 0.9 ? fill(D.seen, { p: nf(o.own.seen * 100) }) : ""} ${D.priv}` : R.note}</p>
    ${m.n > 1 && !o.own ? `<p class="fr-fields"><b>${R.fields_t}:</b> ${m.ps.map((p) => `<span class="fr-f"><i class="fw-dot s-${p.status}" aria-hidden="true"></i>${p.id} · ${ha(p.ha)}<button type="button" data-rm="${p.id}" aria-label="${fill(R.remove, { id: p.id })}">×</button></span>`).join(" ")}</p>` : ""}
    <div class="fr-kpi">${kpis(m, A)}</div>
    <div class="fr-grid two"><section class="fw-card fr-stand"><h3>${R.find_t}</h3>${insightList(insights(m, A))}</section>${card("r-in")}</div>
    <div class="fr-grid two">${card("r-year")}${card("r-line")}</div>
    <div class="fr-grid four">${card("r-wx")}${card("r-wn")}${card("r-near")}${card("r-heat")}</div>
    <section class="fw-card fr-signup">${joinPanel(o.href)}</section><p class="fw-s">${R.src}</p></div>`;
  const el = (id) => $("#" + id, box), at = `latitude=${m.lat.toFixed(2)}&longitude=${m.lon.toFixed(2)}&timezone=Asia%2FDubai`;
  yearChart(el("r-year"), m, A, o.all); lineChart(el("r-line"), m, A); insideMap(el("r-in"), m, A, o.feats, o.where);
  neighbours(el("r-near"), m, o.all); heatChart(el("r-heat"), m, A); weather(el("r-wx"), m, A, at, alive); waterNeed(el("r-wn"), at, alive);
  $$("[data-rm]", box).forEach((b) => b.addEventListener("click", () => o.on.remove(b.dataset.rm)));
  const act = {
    draw: () => o.draw(),
    geo: () => {
      const g = { type: "FeatureCollection", features: [{ type: "Feature", properties: { hectares: +m.ha.toFixed(2), fields: m.ps.map((p) => p.id), source: "drawn by the farm on the map" }, geometry: o.feats[0].geometry }] };
      const a = document.createElement("a"), u = URL.createObjectURL(new Blob([JSON.stringify(g)], { type: "application/geo+json" })); a.href = u; a.download = "my-farm-boundary.geojson"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
    },
    add: () => o.on.add(),
    save: (b) => { o.on.save(); b.textContent = R.saved; },
    print: () => { const h = document.documentElement; h.classList.add("print-farm"); window.print(); h.classList.remove("print-farm"); },
    link: async (b) => { try { await navigator.clipboard.writeText(location.href); b.textContent = S.copied; } catch (_) { b.textContent = location.href; } },
    csv: () => {
      const s = m.series, v = (x) => (x == null ? "" : (x / 1000).toFixed(3));
      const rows = [["date", "ndvi", "usual", "usual_spread", "weaker_than_usual"], ...s.d.map((d, i) => [A.dates[d], v(s.v[i]), v(s.u[i]), v(s.s[i]), s.f[i]])];
      const a = document.createElement("a"), u = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
      a.href = u; a.download = `liwa-${m.ps.map((p) => p.id).join("-").slice(0, 60)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
    },
  };
  $$("[data-do]", box).forEach((b) => b.addEventListener("click", () => act[b.dataset.do](b)));
}
