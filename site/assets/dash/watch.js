/* Liwa farm watch: every field since 2017 on one map, what needs a visit first, and how far to trust it.
   Data: scripts/farmwatch (site/dash/fields.json, series/, analytics.json). Nothing here is typed in by hand.
   A status never rests on colour alone: weak fields also have a thicker outline, dead fields a dashed one,
   and every status is written in words in the panel, the table and the legend. Charts: charts.js. */
import { flatMap, shapeOf } from "./flat.js";
import { S, ST, nf, pc, df, fill, $, $$, reduce, showTip, hideTip, regionCharts, trustCharts, fieldChart } from "./charts.js";
import { merge, insights, insightList, report, placeName } from "./report.js";
import { start, inside, hectares, simplify, hull, encode, decode, photoDate } from "./draw.js";

const root = document.getElementById("dash");
const rtl = document.documentElement.dir === "rtl";
const base = root.dataset.base, side = $("#fw-side"), live = $("#fw-live");
// The owner's way in, offered where the question comes up: in the overview, and under a field ("Is this your farm?").
const OWNER = !!ST.si, USER = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6"/></svg>`;
const WA = "https://wa.me/15551310511?text=";

// Checked with a colour-vision simulator on the dark map: the two closest, red and amber, also differ in line width.
const COL = { flag: "#e34948", watch: "#f0a824", normal: "#199e70", crop: "#3987e5", gone: "#d9d2c4", unknown: "#7d8a90" };
const ORDER = ["flag", "watch", "gone", "normal", "crop", "unknown"];
const RAMP = {
  risk: [[0, "#243b40"], [0.1, "#5b4a52"], [0.25, "#a3514c"], [0.5, "#e34948"], [0.8, "#ffb3a7"]],
  year: [[0, "#f4ead2"], [0.25, "#d8cf8a"], [0.5, "#86b65a"], [0.75, "#2f8a4d"], [1, "#0c5a3a"]],
  trend: [[-8, "#e34948"], [-3, "#f2a08f"], [0, "#8f9a96"], [3, "#9cc5e8"], [8, "#2a78d6"]],
  hot: [[-3, "#2a78d6"], [-1, "#9cc5e8"], [0, "#8f9a96"], [1, "#f2a08f"], [3, "#e34948"]],
  gi: [[-4, "#e34948"], [-1.96, "#f2a08f"], [0, "#8f9a96"], [1.96, "#9cc5e8"], [4, "#2a78d6"]],
};
const SOIL = { none: "#CFE3B4", slight: "#E3D08A", moderate: "#D9A557", strong: "#B8683A", very_strong: "#7C2F1C" };

let F = null, A = null, map = null, ml = null, layer = "status", only = null, sel = null, yi = 0, soilOn = false, bare = false, sentinelPic = false, tilt = false, timer = null, flat = null, soilShapes = null;
const by = new Map();
// The farm on screen: the fields the visitor tapped. adding: taps on the map add or remove fields. packs: ten-year records already loaded.
// bound: the line the visitor drew, { pts, r: draw.inside() }, or null. pen: the drawing in progress.
let farm = [], adding = false, places = [], bound = null, pen = null, photo = "sharp", newest = null;
const packs = new Map(), KEY = "fw-farm", MAX = 40;
const mine = (v) => { try { if (v) localStorage.setItem(KEY, v.join("+")); return (localStorage.getItem(KEY) || "").split("+").filter((i) => by.has(i)); } catch (_) { return v || []; } };
const PEN = '<svg class="pen" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18 8 7l9 3 3 7-9 3Z"/><circle cx="4" cy="18" r="2"/><circle cx="8" cy="7" r="2"/><circle cx="17" cy="10" r="2"/><circle cx="20" cy="17" r="2"/><circle cx="11" cy="20" r="2"/></svg>';
const pname = (q) => (["ar", "ur"].includes(document.documentElement.lang) ? q.ar : q.en);
const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
const wide = () => matchMedia("(min-width: 900px)").matches;

Promise.all([get(base + "fields.json"), get(base + "analytics.json"), get(base + "places.json").catch(() => []), get(base + "meta.json").catch(() => ({}))]).then(([f, a, pl, me]) => {
  F = f; A = a; places = pl; newest = me.latest || null; yi = a.years.length - 1;
  f.features.forEach((x) => { by.set(x.properties.id, x); setY0(x.properties); });
  overview(); table(); regionCharts(A); trustCharts(A); controls();
  const go = () => { const ids = /^#[a-z]\d{4}(\+[a-z]\d{4})*$/.test(location.hash) ? location.hash.slice(1).split("+").filter((i) => by.has(i)) : []; if (ids.length) { show(ids, true); return; }
    if (location.hash === "#draw") { startDraw(); return; }
    const own = location.hash.startsWith("#b=") && decode(location.hash.slice(3)); if (own) showBound(own, true); };
  mountMap(go); addEventListener("hashchange", go);
}).catch((e) => { console.error("farm watch:", e); $("#fw-load").textContent = S.failed; });

/* ---------------------------------------------------------------- panel: overview */
const props = () => F.features.map((f) => f.properties);
// Hectares likely to be lost: the risk times the area. Fields that are already weak count double.
const worth = (p) => (p.risk || 0) * p.ha * (p.status === "flag" ? 2 : 1);
const queue = () => props().filter((p) => p.status === "flag" || p.status === "watch").sort((a, b) => worth(b) - worth(a));
const chip = (s) => `<span class="fw-chip"><i class="fw-dot s-${s}" aria-hidden="true"></i>${S["s_" + s]}</span>`;
const lossText = (p) => (p.loss == null ? "–" : Math.abs(p.loss) < 0.05 ? S.v_same : fill(p.loss > 0 ? S.v_weaker : S.v_greener, { p: nf(Math.abs(p.loss) * 100) }));

