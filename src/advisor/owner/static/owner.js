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
  let opening = 0;
  // the letter in the envelope grows into the login card (FLIP): the card starts exactly where the letter is, then settles in the centre
  const reveal = () => {
    const a = $("#letter").getBoundingClientRect();
    invite.classList.add("revealed");
    const b = card.getBoundingClientRect(), s = a.width / b.width;
    if (!still && s > 0) card.animate([
      { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${s})`, clipPath: `inset(0 0 ${Math.max(0, b.height - a.height / s)}px 0)` },
      { transform: "none", clipPath: "inset(0 0 0 0)" }], { duration: 950, easing: "cubic-bezier(.22,1,.36,1)" });
    setTimeout(() => $("#ln").focus({ preventScroll: true }), still ? 0 : 900);
  };
  const openEnvelope = () => {
    if (env.classList.contains("open")) return;
    env.classList.add("open"); invite.classList.add("opened");
    if (still) return reveal();
    opening = setTimeout(reveal, 1550);   // seal off, flap back, letter up; then the card
  };
  $("#seal").addEventListener("click", (e) => { e.stopPropagation(); openEnvelope(); });
  env.addEventListener("click", openEnvelope);
  function toLogin() {
    $("#app").hidden = true; invite.hidden = false; clearTimeout(opening);
    card.getAnimations().forEach((x) => x.cancel());
    env.classList.remove("open"); invite.classList.remove("opened", "revealed");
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
    map.fitBounds(b, { padding: { top: 110, bottom: 240, left: 40, right: 40 }, maxZoom: 15.2, duration: still ? 0 : 2400, essential: true });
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
        sat: { type: "raster", tiles: [abs + "satellite/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: meta.zoom[0], maxzoom: meta.zoom[1], bounds: [w, s, e, n],
               attribution: "Contains modified Copernicus Sentinel-2 data" },
        fields: { type: "geojson", data: "/owner/public/dash/fields.json" },
        mine: { type: "geojson", data: mine } },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#C9B48E" } },
          { id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.15, "raster-contrast": 0.05 } },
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

  // ---------- the farm ----------
  let bgMap = null;
  // keep the farm in the open sky above the welcome card, whatever the screen
  const farmGap = (box) => { const hero = $("#v-farm .hero"); const top = hero ? hero.getBoundingClientRect().top - box.getBoundingClientRect().top : box.clientHeight * .48;
    return Math.max(60, Math.round(box.clientHeight - top + 28)); };
  async function farmBackdrop() {            // the farm's own land from above, still, behind the cards
    if (bgMap) { bgMap.resize(); return; }
    const b = farmBounds(); if (!b) return;
    const [lib, meta] = await Promise.all([import("/owner/public/vendor/maplibre-gl.mjs"), fetch("/owner/public/maps/meta.json").then((r) => r.json())]);
    if (!document.querySelector('link[href$="maplibre-gl.css"]')) { const css = el("link"); css.rel = "stylesheet"; css.href = "/owner/public/vendor/maplibre-gl.css"; document.head.append(css); }
    const [w, s, e, n] = meta.bbox, abs = location.origin + "/owner/public/maps/";
    const mine = { type: "FeatureCollection", features: farm.fields.filter((f) => f.geometry).map((f) => ({ type: "Feature", geometry: f.geometry, properties: {} })) };
    bgMap = new lib.Map({ container: "farm-bg", interactive: false, attributionControl: false, fadeDuration: 0,
      center: [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2], zoom: 15.6,
      style: { version: 8, sources: {
        sat: { type: "raster", tiles: [abs + "satellite/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: meta.zoom[0], maxzoom: meta.zoom[1], bounds: [w, s, e, n] },
        mine: { type: "geojson", data: mine } },
        layers: [{ id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.1 } },
          { id: "glow", type: "line", source: "mine", paint: { "line-color": "#F2D58E", "line-width": 7, "line-opacity": .25, "line-blur": 4 } },
          { id: "edge", type: "line", source: "mine", paint: { "line-color": "#F2D58E", "line-width": 2 } }] } });
    // the farm sits in the open upper part of the screen, above the cards
    const box = $("#farm-bg");
    bgMap.on("load", () => bgMap.fitBounds(b, { padding: { top: 24, left: 40, right: 40, bottom: farmGap(box) }, maxZoom: 15, duration: 0 }));
  }
  async function loadFarm() {
    farm = await api("farm");
    farmBackdrop().catch((e) => console.error("backdrop", e));
    $("#fname").textContent = farm.farm === "demo" ? "Demo farm" : "Farm " + farm.farm;
    const how = { drip: "Drip", bubbler: "Bubblers", flood: "Flood", basin: "Basin" }[farm.method] || "Drip";
    const ha = farm.fields.reduce((a, f) => a + (f.ha || 0), 0);
    $("#fsub").textContent = `${how} watering · ${farm.fields.length} fields${ha ? " · " + ha.toFixed(1) + " ha" : ""} · meter in ${UNIT[farm.meter_unit] || "dS/m"}`;
    const last = farm.readings[farm.readings.length - 1];
    $("#kpis").replaceChildren(...[[last ? last.ec.toFixed(1) : "–", "Salt · dS/m"], [farm.usual_minutes ?? "–", "Minutes a valve"], [farm.people.workers, "Workers"]]
      .map(([b, s]) => { const k = el("div", "kpi"); k.append(el("b", "", b), el("span", "", s)); return k; }));
    drawChart(farm.readings);
    $("#fields").replaceChildren(...farm.fields.map((f) => {
      const li = el("li", f.weak ? "weak" : ""), s = el("span"); s.append(el("i", "dot"), f.weak ? "Weaker than usual" : "Looks normal");
      li.append(el("b", "", "Field " + f.field), s); return li;
    }));
  }
  function drawChart(rs) {
    const svg = $("#chart"); svg.replaceChildren();
    if (rs.length < 2) { $("#clabel").textContent = "Your workers' readings will appear here as they send them."; return; }
    const v = rs.map((r) => r.ec), lo = Math.min(...v, 2.7) - .4, hi = Math.max(...v) + .5, W = 320, H = 150, P = 10;
    const x = (i) => P + (i * (W - 2 * P)) / (rs.length - 1), y = (e) => H - 22 - ((e - lo) / (hi - lo)) * (H - 40);
    const g = svgEl("linearGradient", { id: "fillg", x1: 0, x2: 0, y1: 0, y2: 1 });
    g.append(svgEl("stop", { offset: 0, "stop-color": "#1F3A2B", "stop-opacity": .28 }), svgEl("stop", { offset: 1, "stop-color": "#1F3A2B", "stop-opacity": 0 }));
    const defs = svgEl("defs", {}); defs.append(g); svg.append(defs);
    svg.append(svgEl("line", { x1: P, x2: W - P, y1: y(2.7), y2: y(2.7), stroke: "#4F7A4A", "stroke-dasharray": "3 4", "stroke-width": 1.2 }));
    const d = v.map((e, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(e).toFixed(1)).join(" ");
    svg.append(svgEl("path", { d: d + ` L${x(v.length - 1)} ${H - 22} L${x(0)} ${H - 22} Z`, fill: "url(#fillg)" }));
    const line = svgEl("path", { d, fill: "none", stroke: "#1F3A2B", "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round" });
    svg.append(line);
    if (!still) { const L = line.getTotalLength(); line.style.strokeDasharray = L; line.style.strokeDashoffset = L; line.getBoundingClientRect(); line.style.transition = "stroke-dashoffset 1.4s cubic-bezier(.22,.8,.24,1)"; line.style.strokeDashoffset = 0; }
    svg.append(svgEl("circle", { cx: x(v.length - 1), cy: y(v[v.length - 1]), r: 4.5, fill: "#B8913A", stroke: "#FBF7EE", "stroke-width": 2 }));
    const t = (s, X, Y, a) => { const n = svgEl("text", { x: X, y: Y, "text-anchor": a }); n.textContent = s; svg.append(n); };
    t(v[v.length - 1].toFixed(1), W - P, y(v[v.length - 1]) - 10, "end"); t("2.7 safe", P, y(2.7) - 6, "start");
    t(rs[0].date.slice(5).split("-").reverse().join("/"), P, H - 4, "start"); t(rs[rs.length - 1].date.slice(5).split("-").reverse().join("/"), W - P, H - 4, "end");
    $("#clabel").textContent = "Dashed line: 2.7 dS/m. Below it, salt does not reduce the date harvest (FAO Paper 29).";
  }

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
