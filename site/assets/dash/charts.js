/* The dashboard's charts, drawn as plain SVG. Every chart has a spoken name, a hover or tap read-out,
   and, where it carries more than one series, a table with the same numbers. */
export const ST = JSON.parse(document.getElementById("strings").textContent), S = ST.fw;
const lang = document.documentElement.lang, loc = lang === "ar" ? "ar-AE-u-nu-latn" : lang;
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const nf = (v, d = 0) => new Intl.NumberFormat(loc, { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
export const pc = (v, d = 0) => `<bdi dir="ltr">${nf(v * 100, d)}%</bdi>`;
export const df = (iso) => new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
export const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
export const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

const tip = document.createElement("div");
tip.className = "fw-tip"; tip.hidden = true; document.body.append(tip);
export function showTip(e, html) {
  tip.innerHTML = html; tip.hidden = false;
  tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, e.clientX - tip.offsetWidth / 2)) + "px";
  tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 14) + "px";
}
export const hideTip = () => { tip.hidden = true; };
addEventListener("scroll", hideTip, { passive: true });

/* pick(x in chart units) -> { x?, html }. Works with a mouse and with a finger. */
export function hover(svg, W, pick) {
  const cross = svg.querySelector(".x");
  const move = (e) => {
    const r = svg.getBoundingClientRect(), hit = pick((e.clientX - r.left) / r.width * W);
    if (cross && hit.x != null) { cross.setAttribute("x1", hit.x); cross.setAttribute("x2", hit.x); cross.style.opacity = 1; }
    showTip(e, hit.html);
  };
  svg.addEventListener("pointermove", move); svg.addEventListener("pointerdown", move);
  svg.addEventListener("pointerleave", () => { hideTip(); if (cross) cross.style.opacity = 0; });
}
export const path = (pts) => pts.map((q, i) => `${i ? "L" : "M"}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join("");
export const nearest = (list, d) => list.reduce((a, q) => (d(q) < d(a) ? q : a));
export const head = (t, p) => `<figcaption><b>${t}</b><span>${p}</span></figcaption>`;
export const svg = (W, H, label, inner) => `<svg viewBox="0 0 ${W} ${H}" dir="ltr" role="img" aria-label="${label}">${inner}</svg>`;
export const asTable = (cols, rows) => `<details class="xp fw-tab"><summary>${S.as_table}</summary><div class="fw-scroll"><table class="fw-table"><thead><tr>${cols.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td class="n">${c}</td>` : `<th scope="row">${c}</th>`)).join("")}</tr>`).join("")}</tbody></table></div></details>`;

/* ---------------------------------------------------------------- ten years of one field. o: { W, H, years (only the last n), title, sub } */
export function fieldChart(box, p, s, dates, o = {}) {
  if (!s || s.v.length < 4) { box.hidden = true; return; }
  if (o.years) {
    const end = dates[s.d[s.d.length - 1]], from = `${+end.slice(0, 4) - o.years}${end.slice(4)}`, k = s.d.findIndex((i) => dates[i] >= from);
    s = Object.fromEntries(["d", "v", "u", "s", "f"].map((q) => [q, s[q].slice(k)]));
  }
  const W = o.W || 340, H = o.H || 170, L = 30, R = 8, T = 8, B = 22, day = 864e5;
  const t = s.d.map((i) => Date.parse(dates[i] + "T00:00:00Z")), v = s.v.map((x) => x / 1000);
  const u = s.u.map((x) => (x == null ? null : x / 1000)), sp = s.s.map((x) => (x == null ? null : x / 1000));
  const last = v.length - 1, t0 = o.years ? t[0] - 15 * day : Date.UTC(2017, 0, 1), t1 = t[last] + 30 * day;
  const hi = Math.max(0.2, ...v, ...u.map((x, i) => (x == null ? 0 : x + 1.5 * sp[i]))) * 1.04, lo = Math.min(0.06, ...v);
  const X = (q) => L + (q - t0) / (t1 - t0) * (W - L - R), Y = (q) => T + (1 - (q - lo) / (hi - lo)) * (H - T - B);
  const k = t.map((_, i) => i).filter((i) => u[i] != null), edge = (i, sign) => [X(t[i]), Y(Math.max(lo, u[i] + sign * 1.5 * sp[i]))];
  const band = k.length > 1 ? path(k.map((i) => edge(i, 1))) + path([...k].reverse().map((i) => edge(i, -1))).replace("M", "L") + "Z" : "";
  const step = hi - lo > 0.35 ? 0.2 : 0.1;
  let g = "";
  for (let q = Math.ceil(lo / step) * step; q < hi; q += step) g += `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(q)}" y2="${Y(q)}"/><text x="${L - 5}" y="${Y(q) + 3.5}" text-anchor="end">${q.toFixed(1)}</text>`;
  if (o.years) {
    const a = new Date(t0), mon = new Intl.DateTimeFormat(loc, { month: "short", year: "numeric", timeZone: "UTC" });
    for (let q = Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 1), n = 1; q < t1 - 40 * day; n += 4, q = Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, 1)) g += `<text x="${X(q)}" y="${H - 6}">${mon.format(q)}</text>`;
  } else for (let y = 2017; Date.UTC(y, 0, 1) < t1; y += o.W ? 1 : 3) g += `<text x="${X(Date.UTC(y, 0, 1)) + 1}" y="${H - 6}">${y}</text>`;
  const alt = fill(S.chart_alt, { id: p.id, a: df(dates[s.d[0]]), b: df(dates[s.d[last]]), v: nf(v[last], 2), u: u[last] == null ? "–" : nf(u[last], 2) });
  box.innerHTML = head(o.title || S.chart_t, o.sub || S.chart_p) + svg(W, H, alt, `${g}<path class="band" d="${band}"/><path class="ln" d="${path(v.map((q, i) => [X(t[i]), Y(q)]))}"/>${v.map((q, i) => (s.f[i] ? `<circle class="bad" cx="${X(t[i])}" cy="${Y(q)}" r="3"/>` : "")).join("")}<circle class="end" cx="${X(t[last])}" cy="${Y(v[last])}" r="3.5"/><line class="x" y1="${T}" y2="${H - B}"/>`) + `<p class="fw-s">NDVI</p>`;
  hover($("svg", box), W, (x) => {
    const i = nearest(t.map((_, q) => q), (q) => Math.abs(X(t[q]) - x));
    return { x: X(t[i]), html: `<b>${df(dates[s.d[i]])}</b>NDVI ${nf(v[i], 2)}${u[i] == null ? "" : `<small>${S.usual}: ${nf(Math.max(0, u[i] - 1.5 * sp[i]), 2)}–${nf(u[i] + 1.5 * sp[i], 2)}</small>`}` };
  });
}