function overview() {
  const n = props().length, ha = props().reduce((s, p) => s + p.ha, 0);
  side.innerHTML = `<h2 class="fw-t">${S.ov_t}</h2><p class="fw-p">${fill(S.ov_p, { n: nf(n), ha: nf(ha), date: df(A.last) })}</p>
    <p class="fw-invite"><b>${S.r.inv_t}</b> ${S.r.inv_p} <small>${S.r.inv_s}</small></p>
    ${OWNER ? `<div class="fw-owner"><p><small>${ST.si.cta_k}</small><b>${ST.si.cta_h}</b>${ST.si.cta_p}</p><a class="fw-owner-go" href="${ST.root}signin/" data-owner="${ST.si.url}">${USER}${ST.si.cta_go}</a><small>${ST.si.cta_app}</small></div>` : ""}
    <button type="button" class="btn-small fw-draw" data-draw>${PEN}${S.dr.btn}</button>${drawn() ? `<button type="button" class="btn-small fw-mine" id="fw-own">★ ${S.dr.open}</button>` : ""}
    <div class="fw-stats">${ORDER.filter((s) => A.counts[s]).map((s) => `<button type="button" data-s="${s}" aria-pressed="${only === s}"><i class="fw-dot s-${s}" aria-hidden="true"></i><b>${nf(A.counts[s] || 0)}</b><span>${S["s_" + s]}</span><small>${fill(S.ha, { ha: nf(A.ha[s] || 0) })}</small></button>`).join("")}</div>
    ${mine().length ? `<button type="button" class="btn-small fw-mine" id="fw-mine">★ ${S.r.mine_open}</button>` : ""}
    <p class="fw-s">${only ? S["d_" + only] : S.ov_tap}</p>${only ? `<button type="button" class="btn-small" id="fw-clear">${S.show_all}</button>` : ""}
    <div class="fw-wx" id="fw-wx"></div>
    <h3>${S.top_t}</h3><ol class="fw-top">${queue().filter((p) => only !== "flag" && only !== "watch" || p.status === only).slice(0, 6).map((p) => `<li><button type="button" data-id="${p.id}"><i class="fw-dot s-${p.status}" aria-hidden="true"></i><span><b>${fill(S.field, { id: p.id })}</b><small>${lossText(p)} · ${fill(S.ha, { ha: nf(p.ha, 1) })}</small></span></button></li>`).join("")}</ol>
    <a class="fw-a" href="#list">${S.see_all}</a>`;
  $$("[data-s]", side).forEach((b) => b.addEventListener("click", () => { only = only === b.dataset.s ? null : b.dataset.s; filter(); overview(); $(`[data-s="${b.dataset.s}"]`, side).focus(); }));
  $$("[data-id]", side).forEach((b) => b.addEventListener("click", () => open(b.dataset.id, true)));
  weather();
  $("[data-draw]", side).addEventListener("click", () => startDraw());
  if ($("#fw-own", side)) $("#fw-own", side).addEventListener("click", () => showBound(drawn(), true));
  if ($("#fw-mine", side)) $("#fw-mine", side).addEventListener("click", () => show(mine(), true));
  const c = $("#fw-clear", side);
  if (c) c.addEventListener("click", () => { only = null; filter(); overview(); });
}

// The next three days over the oasis, with the same limits the bot's warnings use (A.hazards, from data/fao_constants.yaml).
let wx = null;
async function weather() {
  const box = $("#fw-wx"), h = A.hazards;
  if (!h) return;
  try {
    const u = "https://api.open-meteo.com/v1/forecast?latitude=23.13&longitude=53.78&timezone=Asia%2FDubai&forecast_days=4&hourly=";
    const ms = Object.keys(h.models);
    wx = wx || await get(u + "temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation&models=" + ms.join(","));
    const q = wx.hourly, day = (v, d) => v.slice(d * 24, d * 24 + 24), max = (v) => Math.max(...v), days = [0, 1, 2];
    const avg = (one) => ms.reduce((x, m) => x + one(m, h.models[m]), 0) / ms.length;
    const thi = (m) => q["temperature_2m_" + m].map((t, i) => 0.8 * t + q["relative_humidity_2m_" + m][i] / 100 * (t - 14.4) + 46.4);
    const t = max(days.map((d) => avg((m, o) => max(day(q["temperature_2m_" + m], d)) - o.tmax - h.liwa.tmax)));
    const hot = days.some((d) => avg((m, o) => max(day(thi(m), d)) - o.day - h.liwa.day) >= h.animals_thi_day - h.margin.animals && avg((m, o) => Math.min(...thi(m).slice(d * 24 + 19, d * 24 + 32)) - o.night - h.liwa.night) >= h.animals_thi_night - h.margin.animals);
    const rain = max(days.map((d) => avg((m) => day(q["precipitation_" + m], d).reduce((x, y) => x + y, 0)))), wind = max(days.map((d) => avg((m) => max(day(q["wind_speed_10m_" + m], d)))));
    const row = (k, v, bad) => `<div class="${bad ? "bad" : ""}"><dt>${k}</dt><dd>${v}</dd></div>`;
    if (!box.isConnected) return;
    box.innerHTML = `<h3>${S.wx_t}</h3><dl>${row(S.wx_hot, `<bdi dir="ltr">${nf(t)} °C</bdi>`, t >= h.heat_tmax_c - h.margin.heat)}${row(S.wx_animals, hot ? S.wx_danger : S.wx_ok, hot)}${row(S.wx_wind, `<bdi dir="ltr">${nf(wind)} km/h</bdi>`, wind >= h.wind_show_kmh)}${row(S.wx_rain, `<bdi dir="ltr">${nf(rain)} mm</bdi>`, rain >= h.rain_mm)}</dl><p class="fw-s">${S.wx_src}</p>`;
  } catch (_) { box.hidden = true; }
}

