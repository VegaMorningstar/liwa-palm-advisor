/* Farm dashboard: every palm block around Liwa, a glance first, the numbers one tap away.
   Data comes from scripts/maps/build_dashboard.py (site/dash/): block outlines (MOCCAE palm map, 2018),
   Sentinel-2 indices per block, the Abu Dhabi soil survey as a reference overlay. Nothing here is typed in by hand.

   Rules (HANDOFF A1.6 / A2.7):
     - a block with no weekly reading never shows a cause: the real blocks show a vigour change only, "unattributed";
     - every layer's source and date is in the legend, not in a tooltip;
     - the soil survey is hatched, so it is never mistaken for this season;
     - the example farm that does show a cause is labelled SIMULATED everywhere it appears.
   Two tiers: map (MapLibre, lazy) and picture (an SVG of the same blocks: no WebGL, Lite, Save-Data, slow device,
   reduced motion). The reader can switch. Motion: one easing for the fly-in, a short haze, a cross-fade into an
   illustrated palm pattern; reduced motion and Lite jump instead and skip the haze and the pattern. */

const app = document.getElementById("dash-app");
if (app) {
  const ST = JSON.parse(document.getElementById("strings").textContent);
  const S = ST.dash;
  const lang = document.documentElement.lang;
  const loc = lang === "ar" ? "ar-AE-u-nu-latn" : lang;
  const nf = (v, d = 2) => new Intl.NumberFormat(loc, { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
  const nf0 = (v) => new Intl.NumberFormat(loc, { maximumFractionDigits: 0 }).format(v);
  const nf1 = (v) => new Intl.NumberFormat(loc, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(v);
  const df = (iso) => new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const base = app.dataset.base, tiles = app.dataset.tiles;
  const docEl = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const live = document.getElementById("dash-live");
  const EASE = (t) => 1 - Math.pow(1 - t, 3);   // the site's one easing curve (ease-out cubic)

  // ----- tier: same signals as the 3D journey (device and connection, never screen size) -----
  const conn = navigator.connection || {};
  const lightTier = () => docEl.classList.contains("lite") || reduce || conn.saveData || /(^|-)[23]g$/.test(conn.effectiveType || "") ||
    (navigator.deviceMemory && navigator.deviceMemory < 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4) ||
    matchMedia("(max-width: 640px)").matches; // phones start with the light picture; the reader can switch to the map
  const gl = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (_) { return false; } })();
  const saved = localStorage.getItem("dash-mode");
  const wantMap = gl && (saved ? saved === "map" : !lightTier());

  // ----- colours (every layer also has a non-colour cue: outline weight and the status words) -----
  const COL = { normal: "#3E8E41", flag: "#E8A317", cause: "#B4472C", unknown: "#9A948A" };
  const RAMPS = {
    ndvi: { lo: 0.1, hi: 0.8, stops: ["#E8D9B0", "#B9C46A", "#5E9A3E", "#1E5F2E"] },
    ndmi: { lo: -0.15, hi: 0.2, stops: ["#E8D9B0", "#B7C9C0", "#5FA3B8", "#1D5C8A"] },
    si: { lo: 0.04, hi: 0.2, stops: ["#3B2F26", "#8A6A45", "#D6B26B", "#F7EBC9"] },
    ndre: { lo: 0.0, hi: 0.4, stops: ["#E8D9B0", "#B9C9A0", "#4FA58F", "#0F6E78"] },
    // change since 2019: net points of the block's area, orange = less green, blue = greener (colour-blind safe, the same pair as the Real map)
    chg: { lo: -50, hi: 50, stops: ["#B35806", "#FDB863", "#A8A69C", "#92C5DE", "#053061"] },
  };
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
  function ramp(key, v) {
    if (v == null) return COL.unknown;
    const r = RAMPS[key], t = Math.min(1, Math.max(0, (v - r.lo) / (r.hi - r.lo))) * (r.stops.length - 1);
    const i = Math.min(r.stops.length - 2, Math.floor(t));
    return mix(hex(r.stops[i]), hex(r.stops[i + 1]), t - i);
  }
  const SOIL = { none: "#CFE3B4", slight: "#E3D08A", moderate: "#D9A557", strong: "#B8683A", very_strong: "#7C2F1C" };
  const colorFor = (f, layer) => layer === "status" ? COL[f.properties.status] || COL.unknown : ramp(layer, f.properties[layer]);

  let blocks = null, soil = null, meta = null, map = null, ml = null, layer = "status", showSoil = false, selected = null, tilted = false, svgMode = !wantMap;
  const byId = new Map();

  // ----- data -----
  const getJSON = (u) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
  Promise.all([getJSON(base + "blocks.json"), getJSON(base + "meta.json")]).then(([b, m]) => {
    blocks = b; meta = m;
    blocks.features.forEach((f) => byId.set(f.properties.id, f));
    start();
  }).catch((e) => { console.error("dashboard:", e); const l = $("#dash-loading"); l.hidden = false; l.textContent = S.nodata; });

  const counts = () => {
    const f = blocks.features, flag = f.filter((x) => x.properties.status === "flag").length;
    return { n: f.length, flag };
  };
  const bbox = (g) => {
    let w = 180, s = 90, e = -180, n = -90;
    const walk = (c) => (typeof c[0] === "number" ? (w = Math.min(w, c[0]), e = Math.max(e, c[0]), s = Math.min(s, c[1]), n = Math.max(n, c[1])) : c.forEach(walk));
    walk(g.coordinates); return [w, s, e, n];
  };
  const weakest = () => {
    const f = blocks.features.filter((x) => x.properties.status === "flag");
    if (!f.length) return null;
    return f.sort((a, b) => ((a.properties.z && a.properties.z.ndvi) || 0) - ((b.properties.z && b.properties.z.ndvi) || 0) || b.properties.ha - a.properties.ha)[0];
  };

  function start() {
    $("#dash-loading").hidden = true;
    app.classList.add("dash-ready");
    buildList();
    wireControls();
    layerNote();
    glance();
    legend();
    if (wantMap) mountMap(); else mountSvg();
    const mb = $("#dash-mode");
    mb.hidden = !gl;
    mb.textContent = wantMap ? S.v_img : S.v_map;
    mb.addEventListener("click", () => { localStorage.setItem("dash-mode", wantMap ? "image" : "map"); location.reload(); });
  }

  // ----- block list: the keyboard and screen-reader route to every block -----
  function buildList() {
    const ul = $("#dash-list");
    const order = [...blocks.features].sort((a, b) => (b.properties.status === "flag") - (a.properties.status === "flag") || b.properties.ha - a.properties.ha);
    ul.innerHTML = "";
    order.forEach((f) => {
      const p = f.properties, li = document.createElement("li"), b = document.createElement("button");
      b.type = "button"; b.dataset.id = p.id;
      b.innerHTML = `<i class="dash-dot s-${p.status}" aria-hidden="true"></i><span>${fill(S.blk, { id: p.id })}</span><small>${fill(S.blk_ha, { ha: nf1(p.ha) })} · ${S["st_" + p.status]}</small>`;
      b.addEventListener("click", () => select(p.id, { fly: true, focusPanel: true }));
      li.append(b); ul.append(li);
    });
  }

  // the one-line plain-English description of the chosen layer (the same words are read out with each choice)
  function layerNote() { $("#dash-ld").textContent = S["d_" + layer] + (showSoil ? " " + S.d_soil : ""); }
  function wireControls() {
    $$("input[name='dash-layer']").forEach((r) => r.addEventListener("change", () => r.checked && setLayer(r.value)));
    $("#dash-soil").addEventListener("change", (e) => setSoil(e.target.checked));
    $$("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view)));
  }

  // ----- legend: each layer says where it comes from and which date -----
  function legend() {
    const L = $("#dash-legend"), c = meta.satellite.dates;
    let h = "";
    if (layer === "status") {
      h += `<ul class="dash-key">` + ["normal", "flag", "cause", "unknown"].map((k) =>
        `<li><i class="dash-dot s-${k}" aria-hidden="true"></i>${S["lg_" + k]}</li>`).join("") + `</ul>`;
    } else if (layer === "chg") {
      h += `<div class="dash-ramp"><span>${S.lg_chg_lo}</span><i style="background:linear-gradient(90deg,${RAMPS.chg.stops.join(",")})" aria-hidden="true"></i><span>${S.lg_chg_hi}</span></div><p class="dash-src">${S.lg_scale}</p>`;
    } else {
      const r = RAMPS[layer];
      h += `<div class="dash-ramp"><span>${S.lg_ramp_lo} ${nf(r.lo)}</span><i style="background:linear-gradient(90deg,${r.stops.join(",")})" aria-hidden="true"></i><span>${S.lg_ramp_hi} ${nf(r.hi)}</span></div>`;
      h += `<p class="dash-src">${S.lg_scale}</p>`;
      if (layer === "ndre") h += `<p class="dash-warn">${S.lg_ndre}</p>`;
    }
    h += layer === "chg" && meta.change
      ? `<p class="dash-src">${fill(S.src_chg, { then: meta.change.then, now: meta.change.now, px: nf1(meta.change.pixel_m) })}</p>`
      : `<p class="dash-src">${fill(S.src_s2, { date: df(c) })}</p><p class="dash-src">${S.src_bound}</p>`;
    if (showSoil) {
      h += `<ul class="dash-key dash-soilkey">` + Object.keys(SOIL).map((k) => `<li><i class="dash-hatch" style="--h:${SOIL[k]}" aria-hidden="true"></i>${S["soil_" + k]}</li>`).join("") + `</ul>`;
      h += `<p class="dash-src">${S.lg_soil_t}. ${S.src_soil}</p>`;
    }
    L.innerHTML = h;
  }

  // ----- the panel: a glance by default, a block's numbers on request -----
  const panel = $("#dash-panel");
  function glance() {
    const { n, flag } = counts();
    panel.innerHTML = `<h3 id="dash-pt">${S.g_t}</h3>
      <p class="dash-big"><b dir="ltr">${nf0(flag)}</b><span>/ ${nf0(n)}</span></p>
      <p class="dash-g" id="dash-glance">${fill(S.g_text, { flag: nf0(flag), n: nf0(n) })}</p>
      <p class="dash-unattr">${S.unattr}</p>
      <button type="button" class="btn-small" id="dash-sim">${S.sim_btn}</button>
      <details class="xp"><summary>${S.method}</summary><p>${S.method_p}</p></details>
      <details class="xp"><summary>${S.dm_t}</summary><p>${S.dm_p}</p></details>`;
    $("#dash-sim").addEventListener("click", simulated);
  }

  const INDEX = [["ndvi", "i_ndvi"], ["ndmi", "i_ndmi"], ["si", "i_si"], ["ndre", "i_ndre"]];
  async function select(id, { fly = false, focusPanel = false } = {}) {
    const f = byId.get(id); if (!f) return;
    selected = id;
    $$(".dash-list button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
    const p = f.properties;
    live.textContent = fill(S.live_sel, { id, s: S["s_" + p.status] });
    if (map) { map.setFilter("sel", ["==", ["get", "id"], id]); if (fly) flyTo(f); }
    if (svgMode) drawSelection();
    panel.innerHTML = `<h3 id="dash-pt">${fill(S.blk, { id })} <small>${fill(S.blk_ha, { ha: nf1(p.ha) })}</small></h3>
      <p class="dash-chip s-${p.status}"><i class="dash-dot s-${p.status}" aria-hidden="true"></i>${S["st_" + p.status]}</p>
      <p class="dash-g">${S["s_" + p.status]}</p>
      <div id="dash-vig" class="dash-vig" aria-busy="true"></div>
      <p class="dash-unattr">${S.unattr}</p>
      ${p.pass ? `<p class="dash-src">${fill(S.pass, { date: df(p.pass) })}</p>` : ""}
      <details class="xp dash-detail"><summary>${S.detail}</summary><div id="dash-detail" aria-busy="true">…</div></details>
      <button type="button" class="btn-small btn-ghost" id="dash-close">${S.close}</button>`;
    $("#dash-close").addEventListener("click", clearSelection);
    if (focusPanel) panel.focus({ preventScroll: false });
    else if (!matchMedia("(min-width: 960px)").matches) panel.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    try {
      const rec = await getJSON(`${base}block/${id}.json`);
      if (selected !== id) return;
      renderDetail(rec);
    } catch (_) { $("#dash-detail").textContent = S.nodata; const v = $("#dash-vig"); if (v) v.hidden = true; }
  }

  // Keyboard: Escape closes the open block panel (same as the Close button).
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && selected && $("#dash-app").contains(document.activeElement)) { clearSelection(); }
  });

  function clearSelection() {
    selected = null;
    $$(".dash-list button").forEach((b) => b.setAttribute("aria-pressed", "false"));
    if (map) { map.setFilter("sel", ["==", ["get", "id"], ""]); setIllustrated(false); }
    if (svgMode) drawSelection();
    glance();
  }

  function renderDetail(rec) {
    vigour(rec);
    const c = rec.current || {}, box = $("#dash-detail");
    const rows = INDEX.map(([k, lk]) => {
      const v = c[k], b = c[k + "_baseline"], z = c.z && c.z[k];
      return `<tr><th scope="row">${S[lk]}</th><td dir="ltr">${v == null ? "–" : nf(v)}</td><td dir="ltr">${b == null ? "–" : nf(b)}</td><td dir="ltr">${z == null || !isFinite(z) ? "–" : (z > 0 ? "+" : "") + nf1(z)}</td></tr>`;
    }).join("");
    let h = `<table class="dash-tab"><thead><tr><th scope="col"></th><th scope="col">${S.now}</th><th scope="col">${S.usual}</th><th scope="col">${S.z_col}</th></tr></thead><tbody>${rows}</tbody></table><p class="dash-src">${S.z_note}</p>`;
    // how much of the block the latest picture could actually see (the quality gate the flag relies on)
    const lastObs = rec.series.filter((o) => o.date === c.last_satellite_pass).pop();
    if (lastObs && lastObs.clear != null) h += `<p class="dash-src">${fill(S.clear_line, { pct: nf0(Math.round(lastObs.clear * 100)) })}</p>`;
    h += `<h4>${S.chart_t}</h4>` + INDEX.map(([k, lk]) => chart(rec, k, S[lk])).join("");
    const last = rec.series.filter((o) => o.et0 != null).pop();
    if (last) h += `<p class="dash-src">${fill(S.wx, { et: nf1(last.et0), rain: nf1(last.rain) })}</p>`;
    const bp = byId.get(rec.id) && byId.get(rec.id).properties;
    if (bp && bp.chg != null && meta.change) h += `<h4>${S.l_chg}</h4><p>${fill(S.chg_line, { then: meta.change.then, net: (bp.chg > 0 ? "+" : "") + nf1(bp.chg), loss: nf0(bp.chg_loss), gain: nf0(bp.chg_gain) })}</p>`;
    const sc = rec.soil && rec.soil.category;
    h += `<h4>${S.soil_t}</h4><p>${S["soil_" + (sc || "unknown")]}</p><p class="dash-src">${S.soil_note} ${S.src_soil}</p>`;
    box.innerHTML = h; box.removeAttribute("aria-busy");
  }

  // The block's plant vigour (NDVI) over every clear picture since 2023, with the usual line for each season and the
  // alert level (1.5 spreads below usual). "Usual" is the median of the same weeks (+/- 15 days) in the baseline years other
  // than the picture's own year, the same rule the flag uses (meta.rules). The first time two pictures in a row fall under the
  // alert level is marked, and only that: no collapse date, no cause. Nothing is drawn that the data does not support.
  function vigour(rec) {
    const box = $("#dash-vig"); if (!box) return;
    box.removeAttribute("aria-busy");
    const key = "ndvi", years = (meta.rules && meta.rules.baseline_years) || [2023, 2024, 2025];
    const obs = rec.series.filter((o) => o[key] != null).map((o) => ({ d: o.date, t: Date.parse(o.date + "T00:00:00Z"), y: +o.date.slice(0, 4), v: o[key] }));
    if (obs.length < 4) { box.innerHTML = `<h4>${S.vig_t}</h4><p class="dash-src">${S.vig_few}</p>`; return; }
    const doy = (t) => (t - Date.UTC(new Date(t).getUTCFullYear(), 0, 1)) / 864e5;
    const med = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
    const c = rec.current || {}, zz = c.z && c.z[key];
    const sdNow = zz && isFinite(zz) && zz !== 0 && c[key] != null && c[key + "_baseline"] != null ? Math.abs((c[key] - c[key + "_baseline"]) / zz) : null;
    const all = [];
    obs.forEach((o) => {
      const peers = obs.filter((q) => q.y !== o.y && years.includes(q.y) && Math.abs(doy(q.t) - doy(o.t)) <= 15).map((q) => q.v);
      if (peers.length >= 2) {
        const u = med(peers), mean = peers.reduce((x, y) => x + y, 0) / peers.length;
        const sd = sdNow != null ? sdNow : Math.sqrt(peers.reduce((x, y) => x + (y - mean) ** 2, 0) / peers.length);
        o.u = u; o.a = u - 1.5 * sd; o.low = o.v <= o.a;
      }
      all.push(o);
    });
    const W = 320, H = 150, L = 36, R = 8, T = 10, B = 24;
    const t0 = Date.UTC(2023, 9, 1), t1 = Math.max(...obs.map((o) => o.t)) + 20 * 864e5;
    const ys = obs.flatMap((o) => [o.v, o.u, o.a].filter((v) => v != null));
    const lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo || 0.1) * 0.12;
    const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R), Y = (v) => T + (1 - (v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - T - B);
    const pl = (arr, k) => arr.filter((o) => o[k] != null).map((o) => `${X(o.t).toFixed(1)},${Y(o[k]).toFixed(1)}`).join(" ");
    // the first run of two low pictures in a row, in the latest stretch of data
    let first = null;
    for (let i = 1; i < all.length; i++) if (all[i].low && all[i - 1].low && all[i - 1].d >= "2025-12-01") { first = all[i - 1]; break; }
    const lastObs = all[all.length - 1], stillLow = !!(first && lastObs.low);
    let g = "";
    const step = (hi - lo) > 0.3 ? 0.1 : 0.05;
    for (let v = Math.ceil((lo - pad) / step) * step; v <= hi + pad; v += step) g += `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${L - 5}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${v.toFixed(2)}</text>`;
    [2024, 2025, 2026].forEach((y) => { const x = X(Date.UTC(y, 0, 1)); if (x > L && x < W - R) g += `<line class="g y" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T}" y2="${H - B}"/><text x="${(x + 3).toFixed(1)}" y="${H - 8}">${y}</text>`; });
    const dots = all.map((o) => `<circle cx="${X(o.t).toFixed(1)}" cy="${Y(o.v).toFixed(1)}" r="${o.low ? 3.4 : 2.4}" class="${o.low ? "vp-low" : "vp"}"/>`).join("");
    const mark = first ? `<line class="vm" x1="${X(first.t).toFixed(1)}" x2="${X(first.t).toFixed(1)}" y1="${T}" y2="${H - B}"/><path class="vmf" d="M${X(first.t).toFixed(1)} ${T} l9 4 l-9 4Z"/>` : "";
    const lastU = [...all].reverse().find((o) => o.u != null) || {};
    const alt = fill(S.vig_alt, { id: rec.id, n: nf0(obs.length), a: df(obs[0].d), b: df(lastObs.d), v: nf(lastObs.v), u: lastU.u != null ? nf(lastU.u) : "–", t: lastU.a != null ? nf(lastU.a) : "–" });
    const note = first ? fill(S.vig_first, { date: df(first.d) }) + (stillLow ? " " + fill(S.vig_still, { date: df(lastObs.d) }) : "") : S.vig_none;
    box.innerHTML = `<h4>${S.vig_t}</h4><figure class="dash-chart dash-vigc"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${alt}" dir="ltr">${g}<polyline class="vu" points="${pl(all, "u")}"/><polyline class="va" points="${pl(all, "a")}"/><polyline class="vl" points="${pl(all, "v")}"/>${mark}${dots}</svg>
      <p class="dash-leg"><i class="vk vk-v"></i>${S.vig_val} <i class="vk vk-u"></i>${S.vig_usual} <i class="vk vk-a"></i>${S.vig_alert}</p></figure>
      <p class="dash-vignote"><strong>${note}</strong></p><p class="dash-src">${S.vig_note}</p>`;
  }

  // A small line chart: this year's line, and grey dots for the same weeks of the last three years.
  function chart(rec, key, name) {
    const W = 300, H = 90, P = 6;
    const t0 = Date.UTC(2025, 11, 1), t1 = Date.UTC(2026, 11, 31);
    const X = (d) => P + ((Date.parse(d + "T00:00:00Z") - t0) / (t1 - t0)) * (W - 2 * P);
    const cur = rec.series.filter((o) => o.date >= "2025-12-01" && o[key] != null);
    const old = rec.series.filter((o) => o.date < "2025-12-01" && o[key] != null);
    const shift = (d) => "2026" + d.slice(4);
    const vals = [...cur, ...old].map((o) => o[key]);
    if (!cur.length) return "";
    const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 0.1) * 0.15;
    const Y = (v) => H - P - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - 2 * P);
    const line = cur.map((o, i) => `${i ? "L" : "M"}${X(o.date).toFixed(1)} ${Y(o[key]).toFixed(1)}`).join("");
    const dots = old.map((o) => `<circle cx="${X(shift(o.date)).toFixed(1)}" cy="${Y(o[key]).toFixed(1)}" r="2.2" class="c-old"/>`).join("");
    const pts = cur.map((o) => `<circle cx="${X(o.date).toFixed(1)}" cy="${Y(o[key]).toFixed(1)}" r="2.4" class="c-cur"/>`).join("");
    const latest = cur[cur.length - 1][key], b = rec.current[key + "_baseline"];
    const alt = b == null ? fill(S.chart_alt_nb, { name, id: rec.id, n: nf0(cur.length), v: nf(latest) })
      : fill(S.chart_alt, { name, id: rec.id, n: nf0(cur.length), v: nf(latest), b: nf(b) });
    return `<figure class="dash-chart"><figcaption>${name}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${alt}" preserveAspectRatio="none">${dots}<path d="${line}" class="c-line"/>${pts}</svg>
      <p class="dash-leg"><i class="c-old-i"></i>${S.ch_base} <i class="c-cur-i"></i>${S.ch_this}</p></figure>`;
  }

  // ----- the example farm: made-up numbers, labelled SIMULATED -----
  function simulated() {
    const reads = [2.9, 3.1, 3.2, 3.4, 3.5, 3.5, 3.5, 3.5];
    const W = 300, H = 90, P = 8, lo = 2.5, hi = 4;
    const X = (i) => P + (i / (reads.length - 1)) * (W - 2 * P), Y = (v) => H - P - ((v - lo) / (hi - lo)) * (H - 2 * P);
    const path = reads.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join("");
    const pts = reads.map((v, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6" class="c-cur"/>`).join("");
    const J = ST.js, act = fill(J.act.LEACH, { pct: 5 });   // 3.5 mS/cm, drip: the same line the calculator shows on the worker page
    selected = null;
    $$(".dash-list button").forEach((b) => b.setAttribute("aria-pressed", "false"));
    if (map) { map.setFilter("sel", ["==", ["get", "id"], ""]); setIllustrated(false); }
    if (svgMode) drawSelection();
    panel.innerHTML = `<p class="dash-sim-banner" role="note"><strong>${S.sim_banner}</strong></p>
      <h3 id="dash-pt">${S.sim_t}</h3>
      <p class="dash-chip s-cause"><i class="dash-dot s-cause" aria-hidden="true"></i>${S.sim_cause}</p>
      <p class="dash-act"><b>${S.sim_action_t}</b> ${act}</p>
      <div class="dash-msg"><h4>${S.msg_t} <span class="dash-simtag">${S.msg_sim}</span></h4><div class="dash-bubble" dir="auto">${J.bands[1].name}. ${act}</div></div>
      <details class="xp"><summary>${S.detail}</summary>
        <p>${J.bands[1].name}. ${S.sim_basis}</p>
        <figure class="dash-chart"><figcaption>${S.sim_read}</figcaption>
          <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${fill(S.sim_alt, { v: reads.map((v) => nf1(v)).join(", ") })}" preserveAspectRatio="none"><path d="${path}" class="c-line"/>${pts}</svg></figure>
      </details>
      <button type="button" class="btn-small btn-ghost" id="dash-close">${S.sim_back}</button>`;
    $("#dash-close").addEventListener("click", clearSelection);
    panel.focus({ preventScroll: false });
    live.textContent = S.sim_banner;
  }

  // ----- layers -----
  function setLayer(l) {
    layer = l;
    if (map) paintLayer();
    if (svgMode) drawSvg();
    legend(); layerNote();
  }
  // The soil survey is the heaviest file, so it is fetched only when the reader turns it on.
  let soilPromise = null;
  const loadSoil = () => (soilPromise = soilPromise || getJSON(base + "soil.json").then((s) => { soil = s; if (map && map.getSource("soil")) map.getSource("soil").setData(soil); return s; }));
  async function setSoil(on) {
    showSoil = on;
    if (on && !soil) { try { await loadSoil(); } catch (_) { showSoil = false; $("#dash-soil").checked = false; live.textContent = S.nodata; return; } }
    if (map && map.getLayer("soil-fill")) { map.setLayoutProperty("soil-fill", "visibility", on ? "visible" : "none"); map.setLayoutProperty("soil-line", "visibility", on ? "visible" : "none"); }
    if (svgMode) drawSvg();
    legend(); layerNote();
  }
  function pinData() {
    return { type: "FeatureCollection", features: blocks.features.map((f) => {
      const b = bbox(f.geometry);
      return { type: "Feature", geometry: { type: "Point", coordinates: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] }, properties: f.properties };
    }) };
  }
  function paintLayer() {
    map.setPaintProperty("pins", "circle-color", ["get", "c_" + layer]);
    map.setPaintProperty("blocks-fill", "fill-color", ["get", "c_" + layer]);
    map.setPaintProperty("blocks-fill", "fill-opacity", layer === "status" ? 0.5 : 0.78);
  }

  // ----- the map (MapLibre, loaded when the section is near) -----
  function mountMap() {
    app.dataset.mode = "map";
    blocks.features.forEach((f) => { ["status", "ndvi", "ndmi", "si", "ndre", "chg"].forEach((k) => (f.properties["c_" + k] = colorFor(f, k))); });
    const io = new IntersectionObserver(async (es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      try {
        const css = document.createElement("link");
        css.rel = "stylesheet"; css.href = new URL("../map/vendor/maplibre-gl.css", import.meta.url).href;
        document.head.append(css);
        ml = await import("../map/vendor/maplibre-gl.mjs");
        build();
      } catch (_) { svgMode = true; app.dataset.mode = "svg"; mountSvg(); }
    }, { rootMargin: "400px 0px" });
    io.observe(app);
  }

  function hatchImage(color) {
    const c = document.createElement("canvas"); c.width = c.height = 16;
    const x = c.getContext("2d");
    x.fillStyle = color; x.globalAlpha = 0.55; x.fillRect(0, 0, 16, 16);
    x.globalAlpha = 1; x.strokeStyle = "rgba(255,255,255,.85)"; x.lineWidth = 2.2;
    x.beginPath(); x.moveTo(-2, 14); x.lineTo(14, -2); x.moveTo(2, 18); x.lineTo(18, 2); x.stroke();
    return x.getImageData(0, 0, 16, 16);
  }
  function palmImage() {   // a tiny drawn palm, tiled: the illustrated style the satellite view fades into
    const c = document.createElement("canvas"); c.width = c.height = 48;
    const x = c.getContext("2d");
    x.fillStyle = "rgba(244,229,190,.9)"; x.fillRect(0, 0, 48, 48);
    x.strokeStyle = "#7A5A33"; x.lineWidth = 2.4; x.beginPath(); x.moveTo(24, 42); x.quadraticCurveTo(22, 30, 24, 20); x.stroke();
    x.strokeStyle = "#3E8E41"; x.lineWidth = 2.6; x.lineCap = "round";
    [[-14, -3], [-9, -9], [0, -12], [9, -9], [14, -3]].forEach(([dx, dy]) => { x.beginPath(); x.moveTo(24, 20); x.quadraticCurveTo(24 + dx / 2, 20 + dy - 4, 24 + dx, 20 + dy + 3); x.stroke(); });
    return x.getImageData(0, 0, 48, 48);
  }

  function build() {
    const [w, s, e, n] = meta.bbox, abs = new URL(tiles, location.href).href;
    map = new ml.Map({
      container: "dash-map",
      style: { version: 8, sources: {
        sat: { type: "raster", tiles: [`${abs}satellite/{z}/{x}/{y}.webp`], tileSize: 256, minzoom: 8, maxzoom: 13, bounds: [w, s, e, n], attribution: "Copernicus Sentinel-2" },
        dem: { type: "raster-dem", tiles: [`${abs}terrain/{z}/{x}/{y}.png`], encoding: "terrarium", tileSize: 256, minzoom: 8, maxzoom: 11, bounds: [w, s, e, n] },
        blocks: { type: "geojson", data: blocks }, pins: { type: "geojson", data: pinData() }, soil: { type: "geojson", data: soil || { type: "FeatureCollection", features: [] } },
      }, layers: [
        { id: "bg", type: "background", paint: { "background-color": "#1a2328" } },
        { id: "sat", type: "raster", source: "sat", paint: { "raster-fade-duration": reduce ? 0 : 200 } },
      ] },
      bounds: [[w, s], [e, n]], maxBounds: [[w - 0.4, s - 0.3], [e + 0.4, n + 0.3]], minZoom: 8, maxZoom: 17, maxPitch: 70,
      cooperativeGestures: true, attributionControl: { compact: true }, fadeDuration: reduce ? 0 : 250,
      locale: { "NavigationControl.ResetBearing": S.north },
    });
    window.__dashMap = map; // handle for tests and debugging
    map.addControl(new ml.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
    map.addControl(new ml.ScaleControl({ unit: "metric" }), "bottom-left");
    map.on("error", () => {});
    map.on("load", () => {
      Object.entries(SOIL).forEach(([k, c]) => map.addImage("hatch-" + k, hatchImage(c)));
      map.addImage("palms", palmImage());
      map.addLayer({ id: "soil-fill", type: "fill", source: "soil", layout: { visibility: "none" },
        paint: { "fill-opacity": 0.6, "fill-pattern": ["match", ["get", "c"], ...Object.keys(SOIL).flatMap((k) => [k, "hatch-" + k]), "hatch-none"] } });
      map.addLayer({ id: "soil-line", type: "line", source: "soil", layout: { visibility: "none" }, paint: { "line-color": "#5B3A24", "line-width": 0.8, "line-dasharray": [2, 2], "line-opacity": 0.7 } });
      map.addLayer({ id: "blocks-fill", type: "fill", source: "blocks", paint: { "fill-color": ["get", "c_status"], "fill-opacity": 0.5 } });
      map.addLayer({ id: "ill", type: "fill", source: "blocks", filter: ["==", ["get", "id"], ""],
        paint: { "fill-pattern": "palms", "fill-opacity": 0, "fill-opacity-transition": { duration: reduce ? 0 : 900 } } });
      map.addLayer({ id: "blocks-line", type: "line", source: "blocks", paint: {
        "line-color": ["get", "c_status"], "line-width": ["interpolate", ["linear"], ["zoom"], 8, ["match", ["get", "status"], "flag", 2, 1.2], 13, ["match", ["get", "status"], "flag", 3.4, 1.8]],
        "line-dasharray": ["literal", [1, 0]] } });
      map.addLayer({ id: "unknown-line", type: "line", source: "blocks", filter: ["==", ["get", "status"], "unknown"],
        paint: { "line-color": COL.unknown, "line-width": 1.6, "line-dasharray": [2, 2] } });
      // Pins: at the whole-area view a block is only a pixel or two wide, so each one is also a coloured dot.
      map.addLayer({ id: "pins", type: "circle", source: "pins", paint: {
        "circle-color": ["get", "c_status"], "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1.5,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, ["match", ["get", "status"], "flag", 6, 4.5], 12, ["match", ["get", "status"], "flag", 9, 7]],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], 10.2, 0.95, 11.6, 0], "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 10.2, 1, 11.6, 0] } });
      map.addLayer({ id: "sel", type: "line", source: "blocks", filter: ["==", ["get", "id"], ""], paint: { "line-color": "#FFFFFF", "line-width": 4 } });
      ["blocks-fill", "pins"].forEach((l) => map.on("click", l, (ev) => { const f = ev.features && ev.features[0]; if (f) select(f.properties.id, { fly: true }); }));
      ["blocks-fill", "pins"].forEach((l) => { map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer")); map.on("mouseleave", l, () => (map.getCanvas().style.cursor = "")); });
      map.fitBounds([[w, s], [e, n]], { duration: 0, padding: 8 });
      if (showSoil) { map.setLayoutProperty("soil-fill", "visibility", "visible"); map.setLayoutProperty("soil-line", "visibility", "visible"); }
      if (layer !== "status") paintLayer();
      app.classList.add("dash-map-ready");
      $("#dash-3d").hidden = false;
      $("#dash-3d").addEventListener("click", () => setTilt(!tilted));
      map.resize();
    });
    map.once("idle", () => map.resize());
    new ResizeObserver(() => map.resize()).observe($("#dash-map"));
  }

  // The fly-in: one easing, a short haze while moving, then the satellite fades into the drawn palm pattern.
  function flyTo(f) {
    const b = bbox(f.geometry);
    const opts = { padding: { top: 40, bottom: 40, left: 40, right: 40 }, maxZoom: 16, pitch: tilted ? 55 : 0, bearing: 0 };
    setIllustrated(false);
    if (reduce || docEl.classList.contains("lite")) { map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { ...opts, duration: 0 }); return; }
    app.classList.add("dash-flying");
    map.once("moveend", () => { app.classList.remove("dash-flying"); setIllustrated(true, f.properties.id); });
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { ...opts, duration: 2400, curve: 1.5, easing: EASE });
  }
  function setIllustrated(on, id) {
    if (!map || !map.getLayer("ill")) return;
    if (on) map.setFilter("ill", ["==", ["get", "id"], id]);
    map.setPaintProperty("ill", "fill-opacity", on ? 0.5 : 0);
  }
  function setTilt(on) {
    tilted = on; map.setTerrain(on ? { source: "dem", exaggeration: 2.5 } : null);
    $("#dash-3d").setAttribute("aria-pressed", String(on));
    const o = { pitch: on ? 60 : 0, bearing: on ? -15 : 0 };
    reduce ? map.jumpTo(o) : map.easeTo({ ...o, duration: 1200, easing: EASE });
  }
  function view(v) {
    live.textContent = fill(S.live_view, { v: v === "all" ? S.v_all : S.v_weak });
    if (v === "weak") { const f = weakest(); if (f) select(f.properties.id, { fly: true }); return; }
    clearSelection();
    if (map) { const [w, s, e, n] = meta.bbox; map.stop(); setTerrainOff(); map.fitBounds([[w, s], [e, n]], { pitch: 0, bearing: 0, duration: reduce ? 0 : 1600, easing: EASE }); }
    if (svgMode) { selected = null; drawSvg(); }
  }
  function setTerrainOff() { if (tilted) { tilted = false; map.setTerrain(null); $("#dash-3d").setAttribute("aria-pressed", "false"); } }

  // ----- picture mode: the same blocks as one SVG (no WebGL, light tier) -----
  function mountSvg() {
    svgMode = true; app.dataset.mode = "svg";
    $("#dash-map").hidden = true;
    // <svg> has no .hidden property (it is HTML-only), so the attribute must be removed explicitly.
    $("#dash-svg").removeAttribute("hidden");
    live.textContent = S.live_img;
    drawSvg();
  }
  const merc = ([x, y]) => [x, -Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 360)) * (180 / Math.PI)];
  function drawSvg() {
    const svg = $("#dash-svg"), [w, s, e, n] = meta.bbox;
    const A = merc([w, n]), B = merc([e, s]), W = B[0] - A[0], H = B[1] - A[1];
    // Frame the blocks themselves (with a margin), not the whole survey box, so the picture is not mostly empty.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    blocks.features.forEach((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).forEach((pl) => pl[0].forEach((c) => {
      const m = merc(c); x0 = Math.min(x0, m[0] - A[0]); x1 = Math.max(x1, m[0] - A[0]); y0 = Math.min(y0, m[1] - A[1]); y1 = Math.max(y1, m[1] - A[1]);
    })));
    const pad = Math.max(x1 - x0, y1 - y0) * 0.05;
    svg.setAttribute("viewBox", `${(x0 - pad).toFixed(3)} ${(y0 - pad).toFixed(3)} ${(x1 - x0 + 2 * pad).toFixed(3)} ${(y1 - y0 + 2 * pad).toFixed(3)}`);
    const P = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map((poly) =>
      "M" + poly.map((ring) => ring.map((c, i) => { const m = merc(c); return `${i ? "L" : ""}${(m[0] - A[0]).toFixed(4)} ${(m[1] - A[1]).toFixed(4)}`; }).join("")).join("ZM") + "Z").join("");
    let h = `<defs>${Object.entries(SOIL).map(([k, c]) => `<pattern id="hp-${k}" width="0.012" height="0.012" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.012" height="0.012" fill="${c}" opacity=".6"/><rect width="0.004" height="0.012" fill="#fff" opacity=".8"/></pattern>`).join("")}</defs>`;
    h += `<rect x="${(x0 - pad - 5).toFixed(3)}" y="${(y0 - pad - 5).toFixed(3)}" width="${(x1 - x0 + 2 * pad + 10).toFixed(3)}" height="${(y1 - y0 + 2 * pad + 10).toFixed(3)}" fill="#1b2529"/>`;
    if (showSoil) h += soil.features.map((f) => `<path d="${P(f.geometry)}" fill="url(#hp-${f.properties.c})" stroke="#5B3A24" stroke-width=".004" stroke-dasharray=".02 .02" />`).join("");
    h += blocks.features.map((f) => {
      const p = f.properties;
      return `<path class="dash-blk" data-id="${p.id}" d="${P(f.geometry)}" fill="${colorFor(f, layer)}" fill-opacity="${layer === "status" ? 0.6 : 0.85}" stroke="${COL[p.status] || COL.unknown}" stroke-width="${p.status === "flag" ? 0.03 : 0.015}"${p.status === "unknown" ? ' stroke-dasharray=".04 .04"' : ""}/>`;
    }).join("");
    h += `<g id="dash-sel"></g>`;
    svg.innerHTML = h;
    $$(".dash-blk", svg).forEach((el) => el.addEventListener("click", () => select(el.dataset.id)));
    drawSelection();
  }
  function drawSelection() {
    const g = $("#dash-sel"); if (!g) return;
    const f = selected && byId.get(selected);
    if (!f) { g.innerHTML = ""; return; }
    const [w, s, e, n] = meta.bbox, A = merc([w, n]);
    const poly = (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates);
    const d = "M" + poly.map((pl) => pl.map((ring) => ring.map((c, i) => { const m = merc(c); return `${i ? "L" : ""}${(m[0] - A[0]).toFixed(4)} ${(m[1] - A[1]).toFixed(4)}`; }).join("")).join("ZM")).join("ZM") + "Z";
    g.innerHTML = `<path d="${d}" fill="none" stroke="#fff" stroke-width=".05"/><path d="${d}" fill="none" stroke="#24170F" stroke-width=".02"/>`;
  }
}
