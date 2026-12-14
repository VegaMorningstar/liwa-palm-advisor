/* "Liwa from space": real Sentinel-2 imagery, vegetation and change since 2019, on Copernicus DEM terrain.
   Tiles and meta.json come from scripts/maps/build_liwa_map.py (site/maps/liwa/).
   Works in three tiers, like the root-zone explorer:
     - no JavaScript: text, method and credits only;
     - image mode (no WebGL, Save-Data, or the reader's choice): one still picture per layer;
     - map mode: MapLibre GL (vendored, BSD-3), loaded only when the section is near the screen.
   Numbers on the card come from meta.json, never typed in by hand. */

const root = document.getElementById("lm");
if (root) {
  const S = JSON.parse(document.getElementById("strings").textContent).js.lm;
  const lang = document.documentElement.lang;
  const loc = lang === "ar" ? "ar-AE-u-nu-latn" : lang;
  const nf = (v, d = 0) => new Intl.NumberFormat(loc, { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
  const df = (iso) => new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const $ = (s) => root.querySelector(s);
  const base = root.dataset.tiles;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let layer = "sat", meta = null, map = null, tilted = false, loading = false;
  const still = $(".lm-still");
  const stillSrc = (l) => `${base}still-${l}.jpg`;

  // ----- numbers and text summary (every tier with JS) -----
  fetch(base + "meta.json").then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((m) => {
    meta = m;
    const t = m.totals;
    // Totals rounded to 5 km²: single days differ by more than that (see the range under Details).
    const r5 = (v) => nf(Math.round(v / 5) * 5);
    $("#lm-veg-now").textContent = r5(t.vegetated_km2_now);
    $("#lm-loss").textContent = r5(t.loss_km2);
    $("#lm-gain").textContent = r5(t.gain_km2);
    const now = m.now.dates, then = m.then.dates, year = now[0].slice(0, 4), year0 = then[0].slice(0, 4);
    $("#lm-dates").textContent = fill(S.dates, {
      now: `${df(now[0])} – ${df(now[now.length - 1])}`, n_now: nf(now.length),
      then: `${df(then[0])} – ${df(then[then.length - 1])}`, n_then: nf(then.length) });
    $("#lm-summary").textContent = fill(S.summary, {
      now: r5(t.vegetated_km2_now), then: r5(t.vegetated_km2_then), loss: r5(t.loss_km2), gain: r5(t.gain_km2), year, year0 });
    const span = (p) => { const v = Object.entries(p.day_green_km2_80m || {}).filter(([d]) => !(p.dropped_days || []).includes(d)).map(([, k]) => k); return v.length ? [r5(Math.min(...v)), r5(Math.max(...v))] : null; };
    const sn = span(m.now), st = span(m.then);
    const dropped = [...(m.now.dropped_days || []), ...(m.then.dropped_days || [])].map(df).join(", ") || S.none;
    if (sn && st) $("#lm-range").textContent = fill(S.range, { a: sn[0], b: sn[1], c: st[0], d: st[1], year, year0, dropped });
    if (m.dem) $("#lm-relief").textContent = fill(S.relief, { lo: nf(m.dem.min_m), hi: nf(m.dem.max_m) });
    root.classList.add("lm-has-data");
    fit();
  }).catch(() => root.classList.add("lm-no-data"));

  // ----- layer choice -----
  function setLayer(l, announce = true) {
    layer = l;
    root.dataset.layer = l;
    still.src = stillSrc(l);
    still.alt = S["alt_" + l];
    if (map) applyLayer();
    if (announce) $("#lm-live").textContent = S["live_" + l];
  }
  root.querySelectorAll("input[name='lm-layer']").forEach((r) => r.addEventListener("change", () => r.checked && setLayer(r.value)));
  setLayer("sat", false);

  // ----- fit the card on one screen (same rule as the root-zone card) -----
  const box = $(".lm-canvas"), topbar = document.querySelector(".topbar");
  function fit() {
    box.style.maxBlockSize = "";
    if (window.matchMedia("(min-width: 900px)").matches) return;
    const avail = window.innerHeight - (topbar ? topbar.getBoundingClientRect().height : 0) - 16;
    const cs = getComputedStyle(root);
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const top = $(".lm-head").getBoundingClientRect().top, bottom = $(".lm-side").getBoundingClientRect().bottom;
    const rest = bottom - top - box.getBoundingClientRect().height;
    box.style.maxBlockSize = Math.max(160, Math.floor(avail - pad - rest)) + "px";
  }
  fit();
  window.addEventListener("resize", fit);
  if (document.fonts) document.fonts.ready.then(fit);
  root.querySelector(".xp").addEventListener("toggle", fit);

  // ----- choose the tier -----
  const conn = navigator.connection || {};
  const gl = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (_) { return false; } })();
  const saved = localStorage.getItem("lm-mode");             // "image" | "map"
  const wantMap = gl && (saved ? saved === "map" : !conn.saveData);
  root.classList.add(wantMap ? "lm-map" : "lm-img");
  const modeBtn = $("#lm-mode");
  modeBtn.hidden = !gl;
  modeBtn.textContent = wantMap ? S.to_image : S.to_map;
  modeBtn.addEventListener("click", () => {
    localStorage.setItem("lm-mode", root.classList.contains("lm-map") ? "image" : "map");
    location.reload();
  });

  if (wantMap) {
    const io = new IntersectionObserver(async (es) => {
      if (!es.some((e) => e.isIntersecting) || loading) return;
      loading = true; io.disconnect();
      try {
        const css = document.createElement("link");
        css.rel = "stylesheet"; css.href = new URL("./vendor/maplibre-gl.css", import.meta.url).href;
        document.head.append(css);
        const ml = await import("./vendor/maplibre-gl.mjs");
        await (meta ? Promise.resolve() : fetch(base + "meta.json").then((r) => r.json()).then((m) => { meta = meta || m; }));
        mountMap(ml);
      } catch (e) {
        root.classList.replace("lm-map", "lm-img");
      }
    }, { rootMargin: "400px 0px" });
    io.observe(root);
  }

  function mountMap(ml) {
    const [w, s, e, n] = meta.bbox;
    // Absolute base only: new URL() would percent-encode the {z}/{x}/{y} placeholders.
    const abs = new URL(base, location.href).href;
    const src = (dir, ext, extra = {}) => ({ type: "raster", tiles: [`${abs}${dir}/{z}/{x}/{y}.${ext}`],
      tileSize: 256, minzoom: meta.zoom[0], maxzoom: meta.zoom[1], bounds: [w, s, e, n], ...extra });
    map = new ml.Map({
      container: $("#lm-map"),
      style: {
        version: 8,
        sources: {
          sat: src("satellite", "webp", { attribution: S.credit_s2 }),
          veg: src("vegetation", "png"),
          chg: src("change", "png"),
          dem: { type: "raster-dem", tiles: [`${abs}terrain/{z}/{x}/{y}.png`], encoding: "terrarium",
            tileSize: 256, minzoom: meta.zoom[0], maxzoom: meta.dem_maxzoom, bounds: [w, s, e, n], attribution: S.credit_dem },
        },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#E8CFA4" } },
          { id: "sat", type: "raster", source: "sat", paint: { "raster-fade-duration": reduce ? 0 : 200 } },
          // A dark, flat grey copy of the photo under the overlays: a deliberately muted base, so the thin ribbon of changed palms reads
          // clearly (also for colour-blind readers) and the picture does not look like a failed load.
          { id: "satgrey", type: "raster", source: "sat", layout: { visibility: "none" },
            paint: { "raster-saturation": -1, "raster-brightness-min": 0.04, "raster-brightness-max": 0.62, "raster-contrast": -0.1, "raster-fade-duration": 0 } },
          { id: "veg", type: "raster", source: "veg", layout: { visibility: "none" }, paint: { "raster-resampling": "nearest" } },
          { id: "chg", type: "raster", source: "chg", layout: { visibility: "none" }, paint: { "raster-resampling": "nearest" } },
        ],
      },
      bounds: [[w, s], [e, n]],
      maxBounds: [[w - 0.6, s - 0.4], [e + 0.6, n + 0.4]],
      minZoom: meta.zoom[0], maxZoom: meta.zoom[1] + 1.5, maxPitch: 75,
      cooperativeGestures: true,            // the page still scrolls; two fingers or Ctrl/⌘ + scroll moves the map
      attributionControl: { compact: true },
      fadeDuration: reduce ? 0 : 300,
      locale: {
        "CooperativeGesturesHandler.WindowsHelpText": S.coop_win, "CooperativeGesturesHandler.MacHelpText": S.coop_mac,
        "CooperativeGesturesHandler.MobileHelpText": S.coop_mobile, "AttributionControl.ToggleAttribution": S.credits,
        "Map.Title": S.region, "ScaleControl.Kilometers": S.km, "ScaleControl.Meters": S.m,
      },
    });
    map.addControl(new ml.ScaleControl({ unit: "metric" }), "bottom-left");
    map.on("error", () => {});              // a missing tile must not break the page
    map.getCanvas().setAttribute("aria-describedby", "lm-summary");
    map.once("load", () => {
      applyLayer();
      // Credits start folded so they do not cover the buttons on small screens; one tap opens them.
      const at = root.querySelector(".maplibregl-ctrl-attrib");
      if (at) { at.classList.remove("maplibregl-compact-show"); at.removeAttribute("open"); }
      root.classList.add("lm-ready");
      wireCamera();
      fit();
      map.resize();
    });
    new ResizeObserver(() => map.resize()).observe($("#lm-map"));
  }

  function applyLayer() {
    map.setLayoutProperty("veg", "visibility", layer === "veg" ? "visible" : "none");
    map.setLayoutProperty("chg", "visibility", layer === "chg" ? "visible" : "none");
    // Switch layers by visibility only: with 3D terrain on, paint changes do not always reach the draped picture.
    map.setLayoutProperty("sat", "visibility", layer === "sat" ? "visible" : "none");
    map.setLayoutProperty("satgrey", "visibility", layer === "sat" ? "none" : "visible");
  }

  function go(opts) { reduce ? map.jumpTo(opts) : map.easeTo({ ...opts, duration: 1200 }); }
  function setTilt(on) {
    tilted = on;
    map.setTerrain(on ? { source: "dem", exaggeration: 3 } : null);
    go({ pitch: on ? 62 : 0, bearing: on ? -18 : 0 });
    const b = $("#lm-tilt");
    b.setAttribute("aria-pressed", String(on));
    $("#lm-live").textContent = on ? S.live_3d : S.live_flat;
  }

  function view(v) {
    const [w, s, e, n] = meta.bbox;
    if (v === "all") { setTerrainIf(false); map.fitBounds([[w, s], [e, n]], { pitch: 0, bearing: 0, duration: reduce ? 0 : 1200 }); }
    if (v === "close") go({ center: [meta.focus.lon, meta.focus.lat], zoom: 12.6, pitch: tilted ? 55 : 0 });
    if (v === "3d") { setTerrainIf(true); go({ center: [meta.focus.lon, meta.focus.lat - 0.06], zoom: 11.2, pitch: 68, bearing: -24 }); }
    $("#lm-live").textContent = S["live_v_" + v];
  }
  function setTerrainIf(on) {
    if (on === tilted) return;
    tilted = on;
    map.setTerrain(on ? { source: "dem", exaggeration: 3 } : null);
    $("#lm-tilt").setAttribute("aria-pressed", String(on));
  }

  function wireCamera() {
    const cam = $(".lm-cam");
    cam.hidden = false;
    root.querySelector(".lm-views").hidden = false;
    cam.querySelectorAll("[data-cam]").forEach((b) => b.addEventListener("click", () => {
      const [k, v] = b.dataset.cam.split(":");
      if (k === "rot") go({ bearing: map.getBearing() + (+v) * 30 });
      else if (k === "zoom") go({ zoom: map.getZoom() + (+v) });
      else if (k === "tilt") setTilt(!tilted);
      else view("all");
    }));
    root.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view)));
  }
}