/* ---------------------------------------------------------------- panel: the farm that was tapped (the full report is under the map: report.js) */
const open = (id, fly) => show([id], fly);
function pick(id) {
  if (pen) return;
  if (!adding) { show([id], false); return; }
  const has = farm.includes(id);
  if (has && farm.length === 1) return;
  if (!has && farm.length >= MAX) return;
  show(has ? farm.filter((i) => i !== id) : [...farm, id], false);
}
function mark(ids) {
  if (map && map.getLayer("sel")) map.setFilter("sel", ["in", ["get", "id"], ["literal", ids]]);
  if (flat) flat.select(ids.length ? ids : null);
}
const around = (ids, pts) => (pts ? [bbox({ coordinates: [pts] })] : ids.map((i) => bbox(by.get(i).geometry))).reduce((a, b) => [[Math.min(a[0][0], b[0][0]), Math.min(a[0][1], b[0][1])], [Math.max(a[1][0], b[1][0]), Math.max(a[1][1], b[1][1])]]);
// The first findings for the panel; where the status text above already says it (cleared, seasonal, too thin), not twice.
const brief = (m) => insights(m, A).slice(["gone", "crop", "unknown"].includes(m.status) ? 1 : 0).slice(0, 3);
async function load(ids) {
  const ks = [...new Set(ids.filter((i) => !packs.has(i)).map((i) => by.get(i).properties.k))];
  await Promise.all(ks.map((k) => get(`${base}series/${k}.json`).then((j) => Object.entries(j).forEach(([i, v]) => packs.set(i, v))).catch(() => {})));
}
async function show(ids, fly, own = null) {
  farm = ids; bound = own; const code = own ? encode(own.pts) : ""; sel = own ? "b=" + code : ids.join("+");
  const key = sel, ps = ids.map((i) => (own ? { ...by.get(i).properties, ha: own.r.fields.get(i) } : by.get(i).properties)), one = !own && ps.length === 1 ? ps[0] : null, title = own ? S.dr.mine : one ? fill(S.field, { id: one.id }) : fill(S.r.t_many, { n: nf(ps.length) });
  mark(own ? [] : ids); ring(own ? own.pts : null);
  if (fly && own) { const b = around([], own.pts); if (flat) flat.fit(b, 16); if (map) map.fitBounds(b, { padding: pad(), maxZoom: 16.5, duration: reduce ? 0 : 1200 }); }
  else if (fly) { const b = around(ids); if (flat) flat.fit(b, 14); if (map) map.fitBounds(b, { padding: pad(), maxZoom: 16, duration: reduce ? 0 : 1600 }); }
  if (location.hash !== "#" + sel) history.replaceState(null, "", "#" + sel);
  live.textContent = one ? `${title}: ${S["s_" + one.status]}` : title;
  const href = WA + encodeURIComponent("FIELD " + ids.join(" ") + (own ? "\nBOUNDARY " + code : "")), ha = own ? own.r.ha : ps.reduce((t, p) => t + p.ha, 0);
  const full = () => { const q = merge(ps, packs, A.dates); if (own) Object.assign(q, { ha: own.r.ha, yr: own.r.yr, in: own.r.in, own: true, since: undefined }); return q; };
  const m0 = full(), near = placeName(m0, places), state = one ? chip(one.status) : [...new Set(ORDER.filter((s) => ps.some((p) => p.status === s)))].map((s) => `<span class="fw-chip"><i class="fw-dot s-${s}" aria-hidden="true"></i>${S["s_" + s]} ${nf(ps.filter((p) => p.status === s).length)}</span>`).join(" ");
  side.innerHTML = `<button type="button" class="fw-back" id="fw-back"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M8 1 3 6l5 5"/></svg>${S.back}</button>
    <h2 class="fw-t">${title} <small>${fill(S.ha, { ha: nf(ha, 1) })}${near ? " · " + fill(S.r.near_to, { p: near }) : ""}</small></h2>
    ${adding ? `<div class="fw-adding"><p>${S.r.adding}</p><button type="button" class="btn-small" id="fw-done">${S.r.done}</button></div>` : ""}
    <div class="fw-state">${state}${one ? `<p>${S["d_" + one.status]}</p>` : ""}</div>
    <div id="fw-find2">${insightList(brief(m0))}</div>
    <button type="button" class="btn fw-go" id="fw-report">${S.r.open}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg></button>
    <figure class="fw-series" id="fw-series"></figure>
    <button type="button" class="btn-small fw-draw" data-draw>${PEN}${own ? S.dr.edit : S.dr.fix}</button>
    <div class="fw-acts"><a class="btn btn-primary" target="_blank" rel="noopener" href="${href}"><svg aria-hidden="true"><use href="#i-chat"/></svg>${own ? S.dr.send : S.r.wa}</a>
      ${adding || own ? "" : `<button type="button" class="btn-small" id="fw-add">+ ${S.r.add}</button>`}
      <a class="btn-small" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${m0.lat.toFixed(4)},${m0.lon.toFixed(4)}">${S.b_dir}</a></div>
    <p class="fw-s">${own ? S.dr.priv : one && one.src === "official" ? S.src_official + "." : S.r.note}${one ? ` ${S.k_soil}: ${S["soil_" + one.soil]}.` : ""}</p>
    ${OWNER ? `<p class="fw-owner-line"><b>${ST.si.cta_this}</b> <a href="${ST.root}signin/" data-owner="${ST.si.url}">${ST.si.cta_go}</a></p>` : ""}`;
  side.scrollTop = 0;
  const more = () => { adding = true; show(farm, false); $("#fw-map").scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" }); };
  $("#fw-back").addEventListener("click", back);
  $("#fw-report").addEventListener("click", toReport);
  $("[data-draw]", side).addEventListener("click", () => startDraw(own ? own.pts : outline(ids)));
  if ($("#fw-add")) $("#fw-add").addEventListener("click", more);
  if ($("#fw-done")) $("#fw-done").addEventListener("click", () => { adding = false; show(farm, true).then(toReport); });
  if (!wide() && !adding) side.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  await load(ids);
  if (sel !== key) return;
  const m = full();
  if (own) { const y = m.yr, av = (a) => { const b = a.filter((v) => v != null); return b.length >= 2 ? b.reduce((t, v) => t + v, 0) / b.length : null; }, a = av(y.slice(1, 4)), b = av(y.slice(-3)); m.since = a > 0.1 && b != null ? b / a - 1 : null; }
  fieldChart($("#fw-series"), { id: m.id }, m.series, A.dates);
  $("#fw-find2").innerHTML = insightList(brief(m));
  report({ box: $("#farm"), m, A, all: props(), feats: own ? [{ geometry: { type: "Polygon", coordinates: [[...own.pts, own.pts[0]]] }, properties: { id: "", lon: m.lon, lat: m.lat } }] : ids.map((i) => by.get(i)), own: own ? { pts: own.pts, seen: own.r.seen } : null, draw: () => startDraw(own ? own.pts : outline(ids)), places, href, chip: state, saved: mine().join("+") === sel,
    where: { tiles: new URL(root.dataset.tiles, location.href).href, dash: new URL(base, location.href).href },
    on: { add: more, save: () => mine(farm), remove: (i) => show(farm.filter((x) => x !== i), false) } });
}
/* ---------------------------------------------------------------- draw my boundary (draw.js does the drawing; this connects it to the maps and the panel) */
const OWN = "fw-bound";
const drawn = (pts) => { try { if (pts) localStorage.setItem(OWN, encode(pts)); return decode(localStorage.getItem(OWN) || ""); } catch (_) { return pts || null; } };
// the drawn line on the map after the drawing is done
function ring(pts) {
  if (map && map.getSource("mine")) map.getSource("mine").setData({ type: "FeatureCollection", features: pts ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...pts, pts[0]]] } }] : [] });
  if (flat) flat.draw();
}
// the satellite's estimate as a first version, with few enough corners to correct by hand
function outline(ids) {
  const outer = ids.flatMap((i) => { const g = by.get(i).geometry; return g.type === "MultiPolygon" ? g.coordinates.map((p) => p[0]) : [g.coordinates[0]]; });
  const r = outer.length === 1 ? outer[0] : hull(outer.flat());
  let m = 12, out = simplify(r, m); while (out.length > 24) out = simplify(r, m += 5);
  return out;
}
function view() {
  const box = $("#fw-map"), hooks = (on, off, f) => { on(f); return () => off(f); };
  if (flat) return { box, project: flat.project, unproject: flat.unproject, moved: flat.moved, tapped: flat.tapped, centre: flat.centre, go: (p) => flat.go(p, 16.6), close: () => flat.z >= 15 };
  return { box, project: (p) => { const q = map.project(p); return [q.x, q.y]; }, unproject: (p) => { const q = map.unproject(p); return [q.lng, q.lat]; },
    moved: (f) => hooks((g) => map.on("move", g), (g) => map.off("move", g), f), tapped: (f) => { const g = (e) => f([e.lngLat.lng, e.lngLat.lat]); map.on("click", g); return () => map.off("click", g); },
    centre: () => { const c = map.getCenter(); return [c.lng, c.lat]; }, go: (p) => map.easeTo({ center: p, zoom: Math.max(map.getZoom(), 16), duration: reduce ? 0 : 900 }), close: () => map.getZoom() >= 14.3 };
}
function ground() {        // which picture lies under the drawing
  if (map) {
    const on = (l, v) => map.setLayoutProperty(l, "visibility", v ? "visible" : "none"), img = $("#fw-img").getAttribute("aria-pressed") === "true";
    on("latest", pen && photo === "new"); on("esri", pen ? true : !img); on("sat", pen ? false : img);
    map.setPaintProperty("esri", "raster-saturation", pen ? 0 : -0.35); map.setPaintProperty("esri", "raster-brightness-max", pen ? 1 : 0.82); map.setPaintProperty("hill", "hillshade-exaggeration", pen ? 0 : 0.35);
  }
  filter();
}
function endDraw() {
  if (!pen) return;
  pen.stop(); pen = null; root.classList.remove("drawing"); $("#dr-bar").remove(); ground();
  if (map) map.doubleClickZoom.enable();
}
function startDraw(first) {
  if (!map && !flat) return;
  if (pen) endDraw();
  stop(); hideTip(); $("#farm").hidden = true; mark([]); ring(null); photo = "sharp";
  const was = { farm, bound };
  if (map) { map.setTerrain(null); $("#fw-3d").setAttribute("aria-pressed", "false"); tilt = false; map.jumpTo({ pitch: 0, bearing: 0 }); map.doubleClickZoom.disable(); }
  root.classList.add("drawing"); history.replaceState(null, "", "#draw");
  const bar = document.createElement("div"); bar.id = "dr-bar"; bar.className = "dr-bar"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", S.dr.t);
  bar.innerHTML = `<p class="dr-say" id="dr-say" role="status"></p><div><b class="dr-ha" id="dr-ha"></b><button type="button" id="dr-undo">↶ ${S.dr.undo}</button><button type="button" id="dr-rm" hidden>${S.dr.rm}</button><button type="button" class="dr-ok" id="dr-done">✓ ${S.dr.done}</button></div>`;
  root.append(bar);
  side.innerHTML = `<h2 class="fw-t" tabindex="-1">${S.dr.t}</h2><ol class="dr-steps"><li>${S.dr.s1}</li><li>${S.dr.s2}</li><li>${S.dr.s3}</li></ol>
    <fieldset class="dr-photo"><legend>${S.dr.photo}</legend>${[["sharp", S.dr.p_sharp], ["new", S.dr.p_new]].map(([k, t]) => `<label><input type="radio" name="dr-p" value="${k}"${k === "sharp" ? " checked" : ""}><span><b>${t}</b><small id="dr-d-${k}">${k === "new" && newest ? df(newest.dates[0]) : "…"}</small></span></label>`).join("")}<p class="fw-s">${S.dr.p_note}</p></fieldset>
    <div class="dr-more"><button type="button" class="btn-small" id="dr-here">${S.dr.here}</button><button type="button" class="btn-small" id="dr-clear">${S.dr.clear}</button><button type="button" class="btn-small dr-key" id="dr-mid">${S.dr.mid}</button><button type="button" class="btn-small" id="dr-no">${S.dr.cancel}</button></div><p class="fw-s">${S.dr.priv}</p>`;
  if (newest && newest.dates.length > 1) $("#dr-d-new").textContent = df(newest.dates[newest.dates.length - 1]) + " – " + df(newest.dates[0]);
  const v = view(), say = (t, bad) => { const e = $("#dr-say"); if (e.textContent !== t) e.textContent = t; e.classList.toggle("bad", !!bad); e.hidden = !t; };
  let state = { n: 0, ha: 0 };
  const wrong = () => (state.n < 3 ? S.dr.need3 : state.crossed ? S.dr.cross : state.ha < 0.2 ? S.dr.small : state.ha > 600 ? S.dr.big : "");
  const tell = (s) => {
    state = s; $("#dr-ha").textContent = s.n > 2 ? fill(S.ha, { ha: nf(s.ha, s.ha < 10 ? 2 : 1) }) : "";
    $("#dr-undo").disabled = !s.undo; $("#dr-rm").hidden = s.pick < 0; $("#dr-done").disabled = !!wrong();
    say(s.n === 0 && !v.close() ? S.dr.far : s.n < 3 ? S.dr.need3 : wrong(), s.n > 2 && !!wrong());
  };
  pen = { stop() {} }; ground(); pen = start(v, first || null, tell);
  const moved = v.moved(() => { if (!state.n) tell(state); else if (state.n > 2 || !first) { /* the corners follow the map by themselves */ } });
  const halt = pen.stop; pen.stop = () => { moved(); halt(); };
  if (first) { const b = around([], first); if (flat) flat.fit(b, 17); if (map) map.fitBounds(b, { padding: wide() ? { ...pad(), top: 110, bottom: 130 } : 60, maxZoom: 17.2, duration: reduce ? 0 : 1000 }); }
  const when = () => { const [lon, lat] = v.centre(); photoDate(lon, lat).then((d) => { const e = $("#dr-d-sharp"); if (e) e.textContent = d ? df(d) : "Esri, Maxar"; }); };
  when(); setTimeout(when, 1500);
  $("#dr-undo").addEventListener("click", () => pen.undo()); $("#dr-rm").addEventListener("click", () => pen.remove()); $("#dr-clear").addEventListener("click", () => pen.clear()); $("#dr-mid").addEventListener("click", () => pen.centre());
  $("#dr-here").addEventListener("click", () => pen.here().then((m) => say(fill(S.dr.here_ok, { m: nf(m) })), () => say(S.dr.here_no, true)));
  $$("[name=dr-p]", side).forEach((r) => r.addEventListener("change", () => { photo = r.value; ground(); when();
    // 10 m squares are only a blur this close: step back to where the newest picture can be read
    if (photo === "new") { if (map && map.getZoom() > 15) map.easeTo({ zoom: 15, duration: reduce ? 0 : 700 }); if (flat && flat.z > 16) flat.zoom(16 - flat.z); } }));
  $("#dr-no").addEventListener("click", () => { endDraw(); if (was.bound) show(was.farm, false, was.bound); else if (was.farm.length) show(was.farm, false); else back(); });
  $("#dr-done").addEventListener("click", () => { if (wrong()) return; const p = pen.points; endDraw(); drawn(p); showBound(p, true).then(toReport); });
  side.scrollTop = 0; $("h2", side).focus({ preventScroll: true });
  if (!wide()) $("#fw-map").scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
}
async function showBound(pts, fly) {
  const r = await inside(pts, base, F.features, A.years.length);
  // the satellite fields inside: those with at least a tenth of a hectare in the line
  const ids = [...r.fields].filter(([, ha]) => ha >= 0.1).sort((a, b) => b[1] - a[1]).map(([i]) => i);
  if (ids.length) return show(ids, fly, { pts, r });
  bound = { pts, r }; farm = []; sel = "b=" + encode(pts); ring(pts); $("#farm").hidden = true; history.replaceState(null, "", "#" + sel);
  side.innerHTML = `<button type="button" class="fw-back" id="fw-back"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M8 1 3 6l5 5"/></svg>${S.back}</button><h2 class="fw-t">${S.dr.mine} <small>${fill(S.ha, { ha: nf(r.ha, 1) })}</small></h2><p class="fw-p">${S.dr.none}</p>
    <button type="button" class="btn-small fw-draw" data-draw>${PEN}${S.dr.edit}</button><div class="fw-acts"><a class="btn btn-primary" target="_blank" rel="noopener" href="${WA}${encodeURIComponent("BOUNDARY " + encode(pts))}"><svg aria-hidden="true"><use href="#i-chat"/></svg>${S.dr.send}</a></div><p class="fw-s">${S.dr.priv}</p>`;
  $("#fw-back").addEventListener("click", back); $("[data-draw]", side).addEventListener("click", () => startDraw(pts));
}
void hectares;
function toReport() {
  if (!farm.length) return;
  const go = () => { const b = $("#farm"); if (b.hidden) { setTimeout(go, 120); return; } b.scrollIntoView({ behavior: reduce ? "auto" : "smooth" }); $("h2", b).focus({ preventScroll: true }); };
  go();
}
function back() {
  sel = null; farm = []; adding = false; bound = null; mark([]); ring(null);
  $("#farm").hidden = true; $("#farm").innerHTML = "";
  if (/^#([a-z]\d{4}|b=|draw)/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  overview(); side.focus({ preventScroll: true });
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sel && root.contains(document.activeElement)) back(); });

