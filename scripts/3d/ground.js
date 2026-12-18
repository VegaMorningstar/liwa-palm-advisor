/* The real ground of the journey: from the UAE (earth.js) over Al Dhafra and Liwa, down to one real field, where the drawn farm (scene.js) takes over.
   A MapLibre map nobody can drag: the scroll moves its camera. The pictures get sharper as the camera comes down, to about half a metre
   for each dot, so nothing turns blurry. Under them lie the site's own Sentinel-2 pictures, in case the sharp ones do not load.
   set(v): 1 = the UAE (the same camera as earth.js, so one fades into the other), 2 = Liwa, 3 = the field, 3.35 = close above its palms.
   Copied (minified) to site/assets/journey/ground.js by scripts/3d/build.sh. */
import { view, ease, step } from "./earth.js";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/";
const FIELD = { at: [53.7322, 23.12695], metres: 600 };            // the field of site/dash/demo.json
const LIWA = 2, DOWN = 3, END = 3.35, C = 40075016.686;
const mix = (a, b, k) => a + (b - a) * k;

export async function mountGround(stage, o) {
  const [ml, lines, dots, demo] = await Promise.all([
    import(new URL("../map/vendor/maplibre-gl.mjs", import.meta.url).href),
    ...["assets/journey/earth/outlines.json", "assets/journey/earth/fields.json", "dash/demo.json"].map((f) => fetch(o.base + f).then((r) => r.json())),
  ]);
  const box = document.createElement("div"), el = document.createElement("div"); box.className = "jr-ground"; box.append(el); stage.prepend(box);
  const abs = new URL(o.base, location.href).href, dpr = Math.min(2, devicePixelRatio || 1);
  const own = (dir, min, max) => ({ type: "raster", tiles: [`${abs}maps/liwa/${dir}/{z}/{x}/{y}.webp`], tileSize: 256, minzoom: min, maxzoom: max, bounds: [53.25, 22.8, 54.4, 23.45] });
  const shape = (rings) => ({ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: rings.map((r) => [r]) } });
  const map = new ml.Map({
    container: el, interactive: false, attributionControl: false, fadeDuration: 0, renderWorldCopies: false, maxPitch: 60, pixelRatio: dpr,
    center: [54, 24], zoom: 6, canvasContextAttributes: { preserveDrawingBuffer: !!o.stills },
    style: {
      version: 8,
      sources: {
        own: own("satellite", 8, 13),
        // on sharp screens each tile is drawn smaller, so it keeps all its detail
        esri: { type: "raster", tiles: [ESRI + "{z}/{y}/{x}"], tileSize: dpr >= 1.5 && !o.light ? 160 : 256, maxzoom: 18 },
        region: { type: "geojson", data: shape(lines.dhafra) },
        dots: { type: "geojson", data: { type: "FeatureCollection", features: dots.map(([x, y]) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [x / 1e4, y / 1e4] } })) } },
        field: { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [...demo.line, demo.line[0], demo.line[1]] } } },
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": "#C9A77A" } },
        { id: "own", type: "raster", source: "own", paint: { "raster-fade-duration": 0 } },
        { id: "esri", type: "raster", source: "esri", paint: { "raster-fade-duration": 250 } },
        { id: "region-d", type: "line", source: "region", layout: { "line-join": "round" }, paint: { "line-color": "#0E1430", "line-width": 6, "line-opacity": 0.6 } },
        { id: "region", type: "line", source: "region", layout: { "line-join": "round" }, paint: { "line-color": "#F2C14E", "line-width": 3 } },
        { id: "dots", type: "circle", source: "dots", paint: { "circle-color": "#FFD24A", "circle-stroke-color": "#3A2408", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10.5, 0, 12, 1], "circle-pitch-alignment": "viewport",
          "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 8, 1, 10, 1.8, 12, 4.5] } },
        { id: "field-d", type: "line", source: "field", layout: { "line-join": "round" }, paint: { "line-color": "#0E1430", "line-width": 8, "line-opacity": 0.55 } },
        { id: "field", type: "line", source: "field", layout: { "line-join": "round" }, paint: { "line-color": "#FFD24A", "line-width": 4 } },
      ],
    },
  });
  map.on("error", () => {});                                     // a missing picture must not stop the flight
  const name = document.createElement("span"); name.className = "jr-place"; name.textContent = o.text.liwa; box.append(name);
  await new Promise((ok) => { map.once("style.load", ok); setTimeout(ok, 8000); });

  // the pictures of the way down, fetched before they are needed (small view, so about 100 of them; not on weak devices)
  let warm = false;
  function preload() {
    if (warm || o.light) return; warm = true; const list = [], [lon, lat] = FIELD.at;
    for (let z = 11; z <= 18; z++) { const n = 2 ** z, x = (lon + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n; for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) list.push(`${ESRI}${z}/${Math.floor(y + j + 0.5)}/${Math.floor(x + i + 0.5)}`); }
    const next = () => { const u = list.shift(); if (u) fetch(u).then((r) => r.blob()).catch(() => {}).finally(next); }; for (let i = 0; i < 4; i++) next();
  }

  let v = 0, vT = 0, on = false, raf = 0, last = 0, seen = "";
  const size = () => { const r = stage.getBoundingClientRect(); return [r.width || 800, r.height || 600]; };
  const zoomFor = (perPx, lat) => Math.log2(C * Math.cos(lat * Math.PI / 180) / 512 / perPx);
  function camera(at) {
    const [w, h] = size(), flat = (k) => { const e = view(k, w / h); return { lon: e.lon, lat: e.lat, zoom: zoomFor(2 * e.h * 6371008 * e.ty / h, e.lat) }; };
    if (at <= LIWA) { const k = step(1.35, LIWA, at); return { ...flat(at), pitch: 42 * k, bearing: 0 }; }
    const a = flat(LIWA), z1 = zoomFor(FIELD.metres / Math.min(w, h), FIELD.at[1]), k = ease(Math.min(1, at - LIWA)), more = step(DOWN + 0.06, END, at);
    const zoom = mix(a.zoom, z1, k) + 1.5 * more, far = 2 ** -(z1 - a.zoom), s = (2 ** -(mix(a.zoom, z1, k) - a.zoom) - far) / (1 - far);   // the field glides evenly to the middle of the picture
    return { lon: mix(FIELD.at[0], a.lon, s), lat: mix(FIELD.at[1], a.lat, s), zoom, pitch: mix(mix(42, 22, k), 45, more), bearing: -14 * k - 10 * more };
  }
  const paint = (id, prop, x) => map.setPaintProperty(id, prop, Math.round(x * 100) / 100);
  function draw() {
    const q = camera(v); map.jumpTo({ center: [q.lon, q.lat], zoom: q.zoom, pitch: q.pitch, bearing: q.bearing });
    const reg = 1 - step(1.5, 1.9, v), dot = step(1.6, 1.95, v) * (1 - step(2.3, 2.6, v)), fl = step(2.7, 2.95, v) * (1 - step(3.1, 3.25, v)), sig = [reg, dot, fl].map((x) => x.toFixed(2)).join();
    if (sig !== seen) { seen = sig; paint("region", "line-opacity", reg); paint("region-d", "line-opacity", 0.6 * reg); paint("dots", "circle-opacity", dot); paint("dots", "circle-stroke-opacity", dot * 0.8); paint("field", "line-opacity", fl); paint("field-d", "line-opacity", 0.55 * fl); }
    const p = map.project([53.62, 22.99]), a = step(1.75, 2, v) * (1 - step(2.1, 2.3, v)); name.style.opacity = a; name.style.transform = `translate(-50%,-50%) translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
  }
  function frame(t) {
    raf = 0; const dt = Math.max(0, Math.min(0.05, (t - last) / 1000 || 0.016))   // the frame time can be older than "last" (set when shown): never negative; last = t;
    const d = vT - v; v = Math.abs(d) < 1e-4 || o.stills || o.still ? vT : v + d * (1 - Math.exp(-7 * dt));          // the same easing as earth.js
    draw(); if (v > 0.8) preload();
    if (on && !document.hidden && v !== vT) ask();
  }
  function ask() { if (on && !raf) raf = requestAnimationFrame(frame); }
  new ResizeObserver(() => { map.resize(); ask(); }).observe(stage); document.addEventListener("visibilitychange", ask);
  return { set(x) { vT = Math.max(1, Math.min(END, x)); ask(); }, setVisible(x) { if (x !== on) { on = x; box.style.visibility = x ? "visible" : "hidden"; last = performance.now(); ask(); } }, now() { v = vT; draw(); }, map, box, get v() { return v; } };
}
