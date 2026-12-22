/* Liwa Owners' Circle. The invitation (login), then five tabs: the public Liwa map with the owner's own farm on it,
   the farm, the advice ledger, the weather warnings, and Jamal (the bot). Farm data comes only from /owner/api. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => r.querySelectorAll(s);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const NS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs) => { const n = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const api = async (path, body) => {
    const r = await fetch("/owner/api/" + path, body === undefined ? { credentials: "same-origin" }
      : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Owner": "1" }, body: JSON.stringify(body) });
    if (r.status === 401 && path !== "login") { toLogin(); throw new Error("login"); }
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  // the website's own words for each satellite status (site/i18n/en.json, dash.s_* and d_*)
  const STATUS = {
    normal: ["Normal", "Looks as usual for the season.", "#4F7A4A"],
    watch: ["At risk", "Not clearly weak yet, but fields like this one often lose much of their green within a year.", "#C8962E"],
    flag: ["Weaker than usual", "Clearly weaker than its own last three years for this time of year, in two pictures in a row. Check it on the ground.", "#B4532A"],
    crop: ["Seasonal crop", "Rises and falls like a seasonal crop, so a drop is usually a harvest. Never alerted.", "#7E8B4A"],
    gone: ["Most green gone", "It has lost more than three quarters of the green it had in its best year.", "#8A7B6A"],
    unknown: ["Too thin to judge", "Planted, but too thinly for the satellite to judge, or there were too few clear pictures.", "#B8AD98"],
  };
  const KIND = { heat: "Heat", animals: "Heat · animals", rain: "Rain", locust: "Locusts", pest: "Pest check" };
  const UNIT = { ds_m: "dS/m", us_cm: "µS/cm", ppm: "ppm" };
  let farm = null;

  // ---------- the invitation ----------
  const invite = $("#login"), env = $("#env"), card = $("#lf");
  let opening = [], fx = null;
  const later = (ms, f) => opening.push(setTimeout(f, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ease = { out: "cubic-bezier(.22,1,.36,1)", inOut: "cubic-bezier(.65,0,.25,1)", fall: "cubic-bezier(.45,0,.9,.55)", spring: "cubic-bezier(.3,1.25,.4,1)" };
  const layer = () => { if (!fx) { fx = el("div", "fx"); fx.setAttribute("aria-hidden", "true"); document.body.append(fx); } return fx; };
  const put = (n, x, y) => { n.style.left = x + "px"; n.style.top = y + "px"; layer().append(n); return n; };
  const gone = (n, anim) => anim.finished.then(() => n.remove()).catch(() => n.remove());

  // 1. the seal is pressed, cracks in two, and the halves fall away with a few crumbs of wax
  function breakSeal() {
    const seal = $("#seal"), r = seal.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const art = seal.querySelector("svg");
    ["l", "r"].forEach((side) => {
      const half = put(el("div", "half " + side), r.left, r.top), copy = art.cloneNode(true);
      copy.querySelectorAll("defs").forEach((d) => d.remove()); half.append(copy);
      const k = side === "l" ? -1 : 1;
      gone(half, half.animate([
        { transform: "none", opacity: 1 },
        { transform: `translate(${k * 3}px, 0) rotate(${k * 2}deg)`, opacity: 1, offset: .12 },
        { transform: `translate(${k * 26}px, 26px) rotate(${k * 22}deg)`, opacity: 1, offset: .5 },
        { transform: `translate(${k * 46}px, ${innerHeight * .5}px) rotate(${k * 70}deg)`, opacity: 0 }], { duration: 1300, easing: ease.fall, fill: "forwards" }));
    });
    seal.style.visibility = "hidden";
    const flash = put(el("div", "flash"), cx, cy);
    gone(flash, flash.animate([{ transform: "scale(.3)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: .25 }, { transform: "scale(1.7)", opacity: 0 }], { duration: 750, easing: ease.out }));
    for (let i = 0; i < 11; i++) {
      const s = rnd(2.5, 6), c = put(el("div", "crumb"), cx - s / 2, cy - s / 2), a = rnd(0, Math.PI * 2), d = rnd(26, 64);
      c.style.width = s + "px"; c.style.height = s * rnd(.7, 1.2) + "px"; c.style.borderRadius = `${rnd(30, 60)}% ${rnd(30, 60)}% ${rnd(30, 60)}% ${rnd(30, 60)}%`;
      gone(c, c.animate([{ transform: "translate(0,0)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 22}px) rotate(${rnd(-90, 90)}deg)`, opacity: 1, offset: .35 },
        { transform: `translate(${Math.cos(a) * d * 1.3}px, ${Math.sin(a) * d + rnd(110, 200)}px) rotate(${rnd(-240, 240)}deg)`, opacity: 0 }], { duration: rnd(900, 1300), easing: ease.fall, fill: "forwards" }));
    }
  }
  // 2. the flap folds back: its outside darkens as it turns away from the light, its lining brightens as it comes round
  function openFlap() {
    const flap = $("#flap"), T = 850;
    flap.animate([{ transform: "rotateX(0)" }, { transform: "rotateX(180deg)" }], { duration: T, easing: ease.inOut, fill: "forwards" });
    flap.querySelector(".flap-out .shade").animate([{ opacity: 0 }, { opacity: .45 }], { duration: T / 2, easing: "ease-in", fill: "forwards" });
    flap.querySelector(".flap-in .shade").animate([{ opacity: .5 }, { opacity: .5, offset: .5 }, { opacity: 0 }], { duration: T, easing: "ease-out", fill: "forwards" });
    later(T * .5, () => (flap.style.zIndex = 1));     // past upright: now behind the letter
  }
  // 3. the letter rises out of its pocket, and the view leans in a little
  function raiseLetter() {
    $("#letter").animate([{ transform: "translateY(0)" }, { transform: "translateY(-63%)", offset: .7 }, { transform: "translateY(-58%)" }], { duration: 1050, easing: ease.out, fill: "forwards" });
    env.animate([{ scale: 1 }, { scale: 1.035 }], { duration: 1400, easing: ease.out, fill: "forwards" });
  }
  // 4. the envelope sinks away; the letter comes forward and unfolds into the login card; gold dust rises
  function reveal() {
    const a = $("#letter").getBoundingClientRect();
    invite.classList.add("revealing");
    const b = card.getBoundingClientRect(), s = a.width / b.width, shown = a.height / s, T = 1500;
    const parts = [...card.children].map((n) => { const r = n.getBoundingClientRect(); return [n, r.top - b.top, r.height]; });   // measured before anything moves
    env.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(36vh) rotate(-3deg) scale(.94)", opacity: 0 }], { duration: 950, easing: "cubic-bezier(.5,0,.75,0)", fill: "forwards" });
    card.animate([
      { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${s})`, clipPath: `inset(0 0 ${b.height - shown}px 0)`, boxShadow: "0 4px 14px rgba(0,0,0,.25)" },
      { transform: "translate(0, -8px) scale(1)", clipPath: `inset(0 0 ${b.height - shown}px 0)`, boxShadow: "0 30px 70px -20px rgba(0,0,0,.65)", offset: .45 },
      { transform: "none", clipPath: "inset(0 0 0 0)", boxShadow: "0 30px 70px -20px rgba(0,0,0,.65)" }], { duration: T, easing: ease.inOut });
    const fold = el("i", "fold"); card.append(fold);
    gone(fold, fold.animate([{ top: shown - 32 + "px", opacity: 0 }, { top: shown - 32 + "px", opacity: 1, offset: .45 }, { top: b.height - 20 + "px", opacity: .9, offset: .97 }, { top: b.height - 20 + "px", opacity: 0 }], { duration: T, easing: ease.inOut }));
    parts.forEach(([n, top, hgt]) => {
      if (top + hgt * .5 < shown) return;                                                     // already on the letter: stays as it is
      const at = Math.max(0, (top - shown) / Math.max(1, b.height - shown));                  // appear as the unfolding passes it
      n.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 520, delay: T * (.45 + .5 * at), easing: ease.out, fill: "backwards" });
    });
    const cx = b.left + b.width / 2, cy = b.top + b.height * .45;
    for (let i = 0; i < 26; i++) {
      const d = put(el("div", "dust"), cx + rnd(-b.width * .6, b.width * .6), cy + rnd(-b.height * .4, b.height * .5)), z = rnd(.5, 1.4);
      gone(d, d.animate([{ transform: `scale(${z})`, opacity: 0 }, { opacity: rnd(.6, 1), offset: .3 }, { transform: `translate(${rnd(-30, 30)}px, ${rnd(-90, -200)}px) scale(${z * .4})`, opacity: 0 }],
        { duration: rnd(1600, 2800), delay: T * .35 + rnd(0, 700), easing: "ease-out", fill: "backwards" }));
    }
    later(T, () => { invite.classList.add("revealed"); invite.classList.remove("revealing"); });
    later(T * .8, () => $("#ln").focus({ preventScroll: true }));
  }
  const openEnvelope = () => {
    if (env.classList.contains("open")) return;
    env.classList.add("open"); invite.classList.add("opened");
    if (still) { invite.classList.add("revealed"); $("#ln").focus({ preventScroll: true }); return; }
    env.style.animation = "none";                                                            // stop the idle float
    $("#seal").animate([{ transform: "scale(1)" }, { transform: "scale(.9)" }], { duration: 150, easing: "ease-out", fill: "forwards" });
    later(150, breakSeal); later(380, openFlap); later(1050, raiseLetter); later(2150, reveal);
  };
  $("#seal").addEventListener("click", (e) => { e.stopPropagation(); openEnvelope(); });
  env.addEventListener("click", openEnvelope);
  function toLogin() {
    $("#app").hidden = true; invite.hidden = false;
    opening.forEach(clearTimeout); opening = [];
    invite.getAnimations({ subtree: true }).forEach((x) => x.cancel());
    if (fx) fx.replaceChildren();
    $("#seal").style.visibility = ""; $("#flap").style.zIndex = ""; env.style.animation = "";
    env.classList.remove("open"); invite.classList.remove("opened", "revealing", "revealed");
    if (still) openEnvelope();
  }
  $("#lf").onsubmit = async (e) => {
    e.preventDefault(); $("#lerr").textContent = "";
    try {
      await api("login", { login: $("#ln").value, password: $("#pw").value });
      $("#pw").value = ""; enter();
    } catch {
      $("#lerr").textContent = "We could not find that login and password. Please try again.";
      invite.classList.remove("shake"); void invite.offsetWidth; invite.classList.add("shake");
    }
  };

  // ---------- the app ----------
  const views = ["map", "farm", "advice", "alerts", "chat"];
  async function enter() {
    invite.hidden = true; $("#app").hidden = false;
    farm = await api("farm").catch(() => null);
    if (farm) $("#sub").textContent = "Owners' Circle";
    go(location.hash.slice(1) || "map");
  }
  function go(v) {
    if (!views.includes(v)) v = "map";
    views.forEach((x) => { $("#v-" + x).hidden = x !== v; });
    $$("#tabs button").forEach((b) => (b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    history.replaceState(null, "", "#" + v);
    ({ map: openMap, farm: loadFarm, advice: loadAdvice, alerts: loadAlerts, chat: openChat })[v]().catch((e) => console.error("view " + v, e));
    if (v !== "map" && v !== "chat") window.scrollTo({ top: 0 });
  }
  $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) go(b.dataset.v); });
  $("#out").onclick = async () => { await api("logout", {}).catch(() => {}); chatOpened = false; $("#log").replaceChildren(); toLogin(); };
  $("#see-map").onclick = () => { go("map"); setTimeout(flyHome, 400); };

  // ---------- the map: the public Liwa dashboard, with the owner's farm in brass ----------
  let map = null, ml = null;
  const centroid = (g) => { const r = g.coordinates[0]; let x = 0, y = 0; r.forEach(([a, b]) => { x += a; y += b; }); return [x / r.length, y / r.length]; };
  const farmBounds = () => {
    let w = 180, s = 90, e = -180, n = -90;
    const walk = (c) => typeof c[0] === "number" ? (w = Math.min(w, c[0]), e = Math.max(e, c[0]), s = Math.min(s, c[1]), n = Math.max(n, c[1])) : c.forEach(walk);
    (farm?.fields || []).forEach((f) => f.geometry && walk(f.geometry.coordinates));   // Polygon or MultiPolygon
    return w < e ? [[w, s], [e, n]] : null;
  };
  function flyHome() {
    const b = farmBounds(); if (!map || !b) return;
    map.fitBounds(b, { padding: { top: 110, bottom: 240, left: 40, right: 40 }, maxZoom: 16.4, duration: still ? 0 : 2400, essential: true });
    setTimeout(showFarmSheet, still ? 0 : 1800);
  }
  async function openMap() {
    if (map) { map.resize(); return; }
    const css = el("link"); css.rel = "stylesheet"; css.href = "/owner/public/vendor/maplibre-gl.css"; document.head.append(css);
    const [lib, meta] = await Promise.all([import("/owner/public/vendor/maplibre-gl.mjs"), fetch("/owner/public/maps/meta.json").then((r) => r.json())]);
    ml = lib;
    const [w, s, e, n] = meta.bbox, abs = location.origin + "/owner/public/maps/";
    const mine = { type: "FeatureCollection", features: (farm?.fields || []).filter((f) => f.geometry).map((f) => ({ type: "Feature", geometry: f.geometry, properties: { field: f.field } })) };
    map = new ml.Map({
      container: "map", attributionControl: { compact: true }, maxBounds: [[w - .3, s - .3], [e + .3, n + .3]],
      center: [53.75, 23.12], zoom: 10.2, minZoom: 8, maxZoom: 17, dragRotate: false, pitchWithRotate: false,
      style: { version: 8, sources: {
        esri: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 17, attribution: "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community" },
        sat: { type: "raster", tiles: [abs + "satellite/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: meta.zoom[0], maxzoom: meta.zoom[1], bounds: [w, s, e, n],
               attribution: "Contains modified Copernicus Sentinel-2 data" },
        fields: { type: "geojson", data: "/owner/public/dash/fields.json" },
        mine: { type: "geojson", data: mine } },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#C9B48E" } },
          { id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.15, "raster-contrast": 0.05 } },
          { id: "esri", type: "raster", source: "esri", minzoom: 12, paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 13, 1], "raster-saturation": -0.1 } },   // sharp imagery close up, as on the website dashboard
          { id: "f-fill", type: "fill", source: "fields", paint: { "fill-color": ["match", ["get", "status"], "flag", "#B4532A", "watch", "#C8962E", "gone", "#8A7B6A", "rgba(0,0,0,0)"], "fill-opacity": 0.28 } },
          { id: "f-line", type: "line", source: "fields", paint: { "line-color": ["match", ["get", "status"], "normal", "#F7F1E3", "flag", "#E07A4A", "watch", "#E8B84A", "crop", "#C9D18A", "#D8CDB8"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.3, 13, 0.9, 16, 1.6], "line-opacity": 0.8 } },
          { id: "m-fill", type: "fill", source: "mine", paint: { "fill-color": "#D9BC78", "fill-opacity": 0.32 } },
          { id: "m-line", type: "line", source: "mine", paint: { "line-color": "#F2D58E", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.5, 15, 3.5] } },
        ] },
    });
    map.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-left");
    map.on("load", async () => {
      const r = await fetch("/owner/public/dash/fields.json", { cache: "force-cache" }).then((x) => x.json()).catch(() => null);
      if (r) $("#map-count").textContent = r.features.length.toLocaleString() + " planted areas · public";
      const b = farmBounds();
      if (b) {
        const lab = el("div", "farm-label", "Your farm");
        new ml.Marker({ element: lab, anchor: "bottom", offset: [0, -6] }).setLngLat([(b[0][0] + b[1][0]) / 2, b[1][1]]).addTo(map);
      }
    });
    map.on("click", (ev) => {
      const pad = 6, box = [[ev.point.x - pad, ev.point.y - pad], [ev.point.x + pad, ev.point.y + pad]];
      if (map.queryRenderedFeatures(box, { layers: ["m-fill"] }).length) return showFarmSheet();
      const f = map.queryRenderedFeatures(box, { layers: ["f-fill"] })[0];
      if (f) showFieldSheet(f.properties); else closeSheet();
    });
    ["f-fill", "m-fill"].forEach((l) => { map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer")); map.on("mouseleave", l, () => (map.getCanvas().style.cursor = "")); });
  }
  const sheet = $("#sheet"), sbody = $("#sheet-body");
  const closeSheet = () => { sheet.hidden = true; };
  $("#sheet-x").onclick = closeSheet;
  const spark = (yr, color) => {
    const v = (typeof yr === "string" ? JSON.parse(yr) : yr || []).filter((x) => x != null);
    const s = svgEl("svg", { class: "spark", viewBox: "0 0 200 46", preserveAspectRatio: "none", role: "img", "aria-label": "Green, year by year" });
    if (v.length < 2) return s;
    const lo = Math.min(...v), hi = Math.max(...v) || 1, X = (i) => 4 + (i * 192) / (v.length - 1), Y = (x) => 40 - ((x - lo) / (hi - lo || 1)) * 32;
    s.append(svgEl("path", { d: v.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(x).toFixed(1)).join(" "), fill: "none", stroke: color, "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    s.append(svgEl("circle", { cx: X(v.length - 1), cy: Y(v[v.length - 1]), r: 3.5, fill: color }));
    return s;
  };
  const stats = (rows) => { const d = el("div", "stats"); rows.forEach(([b, s]) => { const c = el("div"); c.append(el("b", "", b), el("span", "", s)); d.append(c); }); return d; };
  function showFieldSheet(p) {
    const [label, desc, color] = STATUS[p.status] || STATUS.unknown;
    const badge = el("span", "badge"); const dot = el("i"); dot.style.background = color; badge.append(dot, label);
    sbody.replaceChildren(el("p", "eyebrow", "Public planted area"), el("h3", "", (+p.ha).toFixed(1) + " hectares"), badge, el("p", "note", desc),
      el("p", "eyebrow", "Green, year by year"), spark(p.yr, color), el("p", "note", "From free satellite pictures, compared only with its own past. Open to everyone."));
    sheet.hidden = false;
  }
  function showFarmSheet() {
    if (!farm) return;
    const last = farm.readings[farm.readings.length - 1], ha = farm.fields.reduce((a, f) => a + (f.ha || 0), 0), weak = farm.fields.filter((f) => f.weak).length;
    const btn = el("button", "btn-gold", "Open my farm"); btn.type = "button"; btn.onclick = () => go("farm");
    const yr = farm.fields.find((f) => f.yr)?.yr;
    sbody.replaceChildren(el("p", "eyebrow", "Your farm · example data"), el("h3", "", farm.farm === "demo" ? "Demo farm" : "Farm " + farm.farm),
      el("p", "note", `${farm.fields.length} fields · ${ha.toFixed(1)} hectares · ${weak ? weak + " to check" : "all looking normal"}`),
      stats([[last ? last.ec.toFixed(1) : "–", "salt, dS/m"], [farm.people.workers, "workers"], [farm.usual_minutes ?? "–", "min / valve"]]),
      el("p", "eyebrow", "Green, year by year"), spark(yr, "#B8913A"), btn);
    sheet.hidden = false;
  }
  $("#go-farm").onclick = flyHome;

  // ---------- the farm: an overview over its own land (dark glass panels on the satellite picture) ----------
  let bgMap = null, bgPins = [], bgBounds = null;
  const desk = () => matchMedia("(min-width: 1000px)").matches;
  const dshort = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const mid = (g) => {                      // a label point: the middle of the field's biggest outline
    const polys = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates];
    const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
    let x = 0, y = 0; ring.forEach(([a, b]) => { x += a; y += b; }); return [x / ring.length, y / ring.length];
  };
  // the open part of the picture, not under a panel: the farm is fitted there
  function farmPad(box) {
    const r = box.getBoundingClientRect(), R = (q) => $(q).getBoundingClientRect(), pad = { top: 46, left: 40, right: 40, bottom: 40 };
    if (desk()) {
      pad.top = Math.round(R(".dash-title").bottom - r.top + 40); pad.right = Math.round(r.right - R(".dash-side").left + 50); pad.bottom = Math.round(r.bottom - R(".dash-bottom").top + 34);
    } else pad.bottom = Math.round(r.bottom - (R(".dash-title").top + scrollY) + 20);
    pad.bottom = Math.min(pad.bottom, r.height - pad.top - 80); pad.right = Math.min(pad.right, r.width - pad.left - 120);
    return pad;
  }
  const fitFarm = () => { if (bgMap && bgBounds) bgMap.fitBounds(bgBounds, { padding: farmPad($("#farm-bg")), maxZoom: 16.6, duration: 0 }); };
  addEventListener("resize", () => { if (bgMap && !$("#v-farm").hidden) { bgMap.resize(); fitFarm(); } });
  async function farmBackdrop() {
    if (bgMap) { bgMap.resize(); fitFarm(); return; }
    bgBounds = farmBounds(); if (!bgBounds) return;
    const [lib, meta] = await Promise.all([import("/owner/public/vendor/maplibre-gl.mjs"), fetch("/owner/public/maps/meta.json").then((r) => r.json())]);
    if (!document.querySelector('link[href$="maplibre-gl.css"]')) { const css = el("link"); css.rel = "stylesheet"; css.href = "/owner/public/vendor/maplibre-gl.css"; document.head.append(css); }
    const [w, s, e, n] = meta.bbox, abs = location.origin + "/owner/public/maps/";
    const mine = { type: "FeatureCollection", features: farm.fields.filter((f) => f.geometry).map((f) => ({ type: "Feature", geometry: f.geometry, properties: { weak: !!f.weak } })) };
    const b = bgBounds;
    bgMap = new lib.Map({ container: "farm-bg", interactive: false, attributionControl: false, fadeDuration: 0,
      center: [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2], zoom: 14.6,
      style: { version: 8, sources: {
        esri: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 17, attribution: "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community" },
        sat: { type: "raster", tiles: [abs + "satellite/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: meta.zoom[0], maxzoom: meta.zoom[1], bounds: [w, s, e, n] },
        mine: { type: "geojson", data: mine } },
        layers: [{ id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.2, "raster-contrast": 0.08 } },
          { id: "esri", type: "raster", source: "esri", paint: { "raster-saturation": -0.15, "raster-contrast": 0.06 } },
          { id: "tint", type: "fill", source: "mine", paint: { "fill-color": ["case", ["get", "weak"], "#ECD7A0", "#F3EFE3"], "fill-opacity": ["case", ["get", "weak"], .2, .06] } },
          { id: "glow", type: "line", source: "mine", paint: { "line-color": "#ECD7A0", "line-width": ["case", ["get", "weak"], 9, 0], "line-opacity": .3, "line-blur": 5 } },
          { id: "edge", type: "line", source: "mine", paint: { "line-color": ["case", ["get", "weak"], "#ECD7A0", "#F3EFE3"], "line-width": ["case", ["get", "weak"], 2.4, 1.4], "line-opacity": .9 } }] } });
    bgMap.on("load", () => {
      fitFarm();
      farm.fields.filter((f) => f.geometry).forEach((f) => {
        const pin = el("div", "f-pin" + (f.weak ? " weak" : ""));
        pin.append(el("span", "", f.weak ? `Field ${f.field} · Check this week` : `Field ${f.field}`), el("i"));
        bgPins.push(new lib.Marker({ element: pin, anchor: "bottom" }).setLngLat(mid(f.geometry)).addTo(bgMap));
      });
    });
  }

  // small charts, drawn in SVG
  let gid = 0;
  const grad = (svg, a, b, o1 = 1, o2 = 1) => { const id = "g" + ++gid, g = svgEl("linearGradient", { id, x1: 0, x2: 0, y1: 0, y2: 1 });
    g.append(svgEl("stop", { offset: 0, "stop-color": a, "stop-opacity": o1 }), svgEl("stop", { offset: 1, "stop-color": b, "stop-opacity": o2 }));
    let d = svg.querySelector("defs"); if (!d) { d = svgEl("defs", {}); svg.prepend(d); } d.append(g); return `url(#${id})`; };
  function sparkArea(vals) {
    const svg = svgEl("svg", { viewBox: "0 0 140 46", preserveAspectRatio: "none" });
    if (vals.length < 2) return svg;
    const lo = Math.min(...vals), hi = Math.max(...vals), x = (i) => (i * 140) / (vals.length - 1), y = (v) => 40 - ((v - lo) / (hi - lo || 1)) * 34;
    const d = vals.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
    svg.append(svgEl("path", { d: d + " L140 46 L0 46 Z", fill: grad(svg, "#ECD7A0", "#ECD7A0", .35, 0) }),
      svgEl("path", { d, fill: "none", stroke: "#ECD7A0", "stroke-width": 1.8, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }));
    return svg;
  }
  function lollipops(vals, usual) {
    const svg = svgEl("svg", { viewBox: "0 0 140 46" }), hi = Math.max(...vals, usual) * 1.05, lo = Math.min(...vals, usual) * .8;
    const y = (v) => 42 - ((v - lo) / (hi - lo || 1)) * 34, step = 140 / Math.max(vals.length, 1);
    svg.append(svgEl("line", { x1: 0, x2: 140, y1: y(usual), y2: y(usual), stroke: "rgba(243,239,227,.25)", "stroke-dasharray": "2 3" }));
    vals.forEach((v, i) => { const cx = step * i + step / 2, last = i === vals.length - 1;
      svg.append(svgEl("line", { x1: cx, x2: cx, y1: 46, y2: y(v), stroke: last ? "#ECD7A0" : "rgba(243,239,227,.45)", "stroke-width": 1.4 }),
        svgEl("circle", { cx, cy: y(v), r: last ? 3.6 : 2.6, fill: last ? "#ECD7A0" : "#F3EFE3" })); });
    return svg;
  }
  function gauge(pct, label) {
    const svg = svgEl("svg", { viewBox: "0 0 120 72", class: "gauge" }), arc = "M14 64 A46 46 0 0 1 106 64", L = Math.PI * 46;
    svg.append(svgEl("path", { d: arc, fill: "none", stroke: "rgba(255,255,255,.1)", "stroke-width": 9, "stroke-linecap": "round" }),
      svgEl("path", { d: arc, fill: "none", stroke: grad(svg, "#F1DDA6", "#C7A257"), "stroke-width": 9, "stroke-linecap": "round", "stroke-dasharray": `${(L * pct) / 100} ${L}` }));
    const t = svgEl("text", { x: 60, y: 58, "text-anchor": "middle", fill: "#F3EFE3", style: "font: 400 24px var(--serif)" }); t.textContent = pct + "%";
    const u = svgEl("text", { x: 60, y: 71, "text-anchor": "middle", fill: "rgba(243,239,227,.6)", style: "font: 500 8.5px var(--sans)" }); u.textContent = label;
    svg.append(t, u); return svg;
  }
  const tile = (title, chip, value, unit, foot) => {
    const t = el("article", "tile"), h = el("div", "tile-h"); h.append(el("span", "", title));
    if (chip) h.append(el("span", "chip " + (chip[1] || ""), chip[0]));
    t.append(h);
    if (value != null) { const v = el("div", "tile-v", String(value)); if (unit) v.append(el("small", "", unit)); t.append(v); }
    if (foot) t.append(foot);
    return t;
  };
  const firstLine = (txt) => (txt || "").split("\n")[0].replace(/^[^\p{L}\p{N}]+/u, "").trim();
  const minutesIn = (a) => { const m = /(\d+)\s*minutes per valve/.exec(a.text || ""); return m ? +m[1] : farm.usual_minutes; };
  const HEAD = { LEACH: "Wash the salt below the roots", STRESS_SALT: "Wash the salt below the roots", HEAT_UP: "A little more water for the heat", HEAT_DOWN: "Back to the usual watering",
    STEADY: "Keep the usual watering", STRESS_CHECK: "One field needs a look", DRAIN: "Check the drainage", REFER: "Time for an expert visit", ASK_READING: "A new water reading is due" };
  const KNAME = { heat: "Extreme heat", animals: "Heat for animals", rain: "Rain", locust: "Locusts", pest: "Pests" };

  async function loadFarm() {
    farm = await api("farm");
    const [adv, al] = await Promise.all([api("advice").catch(() => ({ advice: [] })), api("alerts").catch(() => ({ coming: [], sent: [] }))]);
    const advice = (adv.advice || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));   // newest first
    farmBackdrop().catch((e) => console.error("backdrop", e));
    const ha = farm.fields.reduce((a, f) => a + (f.ha || 0), 0), weak = farm.fields.filter((f) => f.weak).length;
    const how = { drip: "Drip", bubbler: "Bubblers", flood: "Flood", basin: "Basin" }[farm.method] || "Drip";
    $("#fname").textContent = farm.farm === "demo" ? "Demo farm" : "Farm " + farm.farm;
    $("#fsub").textContent = `${how} watering · ${farm.fields.length} fields · ${ha.toFixed(1)} ha`;
    const rs = farm.readings, last = rs[rs.length - 1];
    $("#ov-note").textContent = last ? "Updated " + dshort(last.date) : "";

    // the four tiles: salt, valve time, the weather ahead, the fields
    const now = advice[0], mins = now ? minutesIn(now) : farm.usual_minutes, usual = farm.usual_minutes || mins;
    const extra = usual && mins > usual ? Math.round((mins / usual - 1) * 100) : 0;
    const next = (al.coming || [])[0];
    const days = next ? Math.round((new Date(next.day + "T12:00:00") - new Date()) / 864e5) : 0;
    const ok = farm.fields.length - weak, pct = farm.fields.length ? Math.round((ok / farm.fields.length) * 100) : 0;
    $("#tiles").replaceChildren(
      tile("Water salt", last ? (last.ec > 2.7 ? ["Above 2.7", "warn"] : ["Safe", "ok"]) : null, last ? last.ec.toFixed(1) : "–", UNIT[farm.meter_unit] || "dS/m", sparkArea(rs.map((r) => r.ec))),
      tile("Valve time", [extra ? `+${extra}%` : "Usual", extra ? "" : "ok"], mins ?? "–", "min", lollipops(advice.slice(0, 8).reverse().map(minutesIn), usual)),
      next ? tile("Weather ahead", [days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`, next.kind === "rain" ? "" : "warn"], KNAME[next.kind] || "Warning", null, el("p", "tile-t", firstLine(next.text) || dshort(next.day)))
           : tile("Weather ahead", ["Calm", "ok"], "No warnings", null, el("p", "tile-t", "We will tell you and your workers if anything is coming.")),
      tile("Fields looking normal", weak ? [`${weak} to check`, "warn"] : ["All well", "ok"], null, null, gauge(pct, `${ok} of ${farm.fields.length} fields`)));

    // this week's advice, as a short order with the last six weeks beside it
    const card = $("#adv-card");
    if (now) {
      const segs = el("div", "segs"), wk = advice.slice(0, 6).reverse();
      wk.forEach((a) => { const i = el("i", ["LEACH", "STRESS_SALT", "HEAT_UP"].includes(a.code) ? "x" : a.code === "STRESS_CHECK" ? "c" : "s"); i.title = dshort(a.date) + " · " + (HEAD[a.code] || a.code); segs.append(i); });
      const more = wk.filter((a) => ["LEACH", "STRESS_SALT", "HEAT_UP"].includes(a.code)).length;
      const row = el("div", "adv-row"); row.append(el("span", "", "Last " + wk.length + " weeks"), el("span", "", more ? `${more} with extra water` : "Usual watering"));
      const btn = el("button", "adv-btn", "Read it word for word"); btn.type = "button"; btn.onclick = () => go("advice");
      card.replaceChildren(el("p", "eyebrow", "This week's advice · " + dshort(now.date)), el("h3", "", HEAD[now.code] || "This week's advice"),
        el("p", "ph-note", `${mins} minutes a valve${extra ? ` instead of ${usual}` : ""}. Sent to your ${farm.people.workers} worker${farm.people.workers === 1 ? "" : "s"} in their own language.`), row, segs, btn);
    } else card.replaceChildren(el("p", "eyebrow", "This week's advice"), el("h3", "", "Your first advice is on its way"), el("p", "ph-note", "It follows your workers' first water reading."));

    // latest messages: Jamal's advice and the weather warnings, newest first
    const jamal = () => { const a = el("span", "av"); const im = el("img"); im.src = "hello.webp"; im.alt = ""; a.append(im); return a; };
    const rows = [];
    advice.slice(0, 2).forEach((a) => rows.push({ av: jamal(), who: "Jamal · advice", when: dshort(a.date), text: firstLine(a.text) }));
    (al.coming || []).slice(0, 2).forEach((w) => rows.push({ av: el("span", "av w", "W"), who: "Weather · " + (KNAME[w.kind] || w.kind), when: dshort(w.day), text: firstLine(w.text) || "A warning for your farm." }));
    rows.sort((a, b) => (a.av.classList.contains("w") ? -1 : 0) - (b.av.classList.contains("w") ? -1 : 0));
    $("#msgs").replaceChildren(...(rows.length ? rows.slice(0, 4).map((r) => { const li = el("li"), m = el("div", "msg"), b = el("b", "", r.who);
      b.append(el("time", "", r.when)); m.append(b, el("p", "", r.text)); li.append(r.av, m); return li; }) : [el("li", "ph-note", "Messages to your farm will appear here.")]));

    drawDonut(ha); drawBars(rs);
  }
  const FIELD_COL = ["#ECD7A0", "#A3B58E", "#C9B98A", "#6F8A5B", "#E0A47C", "#8FA39A"];
  function drawDonut(total) {
    const svg = $("#donut"); svg.replaceChildren(); const C = 2 * Math.PI * 46; let off = 0;
    svg.append(svgEl("circle", { cx: 60, cy: 60, r: 46, fill: "none", stroke: "rgba(255,255,255,.07)", "stroke-width": 12 }));
    farm.fields.forEach((f, i) => { const len = total ? (C * (f.ha || 0)) / total : 0;
      svg.append(svgEl("circle", { cx: 60, cy: 60, r: 46, fill: "none", stroke: FIELD_COL[i % FIELD_COL.length], "stroke-width": 12, "stroke-dasharray": `${Math.max(0, len - 2.5)} ${C}`, "stroke-dashoffset": -off, transform: "rotate(-90 60 60)" }));
      off += len; });
    const t = svgEl("text", { x: 60, y: 62, "text-anchor": "middle", style: "font: 400 26px var(--serif)" }); t.textContent = total.toFixed(1);
    const u = svgEl("text", { x: 60, y: 78, "text-anchor": "middle", fill: "rgba(243,239,227,.6)", style: "font: 600 8px var(--sans); letter-spacing: .14em" }); u.textContent = "HECTARES";
    svg.append(t, u);
    $("#legend").replaceChildren(...farm.fields.map((f, i) => { const li = el("li", f.weak ? "weak" : ""), d = el("i"); d.style.background = FIELD_COL[i % FIELD_COL.length];
      li.append(d, el("span", "", "Field " + f.field), el("b", "", (f.ha || 0).toFixed(1) + " ha")); return li; }));
  }
  function drawBars(rs) {
    const svg = $("#bars"); svg.replaceChildren();
    if (rs.length < 2) { $("#clabel").textContent = "Your workers' readings will appear here as they send them."; return; }
    const v = rs.slice(-12), W = 440, H = 170, L = 26, B = 20, top = 12, hi = Math.ceil(Math.max(...v.map((r) => r.ec), 3) + .5);
    const y = (e) => H - B - (e / hi) * (H - B - top), step = (W - L) / v.length, bw = Math.min(22, step * .52);
    const gold = grad(svg, "#F1DDA6", "#B8934A"), ivory = grad(svg, "#F3EFE3", "#F3EFE3", .78, .22);
    for (let k = 0; k <= hi; k += hi > 6 ? 2 : 1) { const l = svgEl("text", { x: 0, y: y(k) + 3 }); l.textContent = k; svg.append(l); }
    v.forEach((r, i) => { const cx = L + step * i + step / 2, lastOne = i === v.length - 1;
      svg.append(svgEl("rect", { x: cx - bw / 2, y: top, width: bw, height: H - B - top, rx: bw / 2, fill: "rgba(255,255,255,.05)" }));
      const bar = svgEl("rect", { x: cx - bw / 2, y: y(r.ec), width: bw, height: H - B - y(r.ec), rx: bw / 2, fill: lastOne ? gold : ivory });
      if (!still) { bar.style.transformOrigin = `${cx}px ${H - B}px`; bar.style.animation = `grow .9s ${i * 45}ms cubic-bezier(.22,1,.36,1) both`; }
      svg.append(bar);
      if (i % 3 === 0 || lastOne) { const t = svgEl("text", { x: cx, y: H - 4, "text-anchor": "middle" }); t.textContent = dshort(r.date); svg.append(t); } });
    svg.append(svgEl("line", { x1: L, x2: W, y1: y(2.7), y2: y(2.7), stroke: "#A3B58E", "stroke-dasharray": "4 4", "stroke-width": 1.2 }));
    const s = svgEl("text", { x: L + 2, y: y(2.7) - 5, "text-anchor": "start", fill: "#C4D3B1", stroke: "#1A241B", "stroke-width": 3, "paint-order": "stroke" }); s.textContent = "2.7 safe"; svg.append(s);
    $("#salt-chip").textContent = `Last ${v.length} readings`;
    $("#clabel").textContent = "dS/m, from your workers' meter readings. Below the dashed line, salt does not reduce the date harvest (FAO Paper 29).";
  }
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));

  // ---------- the ledger and the weather ----------
  const item = (meta, text, tag) => {
    const d = el("article", "item"), m = el("div", "meta");
    if (tag) m.append(el("span", "tag " + tag, KIND[tag] || tag));
    m.append(meta); d.append(m); if (text) d.append(el("p", "", text)); return d;
  };
  async function loadAdvice() {
    const { advice } = await api("advice");
    $("#advice").replaceChildren(...(advice.length ? advice.map((a) => item(`${new Date(a.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · week ${a.week.split("-W")[1]} · to a ${a.to}`, a.text))
      : [el("p", "empty", "No advice yet. It will appear here as soon as one of your workers sends a reading.")]));
  }
  async function loadAlerts() {
    const a = await api("alerts");
    const day = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    $("#coming").replaceChildren(...(a.coming.length ? a.coming.map((x) => item(day(x.day), x.text, x.kind)) : [el("p", "empty", "Clear skies ahead: nothing dangerous in the forecast.")]));
    $("#sent").replaceChildren(...(a.sent.length ? a.sent.map((x) => item(`for ${day(x.day)} · sent to ${x.people} ${x.people === 1 ? "person" : "people"}`, x.text, x.kind))
      : [el("p", "empty", "No warnings sent yet.")]));
  }

  // ---------- Jamal: the same bot as WhatsApp, for this farm ----------
  const log = $("#log");
  const say = (cls, text) => { const d = el("div", "m " + cls, text); log.append(d); log.scrollTop = log.scrollHeight; return d; };
  async function send(body, shown) {
    log.querySelectorAll(".acts button").forEach((b) => (b.disabled = true));
    if (shown) say("me", shown);
    const dots = el("div", "m bot typing"); dots.append(el("i"), el("i"), el("i")); log.append(dots); log.scrollTop = log.scrollHeight;
    let replies = [];
    try { ({ replies } = await api("chat", body)); } finally { dots.remove(); }
    for (const m of replies) {
      if (m.type === "sticker") { const i = el("img", "stk"); i.src = m.src; i.alt = ""; log.append(i); continue; }
      if (m.type === "audio") { const au = el("audio"); au.controls = true; au.src = m.src; log.append(au); continue; }
      say("bot", m.body);
      const items = m.buttons || m.rows;
      if (items) {
        const acts = el("div", "acts");
        for (const [id, title] of items) { const b = el("button", "", title); b.type = "button"; b.onclick = () => send({ kind: "button", id, text: title }, title).catch(() => {}); acts.append(b); }
        log.append(acts);
      }
    }
    log.scrollTop = log.scrollHeight;
  }
  let chatOpened = false;
  async function openChat() { if (!chatOpened) { chatOpened = true; await send({ kind: "text", text: "hi" }, null); } }
  $("#cf").onsubmit = (e) => { e.preventDefault(); const t = $("#ct"); const v = t.value.trim(); if (v) { t.value = ""; send({ kind: "text", text: v }, v).catch(() => {}); } };

  api("me").then(enter, toLogin);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/owner/sw.js", { scope: "/owner/" }).catch(() => {});
})();