// Names on the full map: villages from far away, field numbers close up. Drawn here as small pictures, so no outside font service is needed.
function names() {
  const draw = (text, size) => {
    const c = document.createElement("canvas"), x = c.getContext("2d"), r = 2, f = `700 ${size * r}px system-ui, "Segoe UI", sans-serif`;
    x.font = f; c.width = Math.ceil(x.measureText(text).width) + 10 * r; c.height = Math.ceil(size * 1.7 * r);
    x.font = f; x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round"; x.lineWidth = 4 * r; x.strokeStyle = "#12181be6";
    x.strokeText(text, c.width / 2, c.height / 2); x.fillStyle = "#fff"; x.fillText(text, c.width / 2, c.height / 2);
    return x.getImageData(0, 0, c.width, c.height);
  };
  map.addSource("mine", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "mine-b", type: "line", source: "mine", paint: { "line-color": "#12181b", "line-width": 6 } });
  map.addLayer({ id: "mine", type: "line", source: "mine", paint: { "line-color": "#f2c14e", "line-width": 3 } });
  if (bound) ring(bound.pts);
  map.on("styleimagemissing", (e) => { const id = String(e.id); if (id.startsWith("no-") && !map.hasImage(id)) map.addImage(id, draw(id.slice(3), 12.5), { pixelRatio: 2 }); });
  places.forEach((q, i) => map.addImage("pl-" + i, draw(pname(q), 15), { pixelRatio: 2 }));
  map.addSource("places", { type: "geojson", data: { type: "FeatureCollection", features: places.map((q, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: [q.lon, q.lat] }, properties: { i: "pl-" + i } })) } });
  map.addLayer({ id: "numbers", type: "symbol", source: "pins", minzoom: 13.6, layout: { "icon-image": ["concat", "no-", ["get", "id"]], "icon-padding": 3, "symbol-sort-key": ["-", 0, ["get", "ha"]] } });
  map.addLayer({ id: "villages", type: "symbol", source: "places", maxzoom: 14.5, layout: { "icon-image": ["get", "i"], "icon-allow-overlap": true, "icon-offset": [0, -14] } });
}