/* ---------------------------------------------------------------- the whole oasis */
export function regionCharts(A) {
  years(A); gone(A); water(A);
}
/* hectares by how green, year by year: stacked columns, one hue from full to bare */
function years(A) {
  const keys = ["full", "part", "weak", "bare"], C = { full: "#0f7a52", part: "#5fb98a", weak: "#b9dcc6", bare: "#d9d2c4" };
  const D = A.years, W = 720, H = 260, L = 50, R = 6, T = 10, B = 24, slot = (W - L - R) / D.length, bw = Math.min(46, slot * 0.62);
  const max = Math.max(...D.map((y) => keys.reduce((s, k) => s + y[k], 0))) * 1.04, st = max > 15000 ? 5000 : max > 6000 ? 2500 : 1000;
  const X = (i) => L + (i + 0.5) * slot, Y = (v) => T + (1 - v / max) * (H - T - B);
  let g = "";
  for (let q = 0; q < max; q += st) g += `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(q)}" y2="${Y(q)}"/><text x="${L - 6}" y="${Y(q) + 4}" text-anchor="end">${nf(q)}</text>`;
  D.forEach((y, i) => {
    let a = 0;
    keys.forEach((k) => { const h = Y(a) - Y(a + y[k]); g += `<rect x="${X(i) - bw / 2}" y="${Y(a + y[k]) + 1}" width="${bw}" height="${Math.max(0, h - 2)}" rx="2" fill="${C[k]}"/>`; a += y[k]; });
    g += `<text x="${X(i)}" y="${H - 7}" text-anchor="middle">${y.y}</text>`;
  });
  const el = $("#c-years");
  el.innerHTML = head(S.cy_t, S.cy_p) + `<p class="fw-key">${keys.map((k) => `<span><i style="background:${C[k]}"></i>${S["b_" + k]}</span>`).join("")}</p>` + svg(W, H, S.cy_t, g) + asTable([S.year, ...keys.map((k) => S["b_" + k])], D.map((y) => [y.y, ...keys.map((k) => nf(y[k]))]));
  hover($("svg", el), W, (x) => { const i = Math.max(0, Math.min(D.length - 1, Math.floor((x - L) / slot))); return { html: `<b>${D[i].y}</b>` + keys.map((k) => `<span>${S["b_" + k]}: ${fill(S.ha, { ha: nf(D[i][k]) })}</span>`).join("") }; });
}
/* fields that lost their plants, by the last year they were green */
function gone(A) {
  const d = Object.entries(A.gone_by_year).filter(([y]) => +y < A.years[A.years.length - 1].y), W = 340, H = 200, L = 8, T = 18, B = 22;
  const max = Math.max(1, ...d.map((x) => x[1])) * 1.1, w = (W - L * 2) / d.length, Y = (v) => T + (1 - v / max) * (H - T - B);
  $("#c-gone").innerHTML = head(S.cg_t, fill(S.cg_p, { n: nf(A.counts.gone || 0) })) + svg(W, H, `${S.cg_t}: ${d.map((x) => x.join(" ")).join(", ")}`,
    `<line class="g" x1="${L}" x2="${W - L}" y1="${H - B}" y2="${H - B}"/>` + d.map(([y, v], i) => `<rect x="${L + i * w + w * 0.19}" y="${Y(v)}" width="${w * 0.62}" height="${H - B - Y(v)}" rx="3" fill="#e34948"/><text x="${L + (i + 0.5) * w}" y="${Y(v) - 5}" text-anchor="middle" class="vl">${nf(v)}</text><text x="${L + (i + 0.5) * w}" y="${H - 6}" text-anchor="middle">${y}</text>`).join(""));
}
/* weekly water need of mature palms through the last year: 0.95 x ET0, FAO Paper 56 */
function water(A) {
  const el = $("#c-water"), w = A.water;
  if (!w || w.length < 10) { el.hidden = true; return; }
  const W = 340, H = 200, L = 28, R = 8, T = 14, B = 22, n = w.length - 1, max = Math.max(...w.map((x) => x[1])) * 1.12;
  const X = (i) => L + i / n * (W - L - R), Y = (v) => T + (1 - v / max) * (H - T - B);
  const month = (iso) => new Intl.DateTimeFormat(loc, { month: "short", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
  let g = "";
  for (let q = 0; q <= max; q += 20) g += `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(q)}" y2="${Y(q)}"/><text x="${L - 5}" y="${Y(q) + 4}" text-anchor="end">${q}</text>`;
  [0, 13, 26, 39].forEach((i) => { if (w[i]) g += `<text x="${X(i)}" y="${H - 6}">${month(w[i][0])}</text>`; });
  el.innerHTML = head(S.cw_t, S.cw_p) + svg(W, H, S.cw_t, `${g}<path class="wl" d="${path(w.map((x, i) => [X(i), Y(x[1])]))}"/><circle class="we" cx="${X(n)}" cy="${Y(w[n][1])}" r="4"/><text class="vl" x="${X(n)}" y="${Y(w[n][1]) + 20}" text-anchor="end">${S.cw_now}: ${nf(w[n][1])}</text><line class="x" y1="${T}" y2="${H - B}"/>`);
  hover($("svg", el), W, (x) => { const i = Math.max(0, Math.min(n, Math.round((x - L) / (W - L - R) * n))); return { x: X(i), html: `<b>${df(w[i][0])}</b>${nf(w[i][1])} mm` }; });
}

/* ---------------------------------------------------------------- how far to trust it */
export function trustCharts(A) {
  const b = A.backtest, cur = b.watch, tile = (t, v, p) => `<div><span>${t}</span><b>${v}</b><small>${p}</small></div>`;
  $("#fw-trust").textContent = fill(S.tr_p, { a: b.from.slice(0, 4), b: b.to.slice(0, 4), n: nf(b.cases) });
  $("#fw-tiles").innerHTML = tile(S.t_conf, pc(b.flags_still_weak), fill(S.t_conf_p, { n: nf(b.flags_checked) })) + tile(S.t_auc, pc(b.auc), S.t_auc_p)
    + tile(S.t_prec, pc(cur.precision), fill(S.t_prec_p, { x: nf(cur.times_better_than_chance, 1) })) + tile(S.t_rec, pc(b.warned_before), fill(S.t_rec_p, { n: nf(b.median_lead_months || 0) }));
  const W = 340, H = 250, L = 44, R = 12, T = 10, B = 38, X = (v, m) => L + v / m * (W - L - R), Y = (v, m) => T + (1 - v / m) * (H - T - B), top = (a) => Math.min(1, Math.ceil(Math.max(...a) * 5 + 0.01) / 5);
  const axes = (m, n, xt, yt) => {
    let g = "";
    for (let i = 0; i <= 4; i++) g += `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(n * i / 4, n)}" y2="${Y(n * i / 4, n)}"/><text x="${L - 5}" y="${Y(n * i / 4, n) + 4}" text-anchor="end">${nf(n * i / 4 * 100)}%</text><text x="${X(m * i / 4, m)}" y="${H - B + 15}" text-anchor="middle">${nf(m * i / 4 * 100)}%</text>`;
    return g + `<text class="ax" x="${(L + W - R) / 2}" y="${H - 5}" text-anchor="middle">${xt}</text><text class="ax" transform="translate(11 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${yt}</text>`;
  };
  /* said against happened */
  const rel = b.reliability, m = top(rel.flatMap((r) => [r.said, r.happened])), e1 = $("#c-rel");
  e1.innerHTML = head(S.cr_t, S.cr_p) + svg(W, H, S.cr_t, `${axes(m, m, S.cr_x, S.cr_y)}<line class="dia" x1="${X(0, m)}" y1="${Y(0, m)}" x2="${X(m, m)}" y2="${Y(m, m)}"/><path class="ln" d="${path(rel.map((r) => [X(r.said, m), Y(r.happened, m)]))}"/>${rel.map((r) => `<circle class="pt" cx="${X(r.said, m)}" cy="${Y(r.happened, m)}" r="5"/>`).join("")}`) + asTable([S.cr_x, S.cr_y, "n"], rel.map((r) => [pc(r.said), pc(r.happened), nf(r.n)]));
  hover($("svg", e1), W, (x) => { const r = nearest(rel, (q) => Math.abs(X(q.said, m) - x)); return { html: `<span>${S.cr_x}: ${pc(r.said)}</span><span>${S.cr_y}: ${pc(r.happened)}</span><small>n = ${nf(r.n)}</small>` }; });
  /* strictness */
  const c = b.curve, pm = top([cur.precision, ...c.map((q) => q.precision)]), rm = top([cur.recall, ...c.map((q) => q.recall)]), e2 = $("#c-pr");
  e2.innerHTML = head(S.cp_t, S.cp_p) + svg(W, H, S.cp_t, `${axes(rm, pm, S.cp_x, S.cp_y)}<line class="dia" x1="${L}" x2="${W - R}" y1="${Y(b.base_rate, pm)}" y2="${Y(b.base_rate, pm)}"/><path class="ln" d="${path(c.map((q) => [X(q.recall, rm), Y(q.precision, pm)]))}"/><circle class="now" cx="${X(cur.recall, rm)}" cy="${Y(cur.precision, pm)}" r="6"/>`) + asTable([S.cp_x, S.cp_y], c.filter((_, i) => i % 4 === 0).map((q) => [pc(q.recall), pc(q.precision)]));
  hover($("svg", e2), W, (x) => { const q = nearest(c, (r) => Math.abs(X(r.recall, rm) - x)); return { html: `<span>${S.cp_x}: ${pc(q.recall)}</span><span>${S.cp_y}: ${pc(q.precision)}</span>` }; });
  sand(A);
}
/* the desert check: one dot per satellite picture */
function sand(A) {
  const q = A.qc, pts = q.points, W = 720, H = 190, L = 44, B = 22, t0 = Date.UTC(2017, 0, 1), t1 = Date.parse(A.last) + 40 * 864e5, v = pts.map((p) => p[2]);
  const lo = Math.min(0.36, ...v) - 0.01, hi = Math.max(0.44, ...v) + 0.01, X = (d) => L + (Date.parse(d) - t0) / (t1 - t0) * (W - L - 8), Y = (x) => 8 + (1 - (x - lo) / (hi - lo)) * (H - 8 - B);
  let g = "";
  for (let x = Math.ceil(lo * 20) / 20; x < hi; x += 0.05) g += `<line class="g" x1="${L}" x2="${W - 8}" y1="${Y(x)}" y2="${Y(x)}"/><text x="${L - 6}" y="${Y(x) + 4}" text-anchor="end">${x.toFixed(2)}</text>`;
  for (let y = 2017; y <= +A.last.slice(0, 4); y++) g += `<text x="${X(y + "-01-01") + 2}" y="${H - 6}">${y}</text>`;
  g += pts.map((p) => (p[3] ? `<circle class="sand" cx="${X(p[0])}" cy="${Y(p[2])}" r="3.4"/>` : `<path class="drop" d="M${X(p[0]) - 4} ${Y(p[2]) - 4}l8 8m0-8l-8 8"/>`)).join("");
  const el = $("#c-sand");
  el.innerHTML = head(S.cs_t, fill(S.cs_p, { kept: nf(q.kept), read: nf(q.read), wrong: nf(q.label_wrong) })) + `<p class="fw-key"><span><i style="background:#c98f2b;border-radius:50%"></i>${S.cs_kept}</span><span><b class="fw-cross">×</b>${S.cs_drop}</span></p>` + svg(W, H, S.cs_t, g);
  hover($("svg", el), W, (x) => { const p = nearest(pts, (r) => Math.abs(X(r[0]) - x)); return { html: `<b>${df(p[0])}</b><span>${nf(p[2], 3)} · ${p[3] ? S.cs_kept : S.cs_drop}</span>` }; });
}
