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
  // The plant-vigour layer can show any picture date (the time slider); every other layer shows the latest picture.
  const valFor = (f, l) => (l === "ndvi" && tIdx != null && region ? region.ndvi[tIdx][region.col.get(f.properties.id)] : f.properties[l]);
  const colorFor = (f, layer) => layer === "status" ? COL[f.properties.status] || COL.unknown : ramp(layer, valFor(f, layer));

  let blocks = null, est = null, showEst = true, soil = null, meta = null, region = null, tIdx = null, cmpOn = false, map2 = null, map = null, ml = null, layer = "status", showSoil = false, selected = null, tilted = false, svgMode = !wantMap;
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
    loadEst().then(() => { if (svgMode) drawSvg(); }).catch(() => {});
    $("#dash-caveat").hidden = false;
    getJSON(base + "region.json").then((r) => { region = r; region.col = new Map(r.ids.map((id, i) => [id, i])); setupTime(); buildAnalysis(); }).catch(() => {});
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
  function layerNote() { $("#dash-ld").textContent = (["ndvi", "ndmi", "si", "ndre"].includes(layer) ? S["l_" + layer] + ": " : "") + S["d_" + layer] + (showSoil ? " " + S.d_soil : "") + (showEst ? " " + S.d_est : ""); }
  function wireControls() {
    $$("input[name='dash-layer']").forEach((r) => r.addEventListener("change", () => r.checked && setLayer(r.value)));
    $("#dash-soil").addEventListener("change", (e) => setSoil(e.target.checked));
    $("#dash-est").addEventListener("change", (e) => setEst(e.target.checked));
    $$("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view)));
  }

  // ----- legend: each layer says where it comes from and which date -----
  function legend() {
    const L = $("#dash-legend"), c = (layer === "ndvi" && tIdx != null && region) ? region.dates[tIdx] : meta.satellite.dates;
    let h = "";
    // the middle block on the scale: turns an abstract range into "here is where most of Liwa actually sits"
    const tick = (lo, hi, fmt) => {
      const v = blocks.features.map((f) => valFor(f, layer)).filter((x) => x != null && isFinite(x)).sort((x, y) => x - y);
      if (!v.length) return ["", ""];
      const m = v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
      return [`<b class="dash-tick" style="left:${(Math.min(1, Math.max(0, (m - lo) / (hi - lo))) * 100).toFixed(1)}%"></b>`, `<p class="dash-src">${fill(S.lg_mid, { v: fmt(m) })}</p>`];
    };
    if (cmpOn) {
      h += `<div class="dash-ramp" dir="ltr"><span>${S.lg_ramp_lo}</span><i style="background:linear-gradient(90deg,#74C476,#00441B)" aria-hidden="true"></i><span>${S.lg_ramp_hi}</span></div><p class="dash-src">${S.cmp_leg}</p>`;
      h += `<p class="dash-src">${fill(S.src_chg, { then: meta.change.then, now: meta.change.now, px: nf1(meta.change.pixel_m) })}</p>`;
      L.innerHTML = h; return;
    }
    if (layer === "status") {
      h += `<ul class="dash-key">` + ["normal", "flag", "cause", "unknown"].map((k) =>
        `<li><i class="dash-dot s-${k}" aria-hidden="true"></i>${S["lg_" + k]}</li>`).join("") + `</ul>`;
    } else if (layer === "chg") {
      const [t, m] = tick(RAMPS.chg.lo, RAMPS.chg.hi, (x) => (x > 0 ? "+" : "") + nf1(x));
      h += `<div class="dash-ramp" dir="ltr"><span>${S.lg_chg_lo}</span><i style="background:linear-gradient(90deg,${RAMPS.chg.stops.join(",")})" aria-hidden="true">${t}</i><span>${S.lg_chg_hi}</span></div>${m}<p class="dash-src">${S.lg_scale}</p>`;
    } else {
      const r = RAMPS[layer], [t, m] = tick(r.lo, r.hi, nf);
      h += `<div class="dash-ramp" dir="ltr"><span>${S.lg_ramp_lo} ${nf(r.lo)}</span><i style="background:linear-gradient(90deg,${r.stops.join(",")})" aria-hidden="true">${t}</i><span>${S.lg_ramp_hi} ${nf(r.hi)}</span></div>${m}`;
      h += `<p class="dash-src">${S.lg_scale}</p>`;
      if (layer === "ndre") h += `<p class="dash-warn">${S.lg_ndre}</p>`;
    }
    h += layer === "chg" && meta.change
      ? `<p class="dash-src">${fill(S.src_chg, { then: meta.change.then, now: meta.change.now, px: nf1(meta.change.pixel_m) })}</p>`
      : `<p class="dash-src">${fill(S.src_s2, { date: df(c) })}</p>${map && !sentinelView ? `<p class="dash-src">${S.img_note}</p>` : ""}<p class="dash-src">${S.src_bound}</p>`;
    if (showEst && layer !== "chg") h += `<ul class="dash-key"><li><i class="dash-dot dash-estdot" aria-hidden="true"></i>${S.est_lg}</li></ul>`;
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
  // One line per block: its status now, and whether it is greener or less green than in the first year of the change map.
  // Both halves come from the block's own data (status from the flag rule, net change from the change map); nothing is inferred.
  function narrative(p) {
    const st = S["st_" + p.status] || "";
    if (p.chg == null || !meta.change) return fill(S.narr0, { st });
    const k = Math.abs(p.chg) < 2 ? "n_same" : p.chg > 0 ? "n_up" : "n_down";
    return fill(S.narr, { st, trend: fill(S[k], { then: meta.change.then }) });
  }
  async function select(id, { fly = false, focusPanel = false } = {}) {
    const f = byId.get(id); if (!f) return;
    selected = id;
    $$(".dash-list button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
    const p = f.properties;
    live.textContent = fill(S.live_sel, { id, s: S["s_" + p.status] });
    if (map) { map.setFilter("sel", ["==", ["get", "id"], id]); if (fly) flyTo(f); }
    if (svgMode) drawSelection();
    panel.innerHTML = `<h3 id="dash-pt">${fill(S.blk, { id })} <small>${fill(S.blk_ha, { ha: nf1(p.ha) })}</small></h3>
      <p class="dash-narr">${narrative(p)}</p>
      <p class="dash-chip s-${p.status}"><i class="dash-dot s-${p.status}" aria-hidden="true"></i>${S["st_" + p.status]}</p>
      <p class="dash-g">${S["s_" + p.status]}</p>
      ${shapeSvg(f)}
      <div id="dash-vig" class="dash-vig" aria-busy="true"></div>
      <p class="dash-unattr">${S.unattr}</p>
      ${p.pass ? `<p class="dash-src">${fill(S.pass, { date: df(p.pass) })}</p>` : ""}
      <details class="xp dash-detail"><summary>${S.detail}</summary><div id="dash-detail" aria-busy="true">…</div></details>
      <div class="dash-acts"><button type="button" class="btn-small btn-ghost" id="dash-close">${S.close}</button><button type="button" class="btn-small btn-ghost" id="dash-print">${S.print}</button></div>`;
    $("#dash-close").addEventListener("click", clearSelection);
    $("#dash-print").addEventListener("click", printBlock);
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
    if (map) { map.setFilter("sel", ["==", ["get", "id"], ""]); if (map.getLayer("est-sel")) map.setFilter("est-sel", ["==", ["get", "id"], ""]); setIllustrated(false); }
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
    map.setPaintProperty("blocks-fill", "fill-opacity", cmpOn ? 0 : layer === "status" ? 0.5 : 0.78);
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

  // A global satellite basemap sits under the Liwa tiles, so zooming out always shows real geography (the Gulf coast, the
  // desert around the oasis) instead of an empty edge. Sentinel-2 cloudless by EOX; the project's own, newer tiles draw over it in the study area.
  const BASEMAP = { tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg"], tileSize: 256, minzoom: 0, maxzoom: 13,
    attribution: "Sentinel-2 cloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2023)" };
  // What the eye looks at: Esri World Imagery (Maxar and others, finer than Sentinel-2's 10 m). What the numbers use stays Sentinel-2:
  // the colours, the indices and the change map are all computed from it, and the reader can switch the picture to it.
  const ESRI = { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, minzoom: 0, maxzoom: 17,
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community" };
  let sentinelView = false;
  const BOUNDS_PAD = 3;   // degrees of room to pan and zoom out beyond the study area
  const rectFeature = (b) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]] } });
  function build() {
    const [w, s, e, n] = meta.bbox, abs = new URL(tiles, location.href).href;
    map = new ml.Map({
      container: "dash-map",
      style: { version: 8, sources: {
        base: { type: "raster", ...BASEMAP }, esri: ESRI,
        sat: { type: "raster", tiles: [`${abs}satellite/{z}/{x}/{y}.webp`], tileSize: 256, minzoom: 8, maxzoom: 13, bounds: [w, s, e, n], attribution: "Copernicus Sentinel-2" },
        dem: { type: "raster-dem", tiles: [`${abs}terrain/{z}/{x}/{y}.png`], encoding: "terrarium", tileSize: 256, minzoom: 8, maxzoom: 11, bounds: [w, s, e, n] },
        area: { type: "geojson", data: { type: "FeatureCollection", features: [rectFeature([w, s, e, n])] } },
        blocks: { type: "geojson", data: blocks }, est: { type: "geojson", data: { type: "FeatureCollection", features: [] } }, pins: { type: "geojson", data: pinData() }, soil: { type: "geojson", data: soil || { type: "FeatureCollection", features: [] } },
      }, layers: [
        { id: "bg", type: "background", paint: { "background-color": "#1a2328" } },
        { id: "base", type: "raster", source: "base", paint: { "raster-fade-duration": reduce ? 0 : 200, "raster-saturation": -0.15, "raster-brightness-max": 0.9 } },
        { id: "esri", type: "raster", source: "esri", paint: { "raster-fade-duration": reduce ? 0 : 200 } },
        { id: "sat", type: "raster", source: "sat", layout: { visibility: "none" }, paint: { "raster-fade-duration": reduce ? 0 : 200 } },
        // Relief: a soft shade from the height data, so the dunes read as dunes even from above.
        { id: "hill", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": "#2A1D10", "hillshade-highlight-color": "#FFF3D6", "hillshade-accent-color": "#5A4026", "hillshade-illumination-direction": 315 } },
        { id: "area-line", type: "line", source: "area", paint: { "line-color": "#F2E7CE", "line-width": 1.2, "line-opacity": 0.7, "line-dasharray": [3, 3] } },
      ] },
      bounds: [[w, s], [e, n]], fitBoundsOptions: { padding: 24 },
      maxBounds: [[w - BOUNDS_PAD, s - BOUNDS_PAD], [e + BOUNDS_PAD, n + BOUNDS_PAD]], minZoom: 5, maxZoom: 18, maxPitch: 70,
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
      // Estimated farm patches: a different outline (thin, dashed, white), no status colour, never merged with the official blocks.
      const ev = showEst ? "visible" : "none";
      map.addLayer({ id: "est-fill", type: "fill", source: "est", layout: { visibility: ev }, paint: { "fill-color": "#FFFFFF", "fill-opacity": 0.07 } });
      // Confidence halo: a soft, wide blur under the dashed edge, so an estimated boundary reads as "about here", not a surveyed line.
      map.addLayer({ id: "est-halo", type: "line", source: "est", layout: { visibility: ev }, paint: { "line-color": "#D9CCF5", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 14], "line-blur": ["interpolate", ["linear"], ["zoom"], 10, 3, 15, 10], "line-opacity": 0.45 } });
      map.addLayer({ id: "est-line", type: "line", source: "est", layout: { visibility: ev }, paint: { "line-color": "#FFFFFF", "line-width": 1.1, "line-opacity": 0.8, "line-dasharray": [1.5, 2.5] } });
      map.addLayer({ id: "est-sel", type: "line", source: "est", filter: ["==", ["get", "id"], ""], paint: { "line-color": "#FFFFFF", "line-width": 3 } });
      loadEst().then(() => map.getSource("est") && map.getSource("est").setData(est)).catch(() => {});
      map.on("click", "est-fill", (ev2) => { const f = ev2.features && ev2.features[0]; if (f) selectEst(f.properties); });
      map.on("mouseenter", "est-fill", () => (map.getCanvas().style.cursor = "pointer")); map.on("mouseleave", "est-fill", () => (map.getCanvas().style.cursor = ""));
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
      map.fitBounds([[w, s], [e, n]], { duration: 0, padding: 24 });
      if (showSoil) { map.setLayoutProperty("soil-fill", "visibility", "visible"); map.setLayoutProperty("soil-line", "visibility", "visible"); }
      if (layer !== "status") paintLayer();
      app.classList.add("dash-map-ready");
      if (matchMedia("(max-width: 700px)").matches) $$(".maplibregl-ctrl-attrib", $("#dash-map")).forEach((a) => a.classList.remove("maplibregl-compact-show")); // credits stay one tap away (the i button)
      $("#dash-3d").hidden = false;
      $("#dash-3d").addEventListener("click", () => setTilt(!tilted));
      $("#dash-img").hidden = false;
      $("#dash-img").addEventListener("click", () => setImagery(!sentinelView));
      $("#dash-cmp").hidden = false;
      $("#dash-cmp").addEventListener("click", () => setCompare(!cmpOn));
      $("#dash-cmprange").addEventListener("input", (e) => setCmpPos(+e.target.value));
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
  // Terrain view. The height data covers the study area only, so while it is on the camera stays over it (outside, the ground
  // would drop to sea level in one step). A low sun and a raking angle are what show dune relief; the hillshade layer is always on.
  function setTilt(on) {
    tilted = on;
    const [w, s, e, n] = meta.bbox, q = 0.04;
    map.setMaxBounds(on ? [[w - q, s - q], [e + q, n + q]] : [[w - BOUNDS_PAD, s - BOUNDS_PAD], [e + BOUNDS_PAD, n + BOUNDS_PAD]]);
    map.setMinZoom(on ? 8 : 5);
    map.setTerrain(on ? { source: "dem", exaggeration: 3 } : null);
    if (map.setSky) map.setSky(on ? { "sky-color": "#9DB7C9", "horizon-color": "#EBD9B4", "fog-color": "#E4CFA2", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.8, "fog-ground-blend": 0.4 } : { "sky-color": "#000", "horizon-color": "#000", "fog-color": "#000", "sky-horizon-blend": 0, "horizon-fog-blend": 0, "fog-ground-blend": 0 });
    $("#dash-3d").setAttribute("aria-pressed", String(on));
    const o = { pitch: on ? 62 : 0, bearing: on ? -20 : 0 };
    reduce ? map.jumpTo(o) : map.easeTo({ ...o, duration: 1200, easing: EASE });
  }
  function view(v) {
    live.textContent = fill(S.live_view, { v: v === "all" ? S.v_all : S.v_weak });
    if (v === "weak") { const f = weakest(); if (f) select(f.properties.id, { fly: true }); return; }
    clearSelection();
    if (map) { const [w, s, e, n] = meta.bbox; map.stop(); setTerrainOff(); map.fitBounds([[w, s], [e, n]], { pitch: 0, bearing: 0, padding: 24, duration: reduce ? 0 : 1600, easing: EASE }); }
    if (svgMode) { selected = null; drawSvg(); }
  }
  function setTerrainOff() { if (tilted) setTilt(false); }


  function setImagery(sentinel) {
    sentinelView = sentinel;
    const set = (m) => { if (!m) return; m.setLayoutProperty("esri", "visibility", sentinel ? "none" : "visible"); m.setLayoutProperty("sat", "visibility", sentinel ? "visible" : "none"); };
    set(map); set(map2);
    const b = $("#dash-img"); b.setAttribute("aria-pressed", String(sentinel));
    live.textContent = sentinel ? S.img_live_s2 : S.img_live_hi;
    legend();
  }

  // ----- estimated farm patches (from imagery; not an official boundary) -----
  let estPromise = null;
  const loadEst = () => (estPromise = estPromise || getJSON(base + "estimated.json").then((d) => (est = d)));
  async function setEst(on) {
    showEst = on;
    if (on && !est) { try { await loadEst(); } catch (_) { showEst = false; $("#dash-est").checked = false; live.textContent = S.nodata; return; } if (map && map.getSource("est")) map.getSource("est").setData(est); }
    if (map && map.getLayer("est-fill")) ["est-fill", "est-halo", "est-line"].forEach((l) => map.setLayoutProperty(l, "visibility", on ? "visible" : "none"));
    if (svgMode) drawSvg();
    legend(); layerNote();
  }
  function selectEst(p) {
    selected = null;
    $$(".dash-list button").forEach((b) => b.setAttribute("aria-pressed", "false"));
    if (map) { map.setFilter("sel", ["==", ["get", "id"], ""]); map.setFilter("est-sel", ["==", ["get", "id"], p.id]); setIllustrated(false); }
    const area = p.kind === "area", name = fill(area ? S.est_area_blk : S.est_blk, { id: p.id });
    panel.innerHTML = `<h3 id="dash-pt">${name} <small>${fill(S.blk_ha, { ha: nf1(p.ha) })}</small></h3>
      <p class="dash-chip s-unknown"><i class="dash-dot s-unknown" aria-hidden="true"></i>${S.est_chip}</p>
      <p class="dash-g">${area ? S.est_area_panel : S.est_panel}</p>
      <div class="dash-acts"><button type="button" class="btn-small btn-ghost" id="dash-close">${S.close}</button></div>`;
    $("#dash-close").addEventListener("click", () => { if (map) map.setFilter("est-sel", ["==", ["get", "id"], ""]); clearSelection(); });
    panel.focus({ preventScroll: false });
    live.textContent = name + ". " + S.est_chip;
  }

  // ----- one picture date at a time: the plant-vigour layer for any of the dates where nearly every block was clear -----
  function setupTime() {
    const box = $("#dash-time"), rng = $("#dash-tmrange");
    rng.max = String(region.dates.length - 1); rng.value = rng.max;
    box.hidden = false;
    const show = () => {
      if (tIdx == null) { $("#dash-tmout").textContent = fill(S.tm_t + ": {d}", { d: df(meta.satellite.dates) }); return; }
      const n = region.ndvi[tIdx].filter((v) => v != null).length;
      $("#dash-tmout").textContent = fill(S.tm_out, { date: df(region.dates[tIdx]), n: nf0(n), m: nf0(region.ids.length) });
    };
    const apply = (i) => {
      tIdx = i;
      blocks.features.forEach((f) => { f.properties.c_ndvi = colorFor(f, "ndvi"); });
      if (map && map.getSource("blocks")) { map.getSource("blocks").setData(blocks); map.getSource("pins").setData(pinData()); }
      const r = $("input[name='dash-layer'][value='ndvi']"); r.checked = true;
      setLayer("ndvi"); show();
    };
    rng.addEventListener("input", () => { if (cmpOn) setCompare(false); apply(+rng.value); });
    $("#dash-tmlatest").addEventListener("click", () => { rng.value = rng.max; apply(null); });
    show();
  }

  // ----- compare 2019 and now: two maps on the same camera, the 2019 one clipped by a slider -----
  const veg = (abs, name) => ({ type: "raster", tiles: [`${abs}${name}/{z}/{x}/{y}.png`], tileSize: 256, minzoom: 8, maxzoom: 13, bounds: meta.bbox });
  const cmpLine = { id: "cmp-line", type: "line", source: "blocks", paint: { "line-color": "rgba(255,255,255,.55)", "line-width": 0.9 } };
  function setCmpPos(v) {
    $("#dash-cmpbar").style.setProperty("--pct", v + "%");
    $("#dash-map2").style.clipPath = `inset(0 ${100 - v}% 0 0)`;
  }
  let syncFn = null;
  function setCompare(on) {
    if (!map || on === cmpOn) return;
    const abs = new URL(tiles, location.href).href, [w, s, e, n] = meta.bbox;
    cmpOn = on;
    const btn = $("#dash-cmp"); btn.setAttribute("aria-pressed", String(on)); btn.textContent = on ? S.cmp_off : S.cmp_btn;
    $("#dash-cmpbar").hidden = !on; $("#dash-map2").hidden = !on; $("#dash-cmphint").hidden = !on;
    if (on) {
      clearSelection(); setTerrainOff(); $("#dash-3d").disabled = true;
      map.addSource("vegnow", veg(abs, "vegetation"));
      map.addLayer({ id: "veg-now", type: "raster", source: "vegnow" }, "soil-fill");
      map.addLayer(cmpLine);
      ["blocks-line", "unknown-line", "pins"].forEach((l) => map.setLayoutProperty(l, "visibility", "none"));
      map.setPaintProperty("blocks-fill", "fill-opacity", 0);
      map2 = new ml.Map({
        container: "dash-map2", interactive: false, attributionControl: false, fadeDuration: 0, minZoom: map.getMinZoom(), maxPitch: 0,
        center: map.getCenter(), zoom: map.getZoom(), bearing: 0, pitch: 0,
        style: { version: 8, sources: {
          base: { type: "raster", ...BASEMAP }, esri: ESRI,
          sat: { type: "raster", tiles: [`${abs}satellite/{z}/{x}/{y}.webp`], tileSize: 256, minzoom: 8, maxzoom: 13, bounds: [w, s, e, n] },
          dem: { type: "raster-dem", tiles: [`${abs}terrain/{z}/{x}/{y}.png`], encoding: "terrarium", tileSize: 256, minzoom: 8, maxzoom: 11, bounds: [w, s, e, n] },
          vegthen: veg(abs, "vegetation_then"), blocks: { type: "geojson", data: blocks },
        }, layers: [
          { id: "bg", type: "background", paint: { "background-color": "#1a2328" } },
          { id: "base", type: "raster", source: "base", paint: { "raster-saturation": -0.15, "raster-brightness-max": 0.9 } },
          { id: "esri", type: "raster", source: "esri", layout: { visibility: sentinelView ? "none" : "visible" } },
          { id: "sat", type: "raster", source: "sat", layout: { visibility: sentinelView ? "visible" : "none" } },
          { id: "hill", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": "#2A1D10", "hillshade-highlight-color": "#FFF3D6", "hillshade-accent-color": "#5A4026", "hillshade-illumination-direction": 315 } },
          { id: "veg-then", type: "raster", source: "vegthen" }, cmpLine,
        ] },
      });
      syncFn = () => map2 && map2.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: 0 });
      map.on("move", syncFn); syncFn();
      setCmpPos(+$("#dash-cmprange").value);
      live.textContent = S.cmp_hint;
    } else {
      map.off("move", syncFn); syncFn = null;
      if (map2) { map2.remove(); map2 = null; }
      ["veg-now", "cmp-line"].forEach((l) => map.getLayer(l) && map.removeLayer(l));
      if (map.getSource("vegnow")) map.removeSource("vegnow");
      ["blocks-line", "unknown-line", "pins"].forEach((l) => map.setLayoutProperty(l, "visibility", "visible"));
      $("#dash-3d").disabled = false;
      paintLayer();
    }
    legend();
  }

  // ----- the block's outline, drawn from its own coordinates (north up, to scale in both directions) -----
  function shapeSvg(f) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const b = bbox(f.geometry), k = Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180), W = (b[2] - b[0]) * k, H = b[3] - b[1];
    if (!(W > 0 && H > 0)) return "";
    const sc = 100 / Math.max(W, H), vw = (W * sc).toFixed(1), vh = (H * sc).toFixed(1);
    const d = polys.map((pl) => pl.map((ring) => "M" + ring.map((c) => `${((c[0] - b[0]) * k * sc).toFixed(1)} ${((b[3] - c[1]) * sc).toFixed(1)}`).join("L") + "Z").join("")).join("");
    return `<svg class="dash-shape" viewBox="-3 -3 ${+vw + 6} ${+vh + 6}" aria-hidden="true" focusable="false"><path d="${d}" fill-rule="evenodd"/></svg>`;
  }
  // a one-page report: everything on the page is hidden but the block's own panel, with its numbers open
  function printBlock() {
    $$("#dash-panel details").forEach((d) => (d.open = true));
    docEl.classList.add("dash-printing");
    const done = () => { docEl.classList.remove("dash-printing"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    window.print();
  }

  // ----- Analysis: the same numbers as the map, added up across every block -----
  function buildAnalysis() {
    const sec = $("#dash-an"), grid = $("#dash-an-grid");
    const R = region, nD = R.dates.length, esc = (t) => String(t).replace(/"/g, "&quot;");
    const sd = (iso) => new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
    const med = (a) => { const b = a.filter((x) => x != null).sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[b.length >> 1] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : null; };
    const fig = (cls, h, svg, note, extra = "") => `<figure class="dash-fig ${cls}"><h4>${h}</h4>${svg}${extra}<p class="dash-src">${note}</p></figure>`;
    const out = [];

    // 1. how many blocks were at or under the alert level, picture by picture
    {
      const W = 440, H = 210, L = 34, Rr = 8, T = 22, B = 44, mx = Math.max(...R.low.map((x) => x[0]), 5) * 1.18;
      const bw = (W - L - Rr) / nD, Y = (v) => T + (1 - v / mx) * (H - T - B);
      const medZ = R.z.map((row) => med(row));
      const dipI = medZ.findIndex((m, i) => m != null && m <= -2 && (medZ[i + 1] == null || medZ[i + 1] >= -1));
      let g = "";
      for (let v = 0; v <= mx; v += mx > 40 ? 20 : 5) g += `<line class="g" x1="${L}" x2="${W - Rr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${L - 5}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${v}</text>`;
      const bars = R.low.map(([lo, m], i) => {
        const x = L + i * bw + bw * 0.15, w = bw * 0.7, dip = i === dipI;
        return `<rect class="${dip ? "an-dip" : "an-bar"}" x="${x.toFixed(1)}" y="${Y(lo).toFixed(1)}" width="${w.toFixed(1)}" height="${(H - B - Y(lo)).toFixed(1)}" rx="2"/><text class="an-v" x="${(x + w / 2).toFixed(1)}" y="${(Y(lo) - 4).toFixed(1)}" text-anchor="middle">${lo}</text><text x="${(x + w / 2).toFixed(1)}" y="${H - 28}" text-anchor="middle">${sd(R.dates[i])}</text><text class="an-y" x="${(x + w / 2).toFixed(1)}" y="${H - 16}" text-anchor="middle">${R.dates[i].slice(0, 4)}</text>`;
      }).join("");
      const last = R.low[nD - 1], { flag, n } = counts();
      const alt = fill(S.an1_alt, { n: nf0(nD), a: df(R.dates[0]), b: df(R.dates[nD - 1]), lo: nf0(last[0]), m: nf0(last[1]) });
      const rows = R.dates.map((d, i) => `<tr><th scope="row">${df(d)}</th><td dir="ltr">${R.low[i][1]}</td><td dir="ltr">${R.low[i][0]}</td></tr>`).join("");
      const dip = dipI >= 0 ? `<p class="dash-warn">${fill(S.an1_dip, { date: df(R.dates[dipI]) })}</p>` : "";
      out.push(fig("an-wide", S.an1_t, `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(alt)}" dir="ltr"><text class="an-u" x="${L}" y="12">${S.an1_bar}</text>${g}${bars}</svg>`,
        fill(S.an1_note, { flag: nf0(flag), n: nf0(n) }),
        dip + `<details class="xp"><summary>${S.an_table}</summary><table class="dash-tab"><thead><tr><th scope="col"></th><th scope="col">${S.an_scored}</th><th scope="col">${S.an1_alert_col}</th></tr></thead><tbody>${rows}</tbody></table></details>`));
    }

    // 2. where each block stands: a histogram of the latest score
    {
      const zs = blocks.features.filter((f) => f.properties.status !== "unknown" && f.properties.z && isFinite(f.properties.z.ndvi)).map((f) => f.properties.z.ndvi);
      const lo = -6, hi = 4, step = 0.5, nb = (hi - lo) / step, bins = new Array(nb).fill(0);
      zs.forEach((z) => { bins[Math.min(nb - 1, Math.max(0, Math.floor((z - lo) / step)))]++; });
      const W = 440, H = 190, L = 30, Rr = 8, T = 22, B = 28, mx = Math.max(...bins) * 1.12, X = (z) => L + ((z - lo) / (hi - lo)) * (W - L - Rr), Y = (v) => T + (1 - v / mx) * (H - T - B);
      const below = zs.filter((z) => z <= -1.5).length;
      let g = "";
      for (let z = lo; z <= hi; z += 2) g += `<text x="${X(z).toFixed(1)}" y="${H - 12}" text-anchor="middle">${z}</text>`;
      const rects = bins.map((c, i) => { const z0 = lo + i * step; return c ? `<rect class="${z0 + step <= -1.5 ? "an-dip2" : "an-bar2"}" x="${(X(z0) + 1).toFixed(1)}" y="${Y(c).toFixed(1)}" width="${(X(z0 + step) - X(z0) - 2).toFixed(1)}" height="${(H - B - Y(c)).toFixed(1)}"/>` : ""; }).join("");
      const alt = fill(S.an2_alt, { n: nf0(zs.length), lo: nf0(below) });
      out.push(fig("", S.an2_t, `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(alt)}" dir="ltr"><text class="an-u" x="${L}" y="12">${fill(S.an_blocks, { n: nf0(zs.length) })}</text>${rects}<line class="g" x1="${L}" x2="${W - Rr}" y1="${H - B}" y2="${H - B}"/><line class="an-thr" x1="${X(-1.5).toFixed(1)}" x2="${X(-1.5).toFixed(1)}" y1="${T - 4}" y2="${H - B}"/><text class="an-thr-t" x="${(X(-1.5) - 4).toFixed(1)}" y="${T + 6}" text-anchor="end">${S.an2_alert} −1.5</text>${g}</svg>`, S.an2_note));
    }

    // 3. compare blocks
    {
      const ids = R.ids, nm = (id) => fill(S.blk, { id });
      const wk = weakest(), byN = blocks.features.filter((f) => f.properties.ndvi != null).sort((a, b) => a.properties.ndvi - b.properties.ndvi);
      const pick = [wk && wk.properties.id, byN.length && byN[byN.length >> 1].properties.id, byN.length && byN[byN.length - 1].properties.id];
      const STY = [{ c: "#F2C14E", d: "" }, { c: "#7FC8E8", d: "6 3" }, { c: "#F2E7CE", d: "1.5 3" }];
      const sel = [0, 1, 2].map((i) => `<label>${fill(S.an3_pick, { i: i + 1 })} <select data-an="${i}"><option value="">${S.an3_none}</option>${ids.map((id) => `<option value="${id}"${id === pick[i] ? " selected" : ""}>${nm(id)}</option>`).join("")}</select></label>`).join("");
      out.push(`<figure class="dash-fig an-wide"><h4>${S.an3_t}</h4><div class="dash-an-sel">${sel}</div><div id="dash-an3"></div><p class="dash-src">${fill(S.an3_note, { n: nf0(nD) })}</p></figure>`);
      const draw = () => {
        const chosen = $$("select[data-an]", grid).map((x, i) => [x.value, i]).filter(([v]) => v);
        const W = 440, H = 200, L = 38, Rr = 10, T = 12, B = 34;
        const t = (d) => Date.parse(d + "T00:00:00Z"), t0 = t(R.dates[0]), t1 = t(R.dates[nD - 1]);
        const vals = chosen.flatMap(([id]) => R.ndvi.map((row) => row[R.col.get(id)])).filter((v) => v != null);
        const box = $("#dash-an3");
        if (!vals.length) { box.innerHTML = ""; return; }
        const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 0.1) * 0.15;
        const X = (d) => L + ((t(d) - t0) / (t1 - t0)) * (W - L - Rr), Y = (v) => T + (1 - (v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - T - B);
        let g = "";
        const st = hi - lo > 0.3 ? 0.1 : 0.05;
        for (let v = Math.ceil((lo - pad) / st) * st; v <= hi + pad; v += st) g += `<line class="g" x1="${L}" x2="${W - Rr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${L - 5}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${v.toFixed(2)}</text>`;
        [2025, 2026].forEach((y) => { const x = X(`${y}-01-01`); if (x > L && x < W - Rr) g += `<line class="g y" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T}" y2="${H - B}"/><text x="${(x + 3).toFixed(1)}" y="${H - 14}">${y}</text>`; });
        const lines = chosen.map(([id, i]) => {
          const pts = R.dates.map((d, k) => [d, R.ndvi[k][R.col.get(id)]]).filter(([, v]) => v != null);
          const stl = STY[i];
          return `<polyline fill="none" stroke="${stl.c}" stroke-width="2" ${stl.d ? `stroke-dasharray="${stl.d}"` : ""} points="${pts.map(([d, v]) => `${X(d).toFixed(1)},${Y(v).toFixed(1)}`).join(" ")}"/>` + pts.map(([d, v]) => `<circle cx="${X(d).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6" fill="${stl.c}"/>`).join("");
        }).join("");
        const names = chosen.map(([id]) => nm(id)).join(", ");
        const leg = chosen.map(([id, i]) => `<span class="an-key"><svg viewBox="0 0 28 8" aria-hidden="true"><line x1="0" x2="28" y1="4" y2="4" stroke="${STY[i].c}" stroke-width="2.4" ${STY[i].d ? `stroke-dasharray="${STY[i].d}"` : ""}/></svg>${nm(id)}</span>`).join(" ");
        box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(fill(S.an3_alt, { names, n: nf0(nD) }))}" dir="ltr">${g}${lines}</svg><p class="dash-leg">${leg}</p>`;
      };
      grid.addEventListener("change", (e) => { if (e.target.matches("select[data-an]")) draw(); });
      setTimeout(draw, 0);
    }

    // 4. green area on each picture date, with the days that were left out
    if (R.green) {
      const G = R.green, items = [];
      ["then", "now"].forEach((k) => Object.keys(G[k].km2).sort().forEach((d) => items.push({ d, v: G[k].km2[d], k, st: G[k].used.includes(d) ? "used" : G[k].dropped.includes(d) ? "drop" : "pale" })));
      const W = 440, H = 210, L = 34, Rr = 8, T = 22, B = 44, mx = Math.max(...items.map((x) => x.v)) * 1.15, gap = 14;
      const bw = (W - L - Rr - gap) / items.length, Y = (v) => T + (1 - v / mx) * (H - T - B);
      let g = "";
      for (let v = 0; v <= mx; v += 100) g += `<line class="g" x1="${L}" x2="${W - Rr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${L - 5}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${v}</text>`;
      const bars = items.map((it, i) => {
        const x = L + i * bw + (it.k === "now" ? gap : 0) + bw * 0.15, w = bw * 0.7;
        return `<rect class="an-g-${it.st}" x="${x.toFixed(1)}" y="${Y(it.v).toFixed(1)}" width="${w.toFixed(1)}" height="${(H - B - Y(it.v)).toFixed(1)}" rx="2"/><text class="an-v" x="${(x + w / 2).toFixed(1)}" y="${(Y(it.v) - 4).toFixed(1)}" text-anchor="middle">${nf0(it.v)}</text><text x="${(x + w / 2).toFixed(1)}" y="${H - 28}" text-anchor="middle">${sd(it.d)}</text><text class="an-y" x="${(x + w / 2).toFixed(1)}" y="${H - 16}" text-anchor="middle">${it.d.slice(0, 4)}</text>`;
      }).join("");
      const drop = items.filter((x) => x.st === "drop").map((x) => df(x.d)).join(", ") || "–";
      out.push(fig("", S.an4_t, `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(fill(S.an4_alt, { then: meta.change.then, now: meta.change.now, drop }))}" dir="ltr"><text class="an-u" x="${L}" y="12">km²</text>${g}${bars}</svg>`, S.an4_note));
    }
    grid.innerHTML = out.join("");
    sec.hidden = false;
  }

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
    if (showEst && est) h += est.features.map((f) => `<path class="dash-est" d="${P(f.geometry)}" fill="#fff" fill-opacity=".07" stroke="#fff" stroke-opacity=".8" stroke-width=".012" stroke-dasharray=".03 .05"/>`).join("");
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