/* ---------------------------------------------------------------- the visit list */
function table(all) {
  const q = queue(), rows = all ? q : q.slice(0, innerWidth < 700 ? 6 : 12), more = $("#fw-all"), t = $("#fw-table");
  const H = [S.h_field, S.h_status, S.h_loss, S.h_risk, S.h_ha, S.h_since, S.h_near, S.h_go], td = (i, v, c = "") => `<td role="cell" data-h="${H[i]}"${c}>${v}</td>`, n = ' class="n"';
  // Roles are written out because on phones each row is laid out as a card, which would otherwise hide the table from screen readers.
  t.setAttribute("role", "table"); t.setAttribute("aria-label", $("#list h2").textContent);
  t.innerHTML = `<thead role="rowgroup"><tr role="row">${H.map((h, i) => `<th role="columnheader" scope="col"${i === 3 || i === 4 ? n : ""}>${h}</th>`).join("")}</tr></thead><tbody role="rowgroup">${rows.map((p) => `<tr role="row"><th role="rowheader" scope="row"><button type="button" class="fw-lk" data-id="${p.id}" aria-label="${fill(S.field, { id: p.id })}">${p.id}</button></th>${td(1, chip(p.status))}${td(2, lossText(p))}${td(3, p.risk == null ? "–" : pc(p.risk), n)}${td(4, nf(p.ha, 1), n)}${td(5, p.since ? df(p.since) : "–")}${td(6, p.gi != null && p.gi <= -1.96 ? S.near_weak : S.near_ok)}${td(7, `<a target="_blank" rel="noopener" aria-label="${S.b_dir}: ${fill(S.field, { id: p.id })}" href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}">${S.b_dir}</a>`)}</tr>`).join("")}</tbody>`;
  $$("[data-id]", t).forEach((b) => b.addEventListener("click", () => { root.scrollIntoView({ behavior: reduce ? "auto" : "smooth" }); open(b.dataset.id, true); }));
  more.hidden = all || q.length <= rows.length;
  more.textContent = fill(S.more_rows, { n: nf(q.length) });
  more.onclick = () => table(true);
}

/* ---------------------------------------------------------------- map */
const ramp = (prop, stops) => ["case", ["==", ["typeof", ["get", prop]], "number"], ["interpolate", ["linear"], ["get", prop], ...stops.flat()], COL.unknown];
const byStatus = ["match", ["get", "status"], ...Object.entries(COL).flat(), COL.unknown];
const colour = () => (layer === "status" || layer === "inside" ? byStatus : layer === "year" ? ramp("y0", RAMP.year) : ramp(layer, RAMP[layer]));

/* Two maps, one page. The full map needs a graphics chip. Without one (or in Lite mode, or when the full map turns out to be slow,
   does not start in 15 seconds, or loses its graphics), the simple 2D map takes its place: same fields, same colours, same clicks. */
const keep = (v) => { try { if (v === undefined) return localStorage.getItem("fw-map"); localStorage.setItem("fw-map", v); } catch (_) { /* private mode */ } return null; };
const lerp = (stops, v) => {
  if (v == null) return COL.unknown;
  let i = 1; while (i < stops.length - 1 && v > stops[i][0]) i++;
  const [a, ca] = stops[i - 1], [b, cb] = stops[i], t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  const h = (c, k) => parseInt(c.slice(1 + k * 2, 3 + k * 2), 16);
  return `rgb(${[0, 1, 2].map((k) => Math.round(h(ca, k) + (h(cb, k) - h(ca, k)) * t)).join(",")})`;
};
function simple(why) {
  if (flat) return;
  if (map) { const m = map; map = null; try { m.remove(); } catch (_) { /* the graphics are gone already */ } }
  $("#fw-map").replaceChildren();
  const sure = (p) => layer !== "trend" || (p.p != null && p.p < 0.05);
  flat = flatMap({
    box: $("#fw-map"), name: S.map_aria, tiles: new URL(root.dataset.tiles, location.href).href, dash: new URL(base, location.href).href,
    bounds: [[53.25, 22.8], [54.4, 23.45]], fields: F.features, parts: A.inside.parts, wheel: wide, showParts: () => layer === "inside",
    soil: () => (soilOn && soilShapes ? { shapes: soilShapes } : null), bare: () => bare,
    pad: () => ({ top: 70, bottom: 60, left: 30, right: 30, ...(wide() ? pad() : {}) }),
    pick: (id) => pick(id), untip: hideTip, line: () => (pen || !bound ? null : bound.pts), ground: () => (!pen ? null : photo === "sharp"
      ? { min: 12, max: 17, url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}` }
      : { min: 11, max: 14, url: (z, x, y) => new URL(root.dataset.tiles, location.href).href + `latest/${z}/${x}/${y}.webp` }), places: places.map((q) => ({ ...q, name: pname(q) })),
    tip: (e, p) => showTip(e, `<b>${fill(S.field, { id: p.id })}</b>${S["s_" + p.status]} · ${fill(S.ha, { ha: nf(p.ha, 1) })}`),
    style: (p) => {
      const c = layer === "status" || layer === "inside" ? COL[p.status] || COL.unknown : layer === "year" ? lerp(RAMP.year, p.y0) : lerp(RAMP[layer], p[layer]);
      const on = !only || p.status === only, gone = p.status === "gone", weak = p.status === "flag" ? 2 : p.status === "watch" ? 1.4 : 0.8;
      if (pen) return { fill: c, alpha: 0, line: "#ffffff", lineAlpha: 0.35, width: 1, dash: false, dot: 0 };
      return { fill: c, alpha: layer === "inside" ? 0.03 : !on ? 0.06 : sure(p) ? 0.66 : 0.18, line: gone ? "#fff8e6" : c, lineAlpha: on ? 1 : 0.12, width: weak, dash: gone,
        dot: layer !== "status" ? 0 : only ? (on ? 3.6 : 0) : p.status === "flag" ? 4.6 : p.status === "watch" ? 3.2 : 0 };
    },
  });
  if (farm.length) flat.select(farm);
  $("#fw-load").hidden = true; root.classList.add("ready", "is-flat");
  $("#fw-3d").hidden = $("#fw-img").hidden = true;
  const n = $("#fw-note"), can = !window.__gpu || window.__gpu() !== "none";
  n.hidden = false;
  n.innerHTML = `<span>${S.flat_note}</span>${can ? `<button type="button" class="btn-small">${S.flat_full}</button>` : ""}`;
  const b = $("button", n);
  if (b) b.addEventListener("click", () => { keep("full"); location.reload(); });
  $("#fw-zoom").hidden = false;
  if (why) live.textContent = S.flat_note;
  apply();
}

function mountMap(done) {
  const gpu = window.__gpu ? window.__gpu() : "ok", full = keep() === "full";
  if (gpu === "none" || (!full && (gpu === "soft" || document.documentElement.classList.contains("lite")))) { simple(); done(); return; }
  const css = document.createElement("link");
  css.rel = "stylesheet"; css.href = new URL("../map/vendor/maplibre-gl.css", import.meta.url).href; document.head.append(css);
  import("../map/vendor/maplibre-gl.mjs").then((m) => { ml = m; build(done); }).catch(() => { simple(true); done(); });
}
function bbox(g) {
  let w = 180, s = 90, e = -180, n = -90;
  const go = (c) => (typeof c[0] === "number" ? (w = Math.min(w, c[0]), e = Math.max(e, c[0]), s = Math.min(s, c[1]), n = Math.max(n, c[1])) : c.forEach(go));
  go(g.coordinates);
  return [[w, s], [e, n]];
}
const pad = () => (wide() ? { top: 70, bottom: 60, [rtl ? "right" : "left"]: 40, [rtl ? "left" : "right"]: 420 } : 30);
const fit = (f) => map.fitBounds(bbox(f.geometry), { padding: pad(), maxZoom: 15.5, duration: reduce ? 0 : 1600, pitch: tilt ? 55 : 0 });
function hatchOn(color) {
  const c = document.createElement("canvas"); c.width = c.height = 16;
  const x = c.getContext("2d"); x.strokeStyle = color; x.lineWidth = 4; x.beginPath();
  [[-4, 20, 20, -4], [-12, 12, 12, -12], [4, 28, 28, 4]].forEach(([a, b, d, e]) => { x.moveTo(a, b); x.lineTo(d, e); });
  x.stroke();
  return c;
}
const hatch = (color) => hatchOn(color).getContext("2d").getImageData(0, 0, 16, 16);

function build(done) {
  const tiles = new URL(root.dataset.tiles, location.href).href, dash = new URL(base, location.href).href, B = [[53.25, 22.8], [54.4, 23.45]];
  const pins = { type: "FeatureCollection", features: F.features.map((f) => ({ type: "Feature", geometry: { type: "Point", coordinates: [f.properties.lon, f.properties.lat] }, properties: f.properties })) };
  const parts = A.inside.parts;
  try {
    map = new ml.Map({
      container: "fw-map", bounds: B, fitBoundsOptions: { padding: pad() }, maxBounds: [[51.2, 21], [56.6, 25.2]], minZoom: 6, maxZoom: 17.5, maxPitch: 70,
      cooperativeGestures: !wide(), attributionControl: false, fadeDuration: reduce ? 0 : 200, locale: { "NavigationControl.ResetBearing": S.north },
      style: { version: 8, sources: {
        esri: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 17, attribution: "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community" },
        sat: { type: "raster", tiles: [tiles + "satellite/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: 8, maxzoom: 13, bounds: B.flat(), attribution: "Contains modified Copernicus Sentinel data 2026" },
        latest: { type: "raster", tiles: [tiles + "latest/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: 11, maxzoom: 14, bounds: B.flat(), attribution: "Contains modified Copernicus Sentinel data 2026" },
        dem: { type: "raster-dem", tiles: [tiles + "terrain/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, minzoom: 8, maxzoom: 11, bounds: B.flat() },
        fields: { type: "geojson", data: F }, pins: { type: "geojson", data: pins }, soil: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
        ...Object.fromEntries(parts.map((q, i) => ["in" + i, { type: "image", url: dash + q.file, coordinates: q.corners }])),
      }, layers: [
        { id: "bg", type: "background", paint: { "background-color": "#c9ab7c" } },
        { id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } },
        { id: "esri", type: "raster", source: "esri", paint: { "raster-saturation": -0.35, "raster-brightness-max": 0.82 } },
        { id: "latest", type: "raster", source: "latest", minzoom: 10, layout: { visibility: "none" } },
        { id: "hill", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#2A1D10", "hillshade-highlight-color": "#FFF3D6" } },
        ...parts.map((_, i) => ({ id: "in" + i, type: "raster", source: "in" + i, layout: { visibility: "none" }, paint: { "raster-resampling": "nearest", "raster-opacity": 0.92 } })),
      ] },
    });
  } catch (_) { simple(true); done(); return; }
  // Started but not ready in 15 seconds, or the graphics driver dropped it: use the simple map. A reader who chose the full map waits.
  const late = setTimeout(() => { if (!flat && keep() !== "full") { simple(true); done(); } }, 15000);
  map.getCanvas().addEventListener("webglcontextlost", () => { if (map) simple(true); });
  const gaps = []; let last = 0;
  map.on("movestart", () => { last = 0; });
  map.on("render", () => {
    const now = performance.now();
    if (map && map.isMoving() && last && now - last < 1500) gaps.push(now - last);
    last = now;
    if (gaps.length < 40) return;
    gaps.sort((a, b) => a - b); const mid = gaps[20]; gaps.length = 0;
    if (mid > 110 && keep() !== "full") setTimeout(() => simple(true), 0);      // under nine pictures a second while moving
  });
  window.__dashMap = map;
  const corner = rtl ? "bottom-right" : "bottom-left";
  map.addControl(new ml.NavigationControl({ visualizePitch: true }), corner);
  map.addControl(new ml.GeolocateControl({ trackUserLocation: false }), corner);
  map.addControl(new ml.ScaleControl({ unit: "metric" }), corner);
  map.addControl(new ml.AttributionControl({ compact: true }), corner);
  map.on("error", () => {});
  map.on("load", () => {
    clearTimeout(late); if (!map) return;
    const zoomed = (far, near) => ["interpolate", ["linear"], ["zoom"], 9, far, 14, near], weak = (a, b, c) => ["match", ["get", "status"], "flag", a, "watch", b, c];
    const fade = ["interpolate", ["linear"], ["zoom"], 11, 1, 12.2, 0];
    Object.entries(SOIL).forEach(([k, c]) => map.addImage("h-" + k, hatch(c)));
    map.addLayer({ id: "soil", type: "fill", source: "soil", paint: { "fill-opacity": 0.7, "fill-pattern": ["match", ["get", "c"], ...Object.keys(SOIL).flatMap((k) => [k, "h-" + k]), "h-none"] } });
    map.addLayer({ id: "fill", type: "fill", source: "fields", paint: { "fill-color": colour(), "fill-opacity": 0.62 } });
    map.addLayer({ id: "line", type: "line", source: "fields", filter: ["!=", ["get", "status"], "gone"], paint: { "line-color": colour(), "line-width": zoomed(weak(1.8, 1.2, 0.5), weak(4, 2.6, 1.4)) } });
    map.addLayer({ id: "dash", type: "line", source: "fields", filter: ["==", ["get", "status"], "gone"], paint: { "line-color": "#fff8e6", "line-width": zoomed(0.8, 2), "line-dasharray": [2, 1.6] } });
    // From far away a field is smaller than a pixel, so weak fields are also dots.
    map.addLayer({ id: "dots", type: "circle", source: "pins", layout: { "circle-sort-key": weak(2, 1, 0) }, paint: {
      "circle-color": byStatus, "circle-stroke-color": "#fff", "circle-stroke-width": 1.2, "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, weak(4.2, 2.8, 2.4), 11, weak(7.5, 5, 4)],
      "circle-opacity": fade, "circle-stroke-opacity": fade } });
    map.addLayer({ id: "sel", type: "line", source: "fields", filter: ["in", ["get", "id"], ["literal", farm]], paint: { "line-color": "#ffffff", "line-width": 4 } });
    names();
    ["fill", "dots"].forEach((l) => {
      map.on("click", l, (e) => { if (e.features[0]) pick(e.features[0].properties.id); });
      map.on("mousemove", l, (e) => {
        const p = e.features[0].properties; map.getCanvas().style.cursor = "pointer";
        showTip(e.originalEvent, `<b>${fill(S.field, { id: p.id })}</b>${S["s_" + p.status]} · ${fill(S.ha, { ha: nf(p.ha, 1) })}`);
      });
      map.on("mouseleave", l, () => { map.getCanvas().style.cursor = ""; hideTip(); });
    });
    $$(".maplibregl-ctrl-attrib", root).forEach((a) => a.classList.remove("maplibregl-compact-show"));   // the credits are one tap away
    $("#fw-load").hidden = true; root.classList.add("ready"); apply(); done();
  });
  new ResizeObserver(() => map && map.resize()).observe($("#fw-map"));
}

function filter() {
  if (flat) flat.draw();
  if (!map || !map.getLayer("fill")) return;
  ["dots", "numbers"].forEach((l) => map.setLayoutProperty(l, "visibility", pen ? "none" : "visible"));
  if (pen) { map.setPaintProperty("fill", "fill-opacity", 0); map.setPaintProperty("line", "line-opacity", 0.35); return; }        // nothing may hide the ground while drawing
  const on = ["==", ["get", "status"], only || ""], sure = ["<", ["coalesce", ["get", "p"], 1], 0.05];
  map.setPaintProperty("fill", "fill-opacity", layer === "inside" ? 0.03 : only ? ["case", on, 0.75, 0.06] : layer === "trend" ? ["case", sure, 0.75, 0.18] : 0.62);
  map.setPaintProperty("line", "line-opacity", only ? ["case", on, 1, 0.12] : layer === "trend" ? 0.35 : 1);
  map.setFilter("dots", ["match", ["get", "status"], only ? [only] : ["flag", "watch"], true, false]);
  map.setLayoutProperty("dots", "visibility", layer === "status" ? "visible" : "none");
}
function apply() {
  legend();
  $("#fw-year").hidden = layer !== "year";
  if (layer !== "year") stop();
  if (flat) flat.draw();
  if (!map || !map.getLayer("fill")) return;
  map.setPaintProperty("fill", "fill-color", colour());
  map.setPaintProperty("line", "line-color", colour());
  A.inside.parts.forEach((_, i) => map.setLayoutProperty("in" + i, "visibility", layer === "inside" ? "visible" : "none"));
  filter();
}
function legend() {
  const bar = (stops, a, b) => `<div class="fw-ramp" dir="ltr"><span>${a}</span><i style="background:linear-gradient(90deg,${stops.map((s) => s[1]).join(",")})"></i><span>${b}</span></div>`;
  $("#fw-legend").innerHTML = {
    status: () => `<p class="fw-key">${ORDER.filter((s) => A.counts[s]).map((s) => `<span><i class="fw-dot s-${s}"></i>${S["s_" + s]}</span>`).join("")}</p>`,
    risk: () => `<p>${S.lg_risk}</p>${bar(RAMP.risk, "0%", "80%")}`,
    year: () => `<p>${fill(S.lg_year, { y: A.years[yi].y })}</p>${bar(RAMP.year, "0%", "100%")}`,
    trend: () => `<p>${S.lg_trend}</p>${bar(RAMP.trend, "−8%", "+8%")}`,
    hot: () => `<p>${S.lg_hot}</p>${bar(RAMP.hot, "−3 °C", "+3 °C")}`,
    gi: () => `<p>${S.lg_gi}</p>${bar(RAMP.gi, S.lg_weak, S.lg_strong)}`,
    inside: () => `<p>${S.lg_inside}</p><div class="fw-ramp steps" dir="ltr"><span>${S.lg_less}</span>${A.inside.steps.map((s) => `<i style="background:${s.c}"></i>`).join("")}<span>${S.lg_more}</span></div>`,
  }[layer]() + (soilOn ? `<p class="fw-s">${S.lg_soil}</p>` : "") + sources();
}
// every layer on the map names where it comes from, each name a link to its entry on the sources page
const REF = { s2: ["r-s2", "Copernicus Sentinel-2"], aef: ["r-aef", "AlphaEarth Foundations"], moccae: ["r-moccae", "MOCCAE 2018"], overture: ["r-overture", "Overture Maps / OpenStreetMap"],
  lst: ["r-lst", "Landsat 8–9 (USGS)"], esri: ["r-esri", "Esri World Imagery"], soil: ["r-soil", "EAD Soil Survey"], dem: ["r-dem", "Copernicus DEM"], osm: ["r-outl", "OpenStreetMap"] };
function sources() {
  const page = root.dataset.src, a = (k) => `<a href="${page}#${REF[k][0]}">${REF[k][1]}</a>`;
  const shown = $(`[data-l="${layer}"]`, $("#fw-layers"));
  const rows = [];
  if (!bare) rows.push([S.src_areas, ["s2", "aef", "moccae", "overture"]], [shown ? shown.textContent : "", layer === "hot" ? ["lst", "s2"] : ["s2"]]);
  rows.push([S.src_pic, [sentinelPic ? "s2" : "esri"]]);
  if (soilOn) rows.push([S.src_soil, ["soil"]]);
  if (tilt) rows.push([S.src_3d, ["dem"]]);
  rows.push([S.src_names, ["osm"]]);
  // folded away by default so the map stays clean; it stays open across redraws once the reader opens it
  return `<details class="fw-src"${srcOpen ? " open" : ""}><summary>${S.src_t}</summary><p>${rows.map(([t, ks]) => `<span>${t}: ${ks.map(a).join(", ")}</span>`).join("<br>")}</p><p><a href="${page}">${S.src_all}</a></p></details>`;
}
let srcOpen = false;
document.addEventListener("toggle", (e) => { if (e.target.matches && e.target.matches(".fw-src")) srcOpen = e.target.open; }, true);

/* ---------------------------------------------------------------- controls */
function setY0(p) { const v = p.yr[yi]; if (v == null || p.status === "unknown") delete p.y0; else p.y0 = v; }
function setYear(i) {
  yi = i; $("#fw-yr").value = i; $("#fw-yo").textContent = A.years[i].y;
  F.features.forEach((f) => setY0(f.properties));
  if (map && map.getSource("fields")) map.getSource("fields").setData(F);
  if (flat) flat.draw();
  legend();
}
function stop() { clearInterval(timer); timer = null; const b = $("#fw-play"); b.setAttribute("aria-label", S.play); b.classList.remove("on"); }
function play() {
  if (timer) { stop(); return; }
  const b = $("#fw-play"); b.setAttribute("aria-label", S.pause); b.classList.add("on");
  if (yi === A.years.length - 1) setYear(0);
  timer = setInterval(() => { if (yi >= A.years.length - 1) stop(); else setYear(yi + 1); }, 1100);
}
function find(e) {
  e.preventDefault();
  const q = $("#fw-q"), m = /([a-z])\s*0*(\d{1,4})/i.exec(q.value), id = m && m[1].toLowerCase() + m[2].padStart(4, "0");
  if (id && by.has(id)) { open(id, true); return; }
  const plain = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u0640'’\s-]/g, ""), w = plain(q.value);
  const at = w.length > 1 && places.find((x) => plain(x.en).includes(w) || plain(x.ar).includes(w));
  if (at) { const d = 0.022, b = [[at.lon - d, at.lat - d], [at.lon + d, at.lat + d]]; if (map) map.fitBounds(b, { padding: pad(), duration: reduce ? 0 : 1600 }); if (flat) flat.fit(b, 14); live.textContent = pname(at); return; }
  q.setCustomValidity(S.none_found); q.reportValidity(); setTimeout(() => q.setCustomValidity(""), 1500);
}
function controls() {
  const rs = $$("[data-l]", $("#fw-layers"));
  const pick = (b) => { layer = b.dataset.l; rs.forEach((x) => { x.setAttribute("aria-checked", x === b); x.tabIndex = x === b ? 0 : -1; }); apply(); live.textContent = b.textContent; };
  $("#fw-risk").addEventListener("click", () => { only = null; pick(rs.find((b) => b.dataset.l === "risk")); root.scrollIntoView({ behavior: reduce ? "auto" : "smooth" }); });
  rs.forEach((b, i) => {
    b.tabIndex = i ? -1 : 0;
    b.addEventListener("click", () => pick(b));
    b.addEventListener("keydown", (e) => {
      const d = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault(); const n = rs[(i + d + rs.length) % rs.length]; n.focus(); pick(n);
    });
  });
  const r = $("#fw-yr"); r.min = 0; r.max = A.years.length - 1; r.value = yi; $("#fw-yo").textContent = A.years[yi].y;
  r.addEventListener("input", () => { stop(); setYear(+r.value); });
  $("#fw-play").addEventListener("click", play);
  $("#fw-find").addEventListener("submit", find);
  $$("[data-z]", $("#fw-zoom")).forEach((b) => b.addEventListener("click", () => flat && (b.dataset.z === "0" ? flat.fit([[53.25, 22.8], [54.4, 23.45]]) : flat.zoom(+b.dataset.z))));
  const toggle = (id, fn) => { const b = $(id); b.addEventListener("click", () => { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); fn(on); }); };
  toggle("#fw-img", (on) => { sentinelPic = on; legend(); if (map) { map.setLayoutProperty("sat", "visibility", on ? "visible" : "none"); map.setLayoutProperty("esri", "visibility", on ? "none" : "visible"); } });
  toggle("#fw-soil", async (on) => { soilOn = on; legend(); if (on && !soilShapes) { const g = await get(base + "soil.json"); const pen = Object.fromEntries(Object.entries(SOIL).map(([k, c]) => [k, hatchOn(c)])); soilShapes = g.features.map((f) => ({ pts: shapeOf(f.geometry), hatch: pen[f.properties.c] || pen.none })); }
    if (flat) flat.draw(); if (map) map.getSource("soil").setData(on ? await get(base + "soil.json") : { type: "FeatureCollection", features: [] }); });
  // fields on/off: the ground as the satellite sees it, then the outlines drawn on it (the chosen field keeps its white line)
  toggle("#fw-fields", (on) => { bare = !on; legend(); if (flat) flat.draw(); if (map) ["fill", "line", "dash", "dots", "numbers"].forEach((l) => map.getLayer(l) && map.setLayoutProperty(l, "visibility", on ? "visible" : "none")); live.textContent = on ? S.t_fields_on : S.t_fields_off; });
  toggle("#fw-3d", (on) => { tilt = on; legend(); if (map) { map.setTerrain(on ? { source: "dem", exaggeration: 3 } : null); map.easeTo({ pitch: on ? 60 : 0, bearing: on ? -18 : 0, duration: reduce ? 0 : 1200 }); } });
}
void ST;
