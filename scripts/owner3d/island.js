// The owner's farm as a floating island: a realistic, interactive 3D model of a Liwa date farm.
// Modelled on our field visit footage: pale sand with black drip lines, chain-link fences on steel posts, date palms in
// basins, papaya rows, twin-arch polycarbonate greenhouses (extraction fans in one end wall, a wet cooling pad in the
// other), breeze-block cattle and goat pens under corrugated shade, a concrete pump room, an RO water unit, white poly
// tanks and a lined reservoir. Everything is built here in code: no downloaded models or pictures.
//
// Look: an architectural render. Physically based materials, a warm low-latitude sun with soft shadows, sky light from
// a generated sky, ground-truth ambient occlusion (GTAO), AgX tone mapping, MSAA. WebGPU where the browser has it,
// WebGL 2 otherwise (three.js chooses).
//
// mount(container, { zones, onPick, onFrame, reduced, lite, onLevel }) → { focus(id), overview(), dispose() }
// lite: a device that is likely slow (Save-Data, little memory, few cores, or the Lite setting): it starts at quality level 2.
// onLevel(n): told when the quality level changes (the app turns off its glass blur from level 2 on).
//   zones: ids this scene knows (palms, vegetables, papaya, fodder, greenhouses, cows, goats, water, home); the page owns the words.
//   api.counts() says what the scene planted (palms, vegetable plants by crop), so the numbers shown can be the numbers drawn.
//   onFrame(screen) gets each zone's label position every frame: { id: { x, y, on } } in CSS pixels.
import * as THREE from "three/webgpu";
import { pass, mrt, output, renderOutput, vec4, max, normalView, time, positionLocal, positionGeometry, instanceIndex, hash, vec3, float, sin, cos, mix, smoothstep, screenUV, length, uniform, color } from "three/tsl";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { cowGeometry, goatGeometry, catGeometry, herd, COWS, GOATS, CATS, COW_SIZE, GOAT_SIZE, CAT_SIZE } from "./animals.js";

// ---------- small tools ----------
const TAU = Math.PI * 2;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function h2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
// tileable noise: sample on a torus so a texture repeats without seams
function tnoise(u, v, scale, o = 4) { const a = u * TAU, b = v * TAU, R = scale / TAU;
  return fbm(Math.cos(a) * R + 31.7, Math.sin(a) * R + Math.cos(b) * R * 0.7 + 7.3 + Math.sin(b) * R, o); }
const col = (hex) => new THREE.Color(hex);
const lerp = (a, b, t) => a + (b - a) * t;

// every geometry merged into one bucket must carry the same attributes
function prep(g, color, m) {
  g = g.index ? g.toNonIndexed() : g.clone();
  if (m) g.applyMatrix4(m);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.attributes.color) { const c = col(color ?? 0xffffff), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute("color", new THREE.Float32BufferAttribute(a, 3)); }
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) g.deleteAttribute(k);
  return g;
}
const M = (x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(sx, sy, sz));
class Bucket { constructor() { this.g = []; } add(geo, color, m) { this.g.push(prep(geo, color, m)); return this; }
  box(w, h, d, x, y, z, color, ry = 0) { return this.add(new THREE.BoxGeometry(w, h, d), color, M(x, y + h / 2, z, ry)); }
  cyl(r1, r2, h, x, y, z, color, seg = 16, open = false) { return this.add(new THREE.CylinderGeometry(r1, r2, h, seg, 1, open), color, M(x, y + h / 2, z)); }
  mesh(mat, shadow = true) { if (!this.g.length) return null; const m = new THREE.Mesh(mergeGeometries(this.g, false), mat); m.castShadow = shadow; m.receiveShadow = true; return m; } }
// a tube between two points
function rod(a, b, r, seg = 8) { const d = new THREE.Vector3().subVectors(b, a), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.applyQuaternion(q); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g; }

// ---------- textures, painted in code ----------
function canvas(w, h, paint) { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); paint(x, w, h); return c; }
function pixels(w, h, f) { return canvas(w, h, (x) => { const im = x.createImageData(w, h), d = im.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const [r, g, b, a] = f(i / w, j / h, i, j), k = (j * w + i) * 4; d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = a ?? 255; } x.putImageData(im, 0, 0); }); }
function heightToNormal(H, w, h, strength) { return pixels(w, h, (u, v, i, j) => { const at = (a, b) => H[((b + h) % h) * w + ((a + w) % w)];
  const dx = (at(i + 1, j) - at(i - 1, j)) * strength, dy = (at(i, j + 1) - at(i, j - 1)) * strength, l = Math.hypot(dx, dy, 1);
  return [(-dx / l * 0.5 + 0.5) * 255, (-dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255]; }); }
function tex(c, { srgb = true, repeat = [1, 1], aniso = 8 } = {}) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; return t; }
// sand: fine grain, wind ripples, footprints of wear; with its own surface relief
function sandMaps() { const N = 512, H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = i / N, v = j / N, n = tnoise(u, v, 9, 4), r = Math.sin((u * 26 + tnoise(u, v, 4, 2) * 3) * TAU) * 0.5 + 0.5;
    H[j * N + i] = n * 0.7 + r * 0.18 + h2(i, j) * 0.12; }
  const colr = pixels(N, N, (u, v, i, j) => { const h = H[j * N + i], big = tnoise(u, v, 3, 3), sp = h2(i * 3, j * 7) > 0.985 ? -40 : 0;
    const t = h * 0.6 + big * 0.4; return [lerp(205, 236, t) + sp, lerp(186, 222, t) + sp, lerp(150, 190, t) + sp * 1.2]; });
  return { map: tex(colr), normal: tex(heightToNormal(H, N, N, 2.2), { srgb: false }) }; }
// the cut face of the island: bands of sand, silt and clay under the surface, with stones
function rockMaps() { const W = 512, Hh = 512, H = new Float32Array(W * Hh);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { const u = i / W, v = j / Hh; H[j * W + i] = tnoise(u, v, 14, 5) + (h2(i >> 3, j >> 3) > 0.93 ? 0.35 : 0); }
  return { normal: tex(heightToNormal(H, W, Hh, 3.5), { srgb: false }) }; }
function trunkMaps() { const W = 256, Hh = 256, H = new Float32Array(W * Hh);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { const u = i / W, v = j / Hh;
    const a = Math.abs(((u * 8 + v * 6) % 1) - 0.5), b = Math.abs(((u * 8 - v * 6 + 10) % 1) - 0.5);   // diamond leaf bases
    H[j * W + i] = Math.min(a, b) * 2 + tnoise(u, v, 20, 3) * 0.4; }
  const c = pixels(W, Hh, (u, v, i, j) => { const h = H[j * W + i]; return [lerp(70, 140, h * 0.8), lerp(55, 112, h * 0.8), lerp(40, 82, h * 0.8)]; });
  return { map: tex(c, { repeat: [1, 3] }), normal: tex(heightToNormal(H, W, Hh, 4), { srgb: false, repeat: [1, 3] }) }; }
function stuccoMap() { return tex(pixels(256, 256, (u, v, i, j) => { const n = tnoise(u, v, 8, 4), stain = Math.pow(1 - v, 6) * 0.25;
  const t = n * 0.18 + 0.82 - stain; return [232 * t, 216 * t, 186 * t]; })); }
function paverMaps() { const N = 256, H = new Float32Array(N * N);
  const c = pixels(N, N, (u, v, i, j) => { const row = Math.floor(v * 16), off = row % 2 ? 0.5 : 0, uu = u * 8 + off, cell = Math.floor(uu);
    const fu = uu - cell, fv = v * 16 - row, edge = Math.min(fu, 1 - fu, fv * 0.5, (1 - fv) * 0.5) < 0.04 ? 1 : 0, s = h2(cell, row) * 22 - 11;
    H[j * N + i] = edge ? 0 : 1; const t = edge ? 0.62 : 1; return [(198 + s) * t, (190 + s) * t, (176 + s) * t]; });
  return { map: tex(c, { repeat: [1, 1] }), normal: tex(heightToNormal(H, N, N, 1.4), { srgb: false }) }; }
function roofTileMaps() { const N = 256, H = new Float32Array(N * N);
  const c = pixels(N, N, (u, v, i, j) => { const fu = (u * 10) % 1, fv = (v * 12) % 1, h = Math.sin(fu * Math.PI) * (0.4 + 0.6 * fv); H[j * N + i] = h;
    const s = h2(Math.floor(u * 10), Math.floor(v * 12)) * 30; return [150 + h * 50 + s, 70 + h * 25 + s * 0.4, 44 + h * 14]; });
  return { map: tex(c), normal: tex(heightToNormal(H, N, N, 3), { srgb: false }) }; }
function corrugatedNormal() { const N = 128; const H = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = Math.sin(i / N * TAU * 8) * 0.5;
  return tex(heightToNormal(H, N, N, 6), { srgb: false }); }
// hollow breeze blocks: solid rows and decorative rows with openings you can see through (as on the cattle pens we visited)
function blockMap() { return tex(canvas(256, 128, (x, w, h) => { x.fillStyle = "#8f8a80"; x.fillRect(0, 0, w, h);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { const bx = k * 64 + (r % 2 ? 32 : 0) - 32, by = r * 32; x.fillStyle = `hsl(40,6%,${68 + (h2(k, r) * 8 | 0)}%)`; x.fillRect(bx + 2, by + 2, 60, 28);
    if (r === 1) { x.clearRect(bx + 10, by + 8, 18, 14); x.clearRect(bx + 36, by + 8, 18, 14); } } }), { repeat: [1, 1] }); }
function chainLinkMap() { return tex(canvas(64, 64, (x) => { x.strokeStyle = "rgba(200,205,205,1)"; x.lineWidth = 3;
  x.beginPath(); x.moveTo(0, 0); x.lineTo(64, 64); x.moveTo(64, 0); x.lineTo(0, 64); x.moveTo(-32, 32); x.lineTo(32, 96); x.moveTo(32, -32); x.lineTo(96, 32); x.stroke(); })); }
function polyMap() { return tex(pixels(128, 128, (u, v, i) => { const rib = (i % 16) < 2 ? 0.9 : 1, n = 0.96 + h2(i, 3) * 0.04; return [245 * rib * n, 243 * rib * n, 236 * rib * n]; })); }
function padMap() { return tex(pixels(128, 128, (u, v, i, j) => { const a = ((i + j) % 8 < 2) || ((i - j + 128) % 8 < 2) ? 0.7 : 1; return [176 * a, 124 * a, 74 * a]; }), { repeat: [6, 1] }); }
// leaf cards: many small leaves on a transparent card, the way architectural renders draw dense foliage
function leafCard(hue, sat, light, n, size) { return tex(canvas(256, 256, (x) => { const r = rng(hue * 7 + n);
  for (let k = 0; k < n; k++) { const px = 20 + r() * 216, py = 20 + r() * 216, a = r() * TAU, l = size * (0.7 + r() * 0.6);
    x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = `hsl(${hue + r() * 14 - 7},${sat}%,${light + r() * 16 - 8}%)`;
    x.beginPath(); x.ellipse(0, 0, l, l * 0.42, 0, 0, TAU); x.fill(); x.strokeStyle = "rgba(0,0,0,.12)"; x.lineWidth = 1; x.stroke(); x.restore(); } }), { aniso: 4 }); }
function grassCard() { return tex(canvas(128, 128, (x) => { const r = rng(5);
  for (let k = 0; k < 70; k++) { const px = r() * 128, top = 10 + r() * 50, bend = (r() - 0.5) * 30; const g = x.createLinearGradient(0, 128, 0, top);
    g.addColorStop(0, "hsl(88,45%,22%)"); g.addColorStop(1, `hsl(${80 + r() * 16},${50 + r() * 15}%,${42 + r() * 12}%)`); x.strokeStyle = g; x.lineWidth = 1.5 + r() * 1.5;
    x.beginPath(); x.moveTo(px, 128); x.quadraticCurveTo(px + bend * 0.4, (128 + top) / 2, px + bend, top); x.stroke(); } }), { aniso: 4 }); }
function papayaLeafMap() { return tex(canvas(256, 256, (x) => { x.translate(128, 128); x.fillStyle = "#4f7a33";
  for (let k = 0; k < 7; k++) { const a = -Math.PI / 2 + (k - 3) * 0.48; x.save(); x.rotate(a); x.beginPath(); x.moveTo(0, 0);
    x.bezierCurveTo(30, -20, 46, -70, 0, -122); x.bezierCurveTo(-46, -70, -30, -20, 0, 0); x.fill(); x.strokeStyle = "rgba(220,235,180,.45)"; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -118); x.stroke(); x.restore(); } }), { aniso: 4 }); }

// ---------- the island's outline ----------
// Two pieces of land: the main farm, and the palm plot joined on behind it (its own fence; one windbreak hedge round the outside of both).
const RX = 62, RZ = 46, MAIN = { rx: RX, rz: RZ, ph: 0, cx: 0, cz: 0 }, PLOT = { rx: 50, rz: 33, ph: 2.1, cx: -40, cz: -73 };
function rimR(t, sh = MAIN) { const c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t)), n = 4.2;
  const r = 1 / Math.pow(Math.pow(c / sh.rx, n) + Math.pow(s / sh.rz, n), 1 / n); return r * (1 + 0.022 * Math.sin(3 * t + 1 + sh.ph) + 0.012 * Math.sin(7 * t + 2 + sh.ph) + 0.006 * Math.sin(17 * t + sh.ph)); }
function inside(x, z, inset = 0, sh = MAIN) { x -= sh.cx; z -= sh.cz; const t = Math.atan2(z, x); return Math.hypot(x, z) <= rimR(t, sh) - inset; }
function rimPoint(t, inset = 0) { const r = rimR(t) - inset; return new THREE.Vector3(Math.cos(t) * r, 0, Math.sin(t) * r); }

// ---------- the scene's parts ----------
function islandBody(mats, sh = MAIN) {
  const N = 240, K = 44, g = new THREE.BufferGeometry(), P = [], C = [], U = [], I = [];
  const sandA = col(0xe7dbc2), sandB = col(0xd7c4a2), wet = col(0xcbb48e);
  // the top: rings from the middle out to the rim, so the sand can vary in tone across the whole farm
  P.push(0, 0, 0); U.push(0, 0); C.push(sandA.r, sandA.g, sandA.b);
  for (let k = 1; k <= K; k++) for (let i = 0; i < N; i++) { const t = (i / N) * TAU, r = rimR(t, sh) * (k / K), x = Math.cos(t) * r, z = Math.sin(t) * r;
    P.push(x, 0, z); U.push(x, z); const n = fbm(x * 0.035 + 3, z * 0.035 - 2, 4), c = sandA.clone().lerp(sandB, smoothstepJS(0.35, 0.75, n)).lerp(wet, Math.max(0, fbm(x * 0.12, z * 0.12, 2) - 0.62) * 1.4);
    C.push(c.r, c.g, c.b); }
  for (let i = 0; i < N; i++) I.push(0, 1 + ((i + 1) % N), 1 + i);
  for (let k = 1; k < K; k++) for (let i = 0; i < N; i++) { const a = 1 + (k - 1) * N + i, b = 1 + (k - 1) * N + ((i + 1) % N), c = a + N, d = b + N; I.push(a, b, d, a, d, c); }
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); g.computeVertexNormals();
  const top = new THREE.Mesh(g, mats.ground); top.receiveShadow = true; top.name = "ground";

  // the sides: a cut through the ground as it lies under Liwa (illustrative, not a survey). From the top down:
  //   pale wind-blown surface sand; orange-red dune sand showing slanting cross-bedding, sets that change direction;
  //   a darker damp band where the water table wets it; a thin white gypsum crust; grey sabkha with salt streaks;
  //   then buff, bedded sandstone (the Baynunah-type bedrock) that breaks into stepped ledges as it tapers underneath.
  // The noise runs on cos/sin of the angle, so the ring closes without a seam. The underside takes no shadows from the farm above.
  const NS = 480, ring = [];
  for (let y = 0; y > -8.0001; y -= 0.1) ring.push([+y.toFixed(2), 1]);
  for (let y = -8.4; y > -26; y -= 0.6) { const f = (-y - 8) / 17.6; ring.push([y, Math.max(0, 1 - Math.pow(f, 1.25) * 1.02)]); }
  ring.push([-26, 0]);
  const sp = [], sc = [], su = [], si = [], R = ring.length;
  const L = { surf: col(0xe3cfa6), dune: col(0xd8a266), duneD: col(0xc18450), lam: col(0xae7243), damp: col(0x9d7550), gyp: col(0xece4d3),
    sab: col(0xb3a38a), salt: col(0xe8e2d6), rock: col(0xcaa97e), rockD: col(0xa98760), rockL: col(0xd9bf96), deep: col(0x8c6c4e) };
  const nz = (t, y, f, o = 3) => fbm(Math.cos(t) * f + 7, Math.sin(t) * f - 3 + y * 0.37, o);
  const layer = (y, t, along) => {
    const w = (nz(t, y * 0.2, 2.2, 2) - 0.5) * 0.9 + Math.sin(along * 0.045) * 0.35, yy = y + w;            // gently undulating contacts
    if (yy > -0.55) return L.surf.clone().lerp(L.dune, smoothstepJS(-0.75, -0.3, -yy - 0.05));
    if (yy > -4.4) {                                                                                       // dune sand with cross-bedding
      const set = Math.floor((yy + 0.55) / -1.3), dir = set % 2 ? 1 : -0.7, ph = (yy + along * 0.3 * dir) * 5.2;
      const lam = Math.pow(Math.abs(Math.sin(ph)), 5), base = L.dune.clone().lerp(L.duneD, smoothstepJS(-1, -4.2, yy) * 0.8 + (nz(t, yy, 9, 2) - 0.5) * 0.4);
      const bound = Math.abs(((yy + 0.55) / -1.3) % 1) < 0.06 ? 0.55 : 0;                                 // the scour line between sets
      return base.lerp(L.lam, Math.max(lam * 0.55, bound)); }
    if (yy > -5.1) return L.duneD.clone().lerp(L.damp, smoothstepJS(-4.4, -4.85, yy));                      // capillary fringe: damp
    if (yy > -5.35) return L.gyp.clone().lerp(L.damp, nz(t, yy, 30, 2) * 0.35);                              // gypsum crust
    if (yy > -6.9) { const st = Math.pow(Math.abs(Math.sin(yy * 7 + nz(t, yy, 6, 2) * 3)), 18);              // sabkha with salt laminae
      return L.sab.clone().multiplyScalar(0.92 + nz(t, yy, 14, 2) * 0.16).lerp(L.salt, st * 0.6); }
    const bed = Math.floor((yy + 6.9) / -0.85 + nz(t, 0, 1.5, 2) * 0.6), k = (bed * 0.618) % 1;            // bedded sandstone
    const c = L.rock.clone().lerp(bed % 3 === 1 ? L.rockL : L.rockD, k).lerp(L.deep, smoothstepJS(-9, -22, yy) * 0.75);
    const parting = Math.abs(((yy + 6.9) / -0.85 + nz(t, 0, 1.5, 2) * 0.6) % 1) < 0.07;
    return c.multiplyScalar((parting ? 0.78 : 1) * (0.9 + nz(t, yy, 18, 2) * 0.2)); };
  let perim = 0, along = 0;
  for (let ri = 0; ri < R; ri++) { const [y, s] = ring[ri]; along = 0;
    for (let i = 0; i <= NS; i++) { const t = (i / NS) * TAU, deep = y < -8;
      if (i > 0) along += rimR(t, sh) * TAU / NS;
      // below the soil the rock breaks back in ledges: a stepped profile plus chunky, angle-periodic roughness
      const step = deep ? Math.floor(-y / 1.8) : 0, jag = deep ? (nz(t, step * 1.7, 5, 3) - 0.5) * 3.2 * (0.4 + s) + (nz(t, y, 13, 2) - 0.5) * 1.1 : 0;
      const sr = deep ? Math.max(0, s - (nz(t, step, 3, 2) - 0.35) * 0.06) : s;
      const r = Math.max(0, rimR(t, sh) * sr + jag * Math.min(1, sr * 4)), x = Math.cos(t) * r, z = Math.sin(t) * r;
      sp.push(x, y + (deep && y > -25.9 ? (nz(t, y, 4, 2) - 0.5) * 0.9 : 0), z);
      const c = layer(y, t, along); sc.push(c.r, c.g, c.b);
      if (ri === 0 && i > 0) perim += rimR(t, sh) * TAU / NS; su.push(i / NS * 64, -y / 5); } }
  for (let ri = 0; ri < R - 1; ri++) for (let i = 0; i < NS; i++) { const a = ri * (NS + 1) + i, b = a + 1, c = a + NS + 1, d = c + 1; si.push(a, b, c, b, d, c); }   // wound to face outward (it faced in before, so the far wall showed through)
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute("color", new THREE.Float32BufferAttribute(sc, 3));
  sg.setAttribute("uv", new THREE.Float32BufferAttribute(su, 2)); sg.setIndex(si); sg.computeVertexNormals();
  for (let ri = 0; ri < R; ri++) { const a = ri * (NS + 1), b = a + NS, n = sg.attributes.normal;            // average the seam so lighting is continuous
    const x = (n.getX(a) + n.getX(b)) / 2, y = (n.getY(a) + n.getY(b)) / 2, z = (n.getZ(a) + n.getZ(b)) / 2, l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
  const side = new THREE.Mesh(sg, mats.earth); side.castShadow = true; side.receiveShadow = false;
  return [top, side];
}
function smoothstepJS(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// a date palm: a ringed trunk and a crown of 24–30 fronds, each with two rows of leaflets set in a shallow V
function palmGeometry(seed, height, lite = false) {
  const r = rng(seed), lean = (r() - 0.5) * 0.5;
  const trunk = new THREE.CylinderGeometry(0.3, 0.42, height, 14, 20, true); trunk.translate(0, height / 2, 0);
  const p = trunk.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = y / height; p.setX(i, p.getX(i) + lean * t * t); }
  trunk.computeVertexNormals();
  const top = new THREE.Vector3(lean, height, 0), pos = [], nor = [], colr = [];
  const tri = (a, b, c, k) => { const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    for (const v of [a, b, c]) { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); colr.push(k.r, k.g, k.b); } };
  const nF = lite ? 15 + Math.floor(r() * 4) : 24 + Math.floor(r() * 7), up = new THREE.Vector3(0, 1, 0);
  for (let f = 0; f < nF; f++) {
    const frac = f / nF, az = f * 2.39996 + r() * 0.3, elev = lerp(1.15, -0.45, Math.pow(frac, 0.85)) + (r() - 0.5) * 0.2, L = (2.8 + r() * 1.2) * (frac < 0.12 ? 0.75 : 1);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)), droop = L * (0.22 + frac * 0.35);
    const at = (t) => top.clone().addScaledVector(dir, t * L).add(new THREE.Vector3(0, -t * t * droop, 0));
    const base = col(0x55683d).lerp(col(0x7f8a55), frac * 0.6).lerp(col(0x6a8a3e), frac < 0.15 ? 0.6 : 0), spineC = col(0x9a8d58);
    const S = lite ? 5 : 12; for (let s = 0; s < S; s++) { const a = at(s / S), b = at((s + 1) / S), side = new THREE.Vector3().subVectors(b, a).cross(up).normalize().multiplyScalar(0.035 * (1 - s / S) + 0.01);
      tri(a.clone().add(side), a.clone().sub(side), b, spineC); }
    const nL = lite ? 12 : 32; for (let sideSign = -1; sideSign <= 1; sideSign += 2) for (let k = 0; k < nL; k++) {
      const t = 0.16 + (k / nL) * 0.82, P = at(t), T = new THREE.Vector3().subVectors(at(Math.min(1, t + 0.02)), P).normalize();
      const lat = new THREE.Vector3().crossVectors(T, up).normalize().multiplyScalar(sideSign);
      const ld = lat.clone().multiplyScalar(0.8).addScaledVector(up, 0.42).addScaledVector(T, 0.5).normalize(), ll = (0.62 * Math.sin(Math.PI * (t * 0.85 + 0.08)) + 0.12) * (0.85 + r() * 0.3);
      const w = T.clone().multiplyScalar(lite ? 0.12 : 0.05), tip = P.clone().addScaledVector(ld, ll).add(new THREE.Vector3(0, -ll * ll * 0.12, 0));
      const k2 = base.clone().multiplyScalar(0.88 + r() * 0.2).lerp(col(0xa89c62), Math.max(0, t - 0.85) * 2.5 * frac);
      tri(P.clone().sub(w), P.clone().add(w), tip, k2); }
  }
  // a fibrous collar where the fronds meet the trunk
  const collar = new THREE.SphereGeometry(0.55, 10, 8); collar.scale(1, 0.75, 1); collar.translate(top.x, top.y - 0.15, top.z);
  const crown = new THREE.BufferGeometry(); crown.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); crown.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  crown.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
  const crownAll = mergeGeometries([prep(crown), prep(collar, 0x7d6a4c)], false);
  return { trunk: prep(trunk, 0xffffff), crown: crownAll, top };
}
function papayaGeometry(seed) { const r = rng(seed), H = 2.3 + r() * 1.1, b = new Bucket(), leaves = [];
  b.add(new THREE.CylinderGeometry(0.07, 0.13, H, 9, 6), 0x8f8f73, M(0, H / 2, 0));
  const nF = 6 + Math.floor(r() * 5); for (let k = 0; k < nF; k++) { const a = r() * TAU; const s = new THREE.SphereGeometry(0.11, 8, 6); s.scale(1, 1.6, 1);
    b.add(s, r() > 0.7 ? 0xd9a338 : 0x6f9a3a, M(Math.cos(a) * 0.15, H - 0.45 - r() * 0.4, Math.sin(a) * 0.15)); }
  const nL = 11 + Math.floor(r() * 4); for (let k = 0; k < nL; k++) { const a = k * 2.39996, el = lerp(0.9, -0.35, k / nL), L = 0.9 + r() * 0.3;
    const d = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)), s = new THREE.Vector3(0, H, 0), e = s.clone().addScaledVector(d, L);
    b.add(rod(s, e, 0.018, 5), 0x9aa36a); const leaf = new THREE.PlaneGeometry(1.0, 1.0); leaf.rotateX(-Math.PI / 2);
    leaves.push(prep(leaf, 0xffffff, M(e.x + d.x * 0.35, e.y + 0.03, e.z + d.z * 0.35, -a + Math.PI / 2, 1, 1, 1, -0.25 - el * 0.3))); }
  return { wood: mergeGeometries(b.g, false), leaves: mergeGeometries(leaves, false) }; }
// a foliage clump: crossed leaf cards in an ellipsoid (trees, hedges, shrubs)
function foliage(seed, rx, ry, rz, cards, cy = 0, size = 1) { const r = rng(seed), g = [];
  for (let k = 0; k < cards; k++) { const u = r() * TAU, v = Math.acos(2 * r() - 1), rr = Math.cbrt(r());
    const x = Math.sin(v) * Math.cos(u) * rx * rr, y = Math.cos(v) * ry * rr + cy, z = Math.sin(v) * Math.sin(u) * rz * rr, s = (0.9 + r() * 0.9) * size;
    const p = new THREE.PlaneGeometry(s, s); const shade = 0.75 + 0.35 * ((y - cy) / ry + 1) / 2; g.push(prep(p, new THREE.Color(shade, shade, shade), M(x, y, z, r() * TAU, 1, 1, 1, r() * TAU, r() * TAU))); }
  return mergeGeometries(g, false); }
// ---------- mount ----------
export async function mount(container, opts = {}) {
  // the farm is built in steps, handing the page back between them, so a scroll or the panels' first paint never waits for the whole build
  const breath = () => (globalThis.scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r, 0)));
  const reduced = !!opts.reduced, coarse = matchMedia("(pointer: coarse)").matches, lite = !!opts.lite;
  const dprTop = Math.min(devicePixelRatio, coarse ? 1.75 : 2);
  const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: "high-performance" });
  await renderer.init();
  renderer.setPixelRatio(lite ? 1 : dprTop);
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute("aria-hidden", "true");

  const scene = new THREE.Scene();
  // a pale studio sky behind the island: warm at the bottom, a cooler haze at the top, softly vignetted
  // No scene background: the scene is drawn over a clear (transparent) frame and laid over the studio cream after tone mapping
  // (see the pipeline below), so the backdrop is exactly the page's own colour and not the grey that AgX makes of white.
  renderer.setClearColor(0x000000, 0);

  await breath();
  // sky light: a generated desert sky (blue-white zenith, hazy horizon, bright sun glow) for reflections and fill
  const pmrem = new THREE.PMREMGenerator(renderer), skyScene = new THREE.Scene();
  const sunDir = new THREE.Vector3(-0.55, 0.72, 0.42).normalize();
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  const sd = uniform(sunDir), dirN = positionLocal.normalize();
  skyMat.colorNode = mix(color(0xd9cdb6), mix(color(0xe8eef2), color(0x8fb2d4), smoothstep(0.0, 0.7, dirN.y)), smoothstep(-0.15, 0.08, dirN.y))
    .add(color(0xfff1d6).mul(dirN.dot(sd).max(0).pow(64).mul(6)));
  skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat));
  scene.environment = pmrem.fromScene(skyScene, 0.02).texture; scene.environmentIntensity = 0.42;

  const sun = new THREE.DirectionalLight(0xffe8c8, 4.4); sun.position.copy(sunDir).multiplyScalar(160); sun.castShadow = true; sun.target.position.set(-14, 0, -26); sun.position.add(sun.target.position);
  const sh = sun.shadow; const smap = lite ? 1024 : coarse ? 2048 : 4096; sh.mapSize.set(smap, smap); Object.assign(sh.camera, { left: -112, right: 112, top: 100, bottom: -100, near: 20, far: 420 });
  sh.bias = -0.0003; sh.normalBias = 0.04; sh.radius = 3; scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xd6e4f0, 0xcdb58e, 0.28));

  await breath();
  // ---------- materials ----------
  // each texture is painted in its own step (they are drawn pixel by pixel), with the page handed back between them
  const sand = sandMaps(); await breath(); const rock = rockMaps(); await breath(); const trunkT = trunkMaps(); await breath(); const pav = paverMaps(); await breath();
  const tiles = roofTileMaps(); await breath(); const corr = corrugatedNormal(); await breath(); const stuccoT = stuccoMap(); await breath(); const blockT = blockMap(); await breath();
  const chainT = chainLinkMap(); await breath(); const polyT = polyMap(); await breath(); const padT = padMap(); await breath(); const leafTreeT = leafCard(95, 34, 30, 170, 12); await breath();
  const leafHedgeT = leafCard(110, 30, 24, 300, 11); await breath(); const leafCitrusT = leafCard(120, 45, 24, 180, 10); await breath(); const grassT = grassCard(); await breath(); const papayaT = papayaLeafMap(); await breath();
  sand.map.repeat.set(1 / 9, 1 / 9); sand.normal.repeat.set(1 / 9, 1 / 9);
  const std = (o) => new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, ...o });
  const mats = {
    ground: std({ map: sand.map, normalMap: sand.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.96 }),
    earth: std({ normalMap: rock.normal, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 1 }),
    trunk: std({ map: trunkT.map, normalMap: trunkT.normal, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.95 }),
    paint: std({}), plastic: std({ roughness: 0.45 }), metal: std({ metalness: 0.75, roughness: 0.38 }),
    stucco: std({ map: stuccoT, roughness: 0.93 }),
    pavers: std({ map: pav.map, normalMap: pav.normal, roughness: 0.9 }),
    tiles: std({ map: tiles.map, normalMap: tiles.normal, roughness: 0.75, side: THREE.DoubleSide }),
    corr: std({ normalMap: corr, normalScale: new THREE.Vector2(1.2, 1.2), metalness: 0.65, roughness: 0.4, side: THREE.DoubleSide }),
    block: std({ map: blockT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 }),
    chain: std({ map: chainT, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.45 }),
    poly: new THREE.MeshStandardNodeMaterial({ map: polyT, color: 0xffffff, transparent: true, opacity: 0.58, roughness: 0.3, side: THREE.DoubleSide, depthWrite: false }),
    pad: std({ map: padT, roughness: 1 }),
    glass: new THREE.MeshStandardNodeMaterial({ color: 0x2a3438, roughness: 0.08, metalness: 0.2 }),
    water: new THREE.MeshStandardNodeMaterial({ color: 0x3e6d69, roughness: 0.04, metalness: 0.1, envMapIntensity: 1.6 }),
    leafTree: std({ map: leafTreeT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }),
    leafHedge: std({ map: leafHedgeT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }),
    leafCitrus: std({ map: leafCitrusT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55 }),
    grass: std({ map: grassT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }),
    papayaLeaf: std({ map: papayaT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 }),
    crown: std({ side: THREE.DoubleSide, roughness: 0.78 }),
    light: new THREE.MeshBasicNodeMaterial({ vertexColors: true }),
  };
  await breath();
  // wind: palm fronds and leaves sway a little more the farther they are from the trunk; each plant in its own rhythm
  const windK = uniform(reduced ? 0.25 : 1);
  // (positionGeometry is the plant's own shape, before it is placed on the farm; positionLocal is already placed)
  const sway = (centerY, amp) => { const ph = hash(instanceIndex).mul(TAU), d = positionGeometry.sub(vec3(0, centerY, 0)), dist = length(d.xz);
    const gust = sin(time.mul(1.1).add(ph)).mul(0.6).add(sin(time.mul(2.3).add(ph.mul(1.7))).mul(0.25));
    const flutter = sin(time.mul(7).add(positionGeometry.x.mul(4)).add(positionGeometry.z.mul(3))).mul(0.03);
    return positionLocal.add(vec3(gust.mul(amp), flutter.mul(dist), cos(time.mul(0.9).add(ph)).mul(amp * 0.6)).mul(dist.mul(dist).mul(0.05)).mul(windK)); };

  const world = new THREE.Group(); scene.add(world);
  const isl = new THREE.Group(); world.add(isl);
  islandBody(mats).forEach((m) => isl.add(m)); await breath();
  islandBody(mats, PLOT).forEach((m) => { m.position.set(PLOT.cx, -0.06, PLOT.cz); isl.add(m); });   // a hair lower: where the two overlap, the main farm's sand shows
  await breath();
  const add = (m) => { if (m) isl.add(m); return m; };
  const R = rng(20261223);
  const B = { paint: new Bucket(), plastic: new Bucket(), metal: new Bucket(), stucco: new Bucket(), pavers: new Bucket(), tiles: new Bucket(), corr: new Bucket(), block: new Bucket(),
    chain: new Bucket(), poly: new Bucket(), pad: new Bucket(), glass: new Bucket(), light: new Bucket(), grass: new Bucket() };

  // ---- paths: interlocking pavers from the gate up the middle, and a spine road across ----
  const gateX = 8, gateZ = rimR(Math.atan2(RZ, gateX)) * Math.sin(Math.atan2(RZ, gateX)) - 1.6;
  const pave = (x0, z0, x1, z1, y = 0) => { const w = x1 - x0, d = z1 - z0, g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2, uv.getY(i) * d / 2); B.pavers.add(g, 0xffffff, M((x0 + x1) / 2, 0.035 + y, (z0 + z1) / 2));
    for (const [a, b2] of w > d ? [[z0, 0], [z1, 0]] : [[x0, 1], [x1, 1]]) b2 ? B.paint.box(0.18, 0.12, d, a, y, (z0 + z1) / 2, 0xbdb6a6) : B.paint.box(w, 0.12, 0.18, (x0 + x1) / 2, y, a, 0xbdb6a6); };
  pave(gateX - 2.2, -3.2, gateX + 2.2, gateZ); pave(-42, -3.2, 46, 0.2);
  // the walk to the palm plot: from the road, up past the grove, through a gate in the back fence, down the plot and across it
  const walkX = -40; pave(walkX - 2, -43.2, walkX + 2, -3.2); pave(walkX - 2, PLOT.cz - PLOT.rz + 3.5, walkX + 2, -43.2, -0.06);
  pave(PLOT.cx - PLOT.rx + 4, PLOT.cz - 1.8, PLOT.cx + PLOT.rx - 6, PLOT.cz + 1.8, -0.06);
  const onWalk = (x, z) => (Math.abs(x - walkX) < 3.2 && z < -2) || (Math.abs(z - PLOT.cz) < 3.4 && z < -46);

  // ---- perimeter: chain-link on galvanised posts, a double gate ----
  const fenceN = 260, fence = []; for (let i = 0; i <= fenceN; i++) fence.push(rimPoint((i / fenceN) * TAU, 1.4));
  const gate = new THREE.Vector3(gateX, 0, gateZ + 0.2);
  let run = 0; const meshPos = [], meshUv = [];
  for (let i = 0; i < fenceN; i++) { const a = fence[i], b2 = fence[i + 1], mid = a.clone().add(b2).multiplyScalar(0.5); const segL = a.distanceTo(b2);
    if ((Math.abs(mid.x - gate.x) < 3 && mid.z > 0) || (Math.abs(mid.x - walkX) < 2.6 && mid.z < 0)) { run += segL; continue; }
    for (const [p, q, y0, y1] of [[a, b2, 0, 1.9]]) { meshPos.push(p.x, y0, p.z, q.x, y0, q.z, q.x, y1, q.z, p.x, y0, p.z, q.x, y1, q.z, p.x, y1, p.z);
      const u0 = run / 1.2, u1 = (run + segL) / 1.2; meshUv.push(u0, 0, u1, 0, u1, 1.6, u0, 0, u1, 1.6, u0, 1.6); }
    if (i % 2 === 0) B.metal.add(new THREE.CylinderGeometry(0.035, 0.035, 2.0, 6), 0xb8bec2, M(a.x, 1.0, a.z));
    B.metal.add(rod(new THREE.Vector3(a.x, 1.95, a.z), new THREE.Vector3(b2.x, 1.95, b2.z), 0.025, 5), 0xb8bec2); run += segL; }
  const fg = new THREE.BufferGeometry(); fg.setAttribute("position", new THREE.Float32BufferAttribute(meshPos, 3)); fg.setAttribute("uv", new THREE.Float32BufferAttribute(meshUv, 2)); fg.computeVertexNormals();
  B.chain.add(fg, 0xffffff);
  { const g2 = fence.filter((q) => q.z < 0).sort((a, b) => Math.abs(a.x - walkX) - Math.abs(b.x - walkX))[0];      // the back gate, standing open
    for (const sx of [-1, 1]) { B.metal.cyl(0.08, 0.08, 2.3, walkX + sx * 2.4, 0, g2.z, 0x9ea4a8); B.metal.add(new THREE.BoxGeometry(2.1, 1.7, 0.05), 0x5d6a64, M(walkX + sx * 2.95, 1.0, g2.z + 0.95, -sx * 1.2)); } }
  for (const sx of [-1, 1]) { B.metal.cyl(0.09, 0.09, 2.4, gate.x + sx * 2.6, 0, gate.z, 0x9ea4a8);
    const leaf = new THREE.BoxGeometry(2.4, 1.8, 0.05); B.metal.add(leaf, 0x5d6a64, M(gate.x + sx * 2.9, 1.05, gate.z - 1.0, sx * 1.1)); }

  // ---- date palms: the grove in basins with drip rings, an avenue along the drive, a few by the house ----
  const palmVar = [palmGeometry(11, 6.2), palmGeometry(23, 7.4), palmGeometry(37, 5.4), palmGeometry(51, 8.2)];
  const palmSpots = [];
  for (let x = -52; x <= -6; x += 6) for (let z = -37; z <= -12; z += 6) if (inside(x, z, 5) && !onWalk(x, z)) palmSpots.push([x + (R() - 0.5) * 0.8, z + (R() - 0.5) * 0.8, "grove"]);
  for (let z = 7; z <= gateZ - 4; z += 6.5) { palmSpots.push([gateX - 4.2, z, "avenue"]); palmSpots.push([gateX + 4.2, z + 3.2, "avenue"]); }
  [[-30, -6], [-4, 6.5], [33, -9.5], [-28, 4]].forEach(([x, z]) => palmSpots.push([x, z, "house"]));
  await breath();
  // the palm plot behind: dense rows (5.5 m apart), lighter crowns so a phone keeps up; each palm counted (see api.counts)
  const plotVar = [palmGeometry(61, 6.6, true), palmGeometry(73, 7.6, true), palmGeometry(89, 5.8, true), palmGeometry(97, 8.4, true)], plotSpots = [];
  for (let x = PLOT.cx - PLOT.rx; x <= PLOT.cx + PLOT.rx; x += 5.5) for (let z = PLOT.cz - PLOT.rz; z <= PLOT.cz + PLOT.rz; z += 5.5)
    if (inside(x, z, 4, PLOT) && !inside(x, z, -3) && !onWalk(x, z)) plotSpots.push([x + (R() - 0.5) * 0.6, z + (R() - 0.5) * 0.6, "plot"]);
  const palmMats = palmVar.map((v) => { const m = mats.crown.clone(); m.positionNode = sway(v.top.y, 0.08); return m; });
  const byVar = palmVar.map(() => []); palmSpots.forEach((p, i) => byVar[i % 4].push(p));
  const basinG = new THREE.TorusGeometry(1.15, 0.16, 6, 22); basinG.rotateX(Math.PI / 2); basinG.scale(1, 0.4, 1);
  const wetG = new THREE.CircleGeometry(1.05, 22); wetG.rotateX(-Math.PI / 2);
  const allPalms = palmSpots.concat(plotSpots);
  const basins = new THREE.InstancedMesh(basinG, mats.paint, allPalms.length), wets = new THREE.InstancedMesh(wetG, mats.paint, allPalms.length);
  basins.receiveShadow = wets.receiveShadow = true;
  allPalms.forEach(([x, z], i) => { basins.setMatrixAt(i, M(x, 0.04, z)); wets.setMatrixAt(i, M(x, 0.012, z)); basins.setColorAt(i, col(0xd2bf9c)); wets.setColorAt(i, col(0xb59c76)); });
  add(basins); add(wets);
  byVar.forEach((spots, v) => { const n = spots.length, tm = new THREE.InstancedMesh(palmVar[v].trunk, mats.trunk, n), cm = new THREE.InstancedMesh(palmVar[v].crown, palmMats[v], n);
    spots.forEach(([x, z], i) => { const m = M(x, 0, z, R() * TAU, 1, 0.92 + R() * 0.2, 1); tm.setMatrixAt(i, m); cm.setMatrixAt(i, m); });
    for (const m of [tm, cm]) { m.castShadow = m.receiveShadow = true; add(m); } });
  const plotMats = plotVar.map((v) => { const m = mats.crown.clone(); m.positionNode = sway(v.top.y, 0.08); return m; });
  plotVar.forEach((pv, v) => { const spots = plotSpots.filter((_, i) => i % 4 === v), n = spots.length, tm = new THREE.InstancedMesh(pv.trunk, mats.trunk, n), cm = new THREE.InstancedMesh(pv.crown, plotMats[v], n);
    spots.forEach(([x, z], i) => { const m = M(x, -0.06, z, R() * TAU, 1, 0.9 + R() * 0.25, 1); tm.setMatrixAt(i, m); cm.setMatrixAt(i, m); });
    for (const m of [tm, cm]) { m.castShadow = true; m.receiveShadow = true; add(m); } });
  { const rows = new Map(); plotSpots.forEach(([x, z]) => { const k = Math.round(z / 5.5) * 2 + (x < walkX ? 0 : 1); (rows.get(k) || rows.set(k, []).get(k)).push(x); });
    for (const [k, xs] of rows) { if (xs.length < 2) continue; const a = Math.min(...xs), b2 = Math.max(...xs); B.paint.add(new THREE.BoxGeometry(b2 - a, 0.025, 0.035), 0x1d1d1d, M((a + b2) / 2, -0.04, Math.floor(k / 2) * 5.5 + 1.25)); } }
  { const N = 220; let prev = null;                      // the plot's own chain-link, round its outer edge (not across the main farm)
    for (let i = 0; i <= N; i++) { const t = (i / N) * TAU, r = rimR(t, PLOT) - 1.4, q = new THREE.Vector3(PLOT.cx + Math.cos(t) * r, 0, PLOT.cz + Math.sin(t) * r);
      if (prev && !inside(q.x, q.z, -0.5) && !inside(prev.x, prev.z, -0.5)) { const d = q.distanceTo(prev), g = new THREE.PlaneGeometry(d, 1.9); const uv = g.attributes.uv; for (let u = 0; u < uv.count; u++) uv.setXY(u, uv.getX(u) * d / 1.2, uv.getY(u) * 1.6);
        B.chain.add(g, 0xffffff, M((q.x + prev.x) / 2, 0.95 - 0.06, (q.z + prev.z) / 2, -Math.atan2(q.z - prev.z, q.x - prev.x)));
        B.paint.add(new THREE.BoxGeometry(d + 0.05, 0.22, 0.3), 0xcfc6b4, M((q.x + prev.x) / 2, 0.05, (q.z + prev.z) / 2, -Math.atan2(q.z - prev.z, q.x - prev.x)));   // a low concrete kerb: the plot's border
        if (i % 2 === 0) B.metal.add(new THREE.CylinderGeometry(0.035, 0.035, 2.0, 6), 0xb8bec2, M(q.x, 0.94, q.z)); }
      prev = q; } }
  await breath();
  // drip lines: black tubes along each grove row, as in the footage
  for (let z = -37; z <= -12; z += 6) { const xs = palmSpots.filter((p) => p[2] === "grove" && Math.abs(p[1] - z) < 1).map((p) => p[0]); if (xs.length < 2) continue;
    const a = Math.min(...xs), b2 = Math.max(...xs); B.paint.add(new THREE.BoxGeometry(b2 - a, 0.025, 0.035), 0x1d1d1d, M((a + b2) / 2, 0.02, z + 1.25)); }

  // ---- vegetables in the open field: staked tomatoes, bell peppers, aubergines, on dark beds with a drip line each ----
  const VEG = [["tomato", 5], ["pepper", 4], ["aubergine", 3]], vegCount = {};
  { const leafM = mats.leafCitrus.clone(); leafM.positionNode = sway(0, 0.04);
    const fruitM = new THREE.MeshPhysicalNodeMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 });
    const plant = { tomato: { leaf: foliage(201, 0.26, 0.42, 0.26, 20, 0.62, 0.32), fruit: [0xc8321e, 0xd94a22, 0xb02a18, 0x7f9a36], fr: [0.05, 0.05, 0.05], n: 9, y: [0.3, 0.95], stake: 1.25 },
      pepper: { leaf: foliage(202, 0.3, 0.26, 0.3, 18, 0.34, 0.3), fruit: [0xc4221c, 0xe8b21f, 0x3f7a2c, 0xd8541c], fr: [0.05, 0.065, 0.05], n: 7, y: [0.18, 0.5], stake: 0 },
      aubergine: { leaf: foliage(203, 0.34, 0.32, 0.34, 18, 0.42, 0.36), fruit: [0x3a1a3f, 0x2e1534, 0x45204a], fr: [0.04, 0.11, 0.04], n: 5, y: [0.12, 0.42], stake: 0 } };
    let row = 0;
    for (const [kind, nRows] of VEG) { const P = plant[kind], spots = [];
      for (let k = 0; k < nRows; k++, row++) { const x = -52.4 + row * 1.15, zs = [];
        for (let z = 10; z <= 33.5; z += 0.6) if (inside(x, z, 3)) { spots.push([x + (R() - 0.5) * 0.08, z]); zs.push(z); }
        if (zs.length > 1) { const z0 = Math.min(...zs) - 0.4, z1 = Math.max(...zs) + 0.4;
          B.paint.add(new THREE.BoxGeometry(0.72, 0.1, z1 - z0), 0x7a5f45, M(x, 0, (z0 + z1) / 2)); B.paint.add(new THREE.BoxGeometry(0.03, 0.03, z1 - z0), 0x1b1b1b, M(x + 0.12, 0.11, (z0 + z1) / 2)); } }
      vegCount[kind] = spots.length;
      const fr = new Bucket(), rr = rng(kind.length * 31); for (let f = 0; f < P.n; f++) { const a = rr() * TAU, h = lerp(P.y[0], P.y[1], rr()), rad = 0.12 + rr() * 0.14;
        const g = new THREE.SphereGeometry(1, 10, 8); g.scale(...P.fr); fr.add(g, P.fruit[f % P.fruit.length], M(Math.cos(a) * rad, h, Math.sin(a) * rad, 0, 1, 1, 1, (rr() - 0.5) * 0.5)); }
      const fruitG = mergeGeometries(fr.g, false), lm = new THREE.InstancedMesh(P.leaf, leafM, spots.length), fm = new THREE.InstancedMesh(fruitG, fruitM, spots.length);
      const sm = P.stake ? new THREE.InstancedMesh(new THREE.CylinderGeometry(0.015, 0.015, P.stake, 5).translate(0, P.stake / 2, 0), mats.trunk, spots.length) : null;
      spots.forEach(([x, z], i) => { const m = M(x, 0.1, z, R() * TAU, 0.9 + R() * 0.25, 0.85 + R() * 0.3, 0.9 + R() * 0.25); lm.setMatrixAt(i, m); fm.setMatrixAt(i, m); sm?.setMatrixAt(i, M(x + 0.06, 0.1, z)); });
      for (const m of [lm, fm, sm]) if (m) { m.castShadow = m.receiveShadow = true; add(m); } } }

  // ---- papaya: rows of slender trees with fruit under umbrella leaves ----
  const papVar = [papayaGeometry(3), papayaGeometry(8), papayaGeometry(14)], papSpots = [];
  for (let x = -16.5; x <= -2; x += 3.6) for (let z = 9; z <= 34; z += 3.1) if (inside(x, z, 4)) papSpots.push([x + (R() - 0.5) * 0.4, z + (R() - 0.5) * 0.4]);
  papVar.forEach((v, k) => { const sp = papSpots.filter((_, i) => i % 3 === k); const w = new THREE.InstancedMesh(v.wood, mats.paint, sp.length);
    const lm = mats.papayaLeaf.clone(); lm.positionNode = sway(2.6, 0.06); const l = new THREE.InstancedMesh(v.leaves, lm, sp.length);
    sp.forEach(([x, z], i) => { const m = M(x, 0, z, R() * TAU); w.setMatrixAt(i, m); l.setMatrixAt(i, m); }); for (const m of [w, l]) { m.castShadow = m.receiveShadow = true; add(m); } });
  for (let x = -16.5; x <= -2; x += 3.6) B.paint.add(new THREE.BoxGeometry(0.035, 0.025, 26), 0x1d1d1d, M(x + 0.5, 0.02, 21.5));

  // ---- fodder: a bright field of Rhodes grass ----
  const fod = { x0: -37, x1: -22, z0: 8, z1: 35 }, fodSpots = [];
  for (let k = 0; k < 3800; k++) { const x = lerp(fod.x0, fod.x1, R()), z = lerp(fod.z0, fod.z1, R()); if (inside(x, z, 3)) fodSpots.push([x, z]); }
  const bedG = new THREE.PlaneGeometry(fod.x1 - fod.x0, fod.z1 - fod.z0, 30, 27); bedG.rotateX(-Math.PI / 2);
  const bp = bedG.attributes.position; for (let i = 0; i < bp.count; i++) { const x = bp.getX(i) + (fod.x0 + fod.x1) / 2, z = bp.getZ(i) + (fod.z0 + fod.z1) / 2; if (!inside(x, z, 2.2)) bp.setY(i, -0.5); }
  B.paint.add(bedG, 0x5f7f32, M((fod.x0 + fod.x1) / 2, 0.03, (fod.z0 + fod.z1) / 2));
  const tuft = mergeGeometries([0, 1, 2].map((k) => { const p = new THREE.PlaneGeometry(0.9, 0.55); p.translate(0, 0.27, 0); return prep(p, 0xffffff, M(0, 0, 0, k * Math.PI / 3)); }), false);
  const gm = mats.grass.clone(); gm.positionNode = sway(0, 0.5);
  const grass = new THREE.InstancedMesh(tuft, gm, fodSpots.length); fodSpots.forEach(([x, z], i) => grass.setMatrixAt(i, M(x, 0, z, R() * TAU, 0.8 + R() * 0.6, 0.7 + R() * 0.7, 1)));
  grass.receiveShadow = true; add(grass);
  for (let x = fod.x0 + 4; x < fod.x1; x += 8) for (let z = fod.z0 + 4; z < fod.z1; z += 8) if (inside(x, z, 4)) B.metal.cyl(0.03, 0.03, 0.8, x, 0, z, 0x6d7276);   // sprinkler risers

  // ---- greenhouses: three twin-arch polycarbonate houses, fans in the north wall, a wet pad in the south ----
  const fans = [], gh = {};
  function greenhouse(x0, z0, len, crop) { const span = 6, spans = 2, W = span * spans, wall = 3.2, arch = 1.9;
    const shell = [], arcPts = (sx) => { const p = []; for (let k = 0; k <= 16; k++) { const u = k / 16; p.push([sx + u * span, wall + arch * Math.sin(Math.PI * u)]); } return p; };
    for (let s = 0; s < spans; s++) { const pts = arcPts(x0 + s * span); const g = new THREE.BufferGeometry(), P = [], U = [];
      for (let k = 0; k < 16; k++) { const [ax, ay] = pts[k], [bx, by] = pts[k + 1]; P.push(ax, ay, z0, bx, by, z0, bx, by, z0 + len, ax, ay, z0, bx, by, z0 + len, ax, ay, z0 + len);
        U.push(k / 2, 0, (k + 1) / 2, 0, (k + 1) / 2, len / 2, k / 2, 0, (k + 1) / 2, len / 2, k / 2, len / 2); }
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)); g.computeVertexNormals(); shell.push(prep(g, 0xffffff));
      for (const zz of [z0, z0 + len]) { const shape = new THREE.Shape(); shape.moveTo(pts[0][0], 0); pts.forEach(([px, py]) => shape.lineTo(px, py)); shape.lineTo(pts[16][0], 0);
        const eg = new THREE.ShapeGeometry(shape, 1); eg.translate(0, 0, zz); const euv = eg.attributes.uv; for (let i = 0; i < euv.count; i++) euv.setXY(i, euv.getX(i) / 2, euv.getY(i) / 2); shell.push(prep(eg, 0xffffff)); }
      for (let z = z0; z <= z0 + len + 0.01; z += 4) { const curve = new THREE.CatmullRomCurve3(pts.map(([px, py]) => new THREE.Vector3(px, py, z))); B.metal.add(new THREE.TubeGeometry(curve, 20, 0.045, 5), 0xc8cdd0); }
      // vegetables in three double rows a span, a plant every 0.5 m (432 a house); figs as 32 small trees, 2 rows a span
      if (crop === "Fig") { for (let r = 0; r < 2; r++) { const px = x0 + s * span + 1.8 + r * 2.4; for (let k = 0; k < 8; k++) { const z = z0 + 2 + k * 2.28;
          B.paint.cyl(0.05, 0.07, 0.9, px, 0, z, 0x7a6a55, 5); const p = new THREE.IcosahedronGeometry(0.7, 1); const pp = p.attributes.position;
          for (let i = 0; i < pp.count; i++) { const q = 1 + (h2(i, k * 7 + r) - 0.5) * 0.3; pp.setXYZ(i, pp.getX(i) * q, pp.getY(i) * q * 0.8, pp.getZ(i) * q); }
          B.paint.add(p, 0x5c7f36, M(px, 1.35, z, h2(r, k) * 3)); gh[crop] = (gh[crop] || 0) + 1; } } }
      else for (let r = 0; r < 3; r++) for (const off of [-0.25, 0.25]) { const px = x0 + s * span + 1.2 + r * 1.8 + off; for (let z = z0 + 1.2; z < z0 + len - 1; z += 0.5) {
        const p = new THREE.IcosahedronGeometry(0.26, 0); const pp = p.attributes.position; for (let i = 0; i < pp.count; i++) { const k = 1 + (h2(i, z * 10 | 0) - 0.5) * 0.35; pp.setXYZ(i, pp.getX(i) * k, pp.getY(i) * k * 2.4, pp.getZ(i) * k); }
        B.paint.add(p, crop === "Tomato" ? 0x4f7a2e : 0x5e8a34, M(px, 0.62, z, h2(r, z) * 3)); gh[crop] = (gh[crop] || 0) + 1; } } }
    for (const [sx, h] of [[x0, wall], [x0 + W, wall]]) { const g = new THREE.PlaneGeometry(len, h); g.rotateY(Math.PI / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 2, uv.getY(i) * h / 2); shell.push(prep(g, 0xffffff, M(sx, h / 2, z0 + len / 2))); }
    B.poly.g.push(...shell);
    for (let z = z0; z <= z0 + len + 0.01; z += 4) for (const sx of [x0, x0 + span, x0 + W]) B.metal.cyl(0.06, 0.06, wall, sx, 0, z, 0xc8cdd0, 8);
    B.metal.add(new THREE.BoxGeometry(0.25, 0.18, len), 0xb5bbbf, M(x0 + span, wall, z0 + len / 2));
    // three big fans in the north end wall
    for (let k = 0; k < 3; k++) { const fx = x0 + 2 + k * 4, fz = z0 - 0.06; B.paint.box(1.5, 1.5, 0.3, fx, 0.55, fz, 0x4a4f52); const grp = new THREE.Group(); grp.position.set(fx, 1.3, fz - 0.17);
      const bl = new Bucket(); for (let j = 0; j < 6; j++) bl.add(new THREE.BoxGeometry(0.14, 0.6, 0.02), 0xd8d4c8, M(Math.cos(j * TAU / 6) * 0.3, Math.sin(j * TAU / 6) * 0.3, 0, 0, 1, 1, 1, 0, j * TAU / 6 - Math.PI / 2));
      bl.add(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10), 0x777777, M(0, 0, 0, 0, 1, 1, 1, Math.PI / 2)); const fm = bl.mesh(mats.paint); grp.add(fm); isl.add(grp); fans.push(grp);
      for (let j = -3; j <= 3; j++) B.metal.add(new THREE.BoxGeometry(1.4, 0.03, 0.03), 0x9aa0a4, M(fx, 1.3 + j * 0.2, fz - 0.24)); }
    // the evaporative cooling pad and its water gutter in the south end wall
    const pg = new THREE.PlaneGeometry(W - 0.6, 1.8); const puv = pg.attributes.uv; for (let i = 0; i < puv.count; i++) puv.setXY(i, puv.getX(i) * (W - 0.6) / 2, puv.getY(i));
    B.pad.add(pg, 0xffffff, M(x0 + W / 2, 1.3, z0 + len + 0.05)); B.metal.add(new THREE.CylinderGeometry(0.08, 0.08, W - 0.4, 8), 0x8c9396, M(x0 + W / 2, 2.35, z0 + len + 0.12, 0, 1, 1, 1, 0, Math.PI / 2));
    B.paint.box(1.0, 2.1, 0.08, x0 + W - 1.2, 0, z0 + len + 0.07, 0x6e7a76); }
  [[12, "Cucumber"], [26, "Tomato"], [40, "Fig"]].forEach(([x, c]) => greenhouse(x, -33, 20, c));

  // ---- livestock: breeze-block pens under corrugated shade; troughs, hay, cows and goats ----
  function wall(x0, z0, x1, z1, h = 1.6) { const L = Math.hypot(x1 - x0, z1 - z0), g = new THREE.BoxGeometry(L, h, 0.2); const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * L / 2, uv.getY(i) * h / 1); B.block.add(g, 0xffffff, M((x0 + x1) / 2, h / 2, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0))); }
  function shade(x0, z0, x1, z1, h = 3.6) { for (let x = x0; x <= x1 + 0.01; x += 4) for (const z of [z0, z1]) B.metal.cyl(0.07, 0.07, z === z0 ? h + 0.4 : h, x, 0, z, 0x6f7477, 8);
    const g = new THREE.PlaneGeometry(x1 - x0 + 1, z1 - z0 + 1.2); g.rotateX(-Math.PI / 2 + 0.06); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (x1 - x0) / 1.2, uv.getY(i));
    B.corr.add(g, 0x7d878e, M((x0 + x1) / 2, h + 0.2, (z0 + z1) / 2)); }
  const pen = { x0: 14, z0: 10, x1: 38, z1: 33 }, gpen = { x0: 41, z0: 12, x1: 53, z1: 29 };
  const pg2 = new THREE.PlaneGeometry(pen.x1 - pen.x0, pen.z1 - pen.z0); pg2.rotateX(-Math.PI / 2); B.paint.add(pg2, 0xb59f7d, M((pen.x0 + pen.x1) / 2, 0.015, (pen.z0 + pen.z1) / 2));
  const gg2 = new THREE.PlaneGeometry(gpen.x1 - gpen.x0, gpen.z1 - gpen.z0); gg2.rotateX(-Math.PI / 2); B.paint.add(gg2, 0xbca886, M((gpen.x0 + gpen.x1) / 2, 0.015, (gpen.z0 + gpen.z1) / 2));
  wall(pen.x0, pen.z0, pen.x1, pen.z0); wall(pen.x1, pen.z0, pen.x1, pen.z1); wall(pen.x0, pen.z1, pen.x1, pen.z1); wall(pen.x0, pen.z0, pen.x0, pen.z0 + 8); wall(pen.x0, pen.z0 + 11, pen.x0, pen.z1);
  wall(gpen.x0, gpen.z0, gpen.x1, gpen.z0, 1.3); wall(gpen.x1, gpen.z0, gpen.x1, gpen.z1, 1.3); wall(gpen.x0, gpen.z1, gpen.x1, gpen.z1, 1.3); wall(gpen.x0, gpen.z0, gpen.x0, gpen.z1 - 4, 1.3);
  shade(pen.x0 + 1, pen.z0 + 0.5, pen.x1 - 1, pen.z0 + 9); shade(gpen.x0 + 0.8, gpen.z0 + 0.5, gpen.x1 - 0.8, gpen.z0 + 6, 2.8);
  for (const [x0, x1, z] of [[pen.x0 + 2, pen.x1 - 2, pen.z0 + 1.0], [gpen.x0 + 1, gpen.x1 - 1, gpen.z0 + 0.8]]) {   // green half-pipe troughs with feed
    const t = new THREE.CylinderGeometry(0.35, 0.35, x1 - x0, 14, 1, true, 0, Math.PI); B.plastic.add(t, 0x3f6b55, M((x0 + x1) / 2, 0.38, z, 0, 1, 1, 1, Math.PI, Math.PI / 2));
    B.paint.add(new THREE.BoxGeometry(x1 - x0 - 0.1, 0.06, 0.5), 0xb9a066, M((x0 + x1) / 2, 0.3, z)); }
  for (let k = 0; k < 9; k++) B.paint.add(new RoundedBoxGeometry(1.1, 0.5, 0.55, 2, 0.06), 0xcbb173, M(pen.x1 - 2 - (k % 3) * 1.15, 0.25 + Math.floor(k / 3) * 0.5, pen.z1 - 1.5, 0.02));
  await breath();
  // the animals (animals.js): one shaped cow and goat, drawn as many times as the farm has them, each copy with its own coat.
  // Counts come from the farm profile, so the pens show the herd the owner actually has.
  const N = { cows: 14, calves: 5, goats: 38, kids: 9, ...(opts.counts || {}) }, aOpts = { reduced };
  const spread = (k, x0, x1, z0, z1, gap, taken, face) => { const out = []; for (let t = 0; out.length < k && t < k * 400; t++) {
    const x = lerp(x0, x1, R()), z = lerp(z0, z1, R()); if (taken.some(([u, v, , , g]) => Math.hypot(u - x, v - z) < Math.max(g, gap))) continue;
    const q = [x, z, face ?? R() * TAU, 1, gap]; out.push(q); taken.push(q); } return out; };
  const cowTaken = [], goatTaken = [];
  const lieC = Math.min(4, Math.round(N.cows * 0.3)), atTrough = Math.min(5, N.cows - lieC);
  const trough = spread(atTrough, pen.x0 + 3, pen.x1 - 3, pen.z0 + 2.2, pen.z0 + 2.6, 2.3, cowTaken, Math.PI / 2).map((q) => (q[2] += (R() - 0.5) * 0.3, q));   // heads in the trough
  const lie = spread(lieC, pen.x0 + 3, pen.x1 - 3, pen.z0 + 4.5, pen.z0 + 8.5, 2.6, cowTaken);
  const stand = spread(N.cows - lieC - atTrough, pen.x0 + 2.5, pen.x1 - 2.5, pen.z0 + 9.5, pen.z1 - 2.5, 2.6, cowTaken);
  const calves = spread(N.calves, pen.x0 + 2.5, pen.x1 - 2.5, pen.z0 + 4, pen.z1 - 2.5, 1.7, cowTaken).map((q) => (q[3] = 0.6, q));
  add(herd(cowGeometry(), [...trough, ...stand, ...calves], COWS, COW_SIZE, { ...aOpts, graze: true }, R));
  add(herd(cowGeometry(true), lie, COWS.slice(3), COW_SIZE, aOpts, R));
  const goatsLie = Math.round(N.goats * 0.25), gTrough = Math.min(8, N.goats - goatsLie);
  const gT = spread(gTrough, gpen.x0 + 1.4, gpen.x1 - 1.4, gpen.z0 + 1.7, gpen.z0 + 2.0, 0.95, goatTaken, Math.PI / 2).map((q) => (q[2] += (R() - 0.5) * 0.4, q));
  const gL = spread(goatsLie, gpen.x0 + 1.2, gpen.x1 - 1.2, gpen.z0 + 2.8, gpen.z0 + 5.8, 1.0, goatTaken);
  const gS = spread(N.goats - goatsLie - gTrough, gpen.x0 + 1.2, gpen.x1 - 1.2, gpen.z0 + 3, gpen.z1 - 1.2, 1.0, goatTaken);
  const kids = spread(N.kids, gpen.x0 + 1.2, gpen.x1 - 1.2, gpen.z0 + 3, gpen.z1 - 1.2, 0.75, goatTaken).map((q) => (q[3] = 0.6, q));
  add(herd(goatGeometry(), [...gT, ...gS, ...kids], GOATS, GOAT_SIZE, { ...aOpts, graze: true }, R));
  add(herd(goatGeometry(true), gL, GOATS.slice(2), GOAT_SIZE, aOpts, R));
  // the farm cat and her kittens, by the house door
  add(herd(catGeometry(), [[-17.6, -2.9, 2.6, 1], [-18.4, -2.35, 0.4, 0.55], [-16.9, -2.2, 4.1, 0.5], [-17.95, -3.45, 1.2, 0.52]], CATS, CAT_SIZE, aOpts, R));

  // ---- water: the well and pump room, the RO unit under its shed, two poly tanks, a lined reservoir ----
  B.stucco.box(4.5, 3.0, 3.6, 15.3, 0, 3.6, 0xffffff); B.stucco.box(4.8, 0.25, 3.9, 15.3, 3.0, 3.6, 0xeee2c8); B.paint.box(1.0, 2.0, 0.06, 15.3, 0, 1.78, 0x3f5a4d);
  B.metal.cyl(0.2, 0.2, 0.8, 19.2, 0, 3.1, 0x6e6e66); B.metal.cyl(0.32, 0.32, 0.06, 19.2, 0.8, 3.1, 0x5f5f58);
  B.plastic.add(rod(new THREE.Vector3(19.2, 0.6, 3.1), new THREE.Vector3(17.55, 0.6, 3.1), 0.09), 0x8d949a); B.paint.add(new THREE.TorusGeometry(0.18, 0.03, 6, 14), 0xb3302a, M(18.3, 0.95, 3.1));
  const shed = { x0: 21, z0: 1.6, x1: 30, z1: 7.2 }; shade(shed.x0, shed.z0, shed.x1, shed.z1, 3.1); B.stucco.box(shed.x1 - shed.x0, 2.6, 0.25, (shed.x0 + shed.x1) / 2, 0, shed.z1, 0xffffff);
  B.metal.box(5.2, 0.08, 1.2, 25.5, 0.9, 5.4, 0x7d8286); for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) B.plastic.add(new THREE.CylinderGeometry(0.13, 0.13, 4.6, 14), 0xf1efe8, M(25.5, 1.25 + r * 0.32, 5.1 + c * 0.6, 0, 1, 1, 1, 0, Math.PI / 2));
  for (let k = 0; k < 6; k++) { B.plastic.cyl(0.15, 0.15, 0.85, 22.4 + k * 0.42, 0, 3.4, 0x2e6db3, 12); B.plastic.cyl(0.16, 0.16, 0.08, 22.4 + k * 0.42, 0.85, 3.4, 0xf2f2f2, 12); }
  B.paint.box(1.0, 1.3, 0.25, 28.6, 0.6, 6.9, 0xd8cfb8); for (let k = 0; k < 8; k++) B.light.add(new THREE.SphereGeometry(0.035, 6, 4), [0x2ee66b, 0xff4433, 0xffcc33][k % 3], M(28.3 + (k % 4) * 0.2, 1.4 + Math.floor(k / 4) * 0.3, 6.77));
  B.plastic.cyl(0.45, 0.45, 1.7, 29.2, 0, 3.0, 0x3f6b4e, 16); B.plastic.add(new THREE.SphereGeometry(0.45, 16, 8, 0, TAU, 0, Math.PI / 2), 0x3f6b4e, M(29.2, 1.7, 3.0));
  for (const tx of [32.4, 35.4]) { const prof = []; for (let k = 0; k <= 24; k++) { const y = (k / 24) * 2.8; prof.push(new THREE.Vector2(1.25 + (k % 4 === 0 ? 0.04 : 0), y)); }
    prof.push(new THREE.Vector2(1.1, 3.05), new THREE.Vector2(0.6, 3.25), new THREE.Vector2(0.35, 3.3), new THREE.Vector2(0.0, 3.32));
    B.plastic.add(new THREE.LatheGeometry(prof, 28), 0xf2efe6, M(tx, 0, 3.8)); B.plastic.cyl(0.3, 0.3, 0.12, tx, 3.3, 3.8, 0xe2ddd0); B.plastic.add(rod(new THREE.Vector3(tx, 0.25, 2.6), new THREE.Vector3(tx, 0.25, 0.6), 0.06), 0x8d949a); }
  const res = { x0: 38, z0: -10.5, x1: 52, z1: -3.6 }, rw = res.x1 - res.x0, rd = res.z1 - res.z0;
  B.paint.add(new RoundedBoxGeometry(rw + 1.6, 1.0, rd + 1.6, 3, 0.45), 0xcdb894, M((res.x0 + res.x1) / 2, 0.5, (res.z0 + res.z1) / 2));
  B.paint.add(new THREE.BoxGeometry(rw, 0.1, rd), 0x1c1f20, M((res.x0 + res.x1) / 2, 0.92, (res.z0 + res.z1) / 2));
  const wg = new THREE.PlaneGeometry(rw - 0.3, rd - 0.3); wg.rotateX(-Math.PI / 2); const water = new THREE.Mesh(wg, mats.water); water.position.set((res.x0 + res.x1) / 2, 0.98, (res.z0 + res.z1) / 2); water.receiveShadow = true; add(water);
  B.plastic.add(rod(new THREE.Vector3(36.6, 0.3, 1.6), new THREE.Vector3(res.x0 + 0.5, 0.9, res.z1 - 0.5), 0.08), 0x8d949a);

  // ---- the house, the workers' room, trees, hedges and a pickup ----
  function house(x0, z0, w, d, h) { B.stucco.box(w, h, d, x0 + w / 2, 0, z0 + d / 2, 0xffffff); B.paint.box(w + 0.1, 0.35, d + 0.1, x0 + w / 2, 0, z0 + d / 2, 0xb9a98a);
    const o = 0.45, g = new THREE.BufferGeometry(), x1 = x0 + w, z1 = z0 + d, ry = h + 2.0, rx0 = x0 + d / 2, rx1 = x1 - d / 2, zm = z0 + d / 2;
    const A = [x0 - o, h, z0 - o], Bv = [x1 + o, h, z0 - o], C = [x1 + o, h, z1 + o], D = [x0 - o, h, z1 + o], E = [rx0, ry, zm], F = [rx1, ry, zm], P = [], U = [];
    for (const [p, q, r] of [[A, Bv, F], [A, F, E], [C, D, E], [C, E, F], [Bv, C, F], [D, A, E]]) { P.push(...p, ...q, ...r); U.push(p[0] / 2, p[2] / 2 + p[1] / 2, q[0] / 2, q[2] / 2 + q[1] / 2, r[0] / 2, r[2] / 2 + r[1] / 2); }
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)); g.computeVertexNormals(); B.tiles.add(g, 0xffffff);
    for (let k = 0; k < Math.floor(w / 3); k++) { const wx = x0 + 1.6 + k * 3; B.glass.box(1.3, 1.25, 0.06, wx, 1.1, z1 + 0.02, 0xffffff); B.paint.box(1.45, 0.1, 0.12, wx, 1.0, z1 + 0.05, 0xf3efe6); }
    B.paint.box(1.1, 2.2, 0.08, x0 + w / 2, 0, z1 + 0.03, 0x6b4a2e); B.paint.box(0.85, 0.32, 0.25, x0 + w - 1.2, 2.5, z1 + 0.15, 0xf1f1ee); B.paint.box(0.85, 0.32, 0.25, x0 + 1.4, 2.5, z0 - 0.15, 0xf1f1ee); }
  house(-25, -10.5, 12, 6.5, 3.4);
  B.stucco.box(7, 2.9, 4.6, -4.5, 0, -7.6, 0xffffff); B.stucco.box(7.3, 0.35, 4.9, -4.5, 2.9, -7.6, 0xeee2c8); B.paint.box(1.0, 2.0, 0.08, -4.5, 0, -5.28, 0x55666a);
  B.plastic.add(new THREE.CylinderGeometry(0.6, 0.6, 1.1, 16), 0xf2efe6, M(-2.5, 3.85, -8.5)); B.paint.box(0.8, 0.3, 0.25, -6.6, 2.2, -5.2, 0xf1f1ee);
  const treeG = foliage(5, 2.4, 1.8, 2.4, 90, 0, 1.6), shrubG = foliage(9, 0.8, 0.6, 0.8, 24, 0, 1.0), hedgeG = foliage(13, 1.5, 2.3, 1.5, 55, 0, 1.5);
  const tm2 = mats.leafTree.clone(); tm2.positionNode = sway(0, 0.12); const hm2 = mats.leafHedge.clone(); hm2.positionNode = sway(0, 0.1); const cm2 = mats.leafCitrus.clone(); cm2.positionNode = sway(0, 0.1);
  const trees = [[-33, -8], [-8, 4.8], [2.5, -9.8], [11.2, 7.6], [-27, 6.2]];
  const treeMesh = new THREE.InstancedMesh(treeG, tm2, trees.length); trees.forEach(([x, z], i) => { treeMesh.setMatrixAt(i, M(x, 4.2, z, R() * TAU, 1 + R() * 0.3, 1 + R() * 0.3, 1 + R() * 0.3));
    B.paint.add(new THREE.CylinderGeometry(0.16, 0.24, 3.2, 8), 0x6a5440, M(x, 1.6, z)); }); treeMesh.castShadow = treeMesh.receiveShadow = true; add(treeMesh);
  await breath();
  // the windbreak runs round the outside of both pieces of land, inside the fence, and not across the join between them:
  // the wind and the blown sand come from outside the farm. Gaps for the front gate and the end of the plot's cross walk.
  const hedge = [];
  for (let t = 0; t < TAU; t += 0.026) { const q = rimPoint(t, 3.4);
    if (!inside(q.x, q.z, -7, PLOT) && !(Math.abs(q.x - gateX) < 4.2 && q.z > 0)) hedge.push([q, 1]); }
  for (let t = 0; t < TAU; t += 0.032) { const r = rimR(t, PLOT) - 3.2, q = new THREE.Vector3(PLOT.cx + Math.cos(t) * r, 0, PLOT.cz + Math.sin(t) * r);
    if (!inside(q.x, q.z, -7) && !(Math.abs(q.z - PLOT.cz) < 3.4 && q.x < PLOT.cx)) hedge.push([q, 0.85]); }
  const hedgeMesh = new THREE.InstancedMesh(hedgeG, hm2, hedge.length); hedge.forEach(([p, k], i) => hedgeMesh.setMatrixAt(i, M(p.x, 2.3, p.z, R() * TAU, k, 0.9 + R() * 0.3, k)));
  hedgeMesh.castShadow = hedgeMesh.receiveShadow = true; add(hedgeMesh);
  const shrubs = []; for (let k = 0; k < 7; k++) shrubs.push([-30 + k * 2.2, 1.6 + (k % 2) * 0.6]);
  const shrubMesh = new THREE.InstancedMesh(shrubG, cm2, shrubs.length); shrubs.forEach(([x, z], i) => shrubMesh.setMatrixAt(i, M(x, 0.8, z, R() * TAU))); shrubMesh.castShadow = true; add(shrubMesh);
  // a single-cab work pickup on the spine road, the kind every Liwa farm keeps (generic: no maker's badge). About 5.2 m long,
  // nose to +x: a ladder frame, a flat bonnet, round lamps in a black grille, flared arches, a cab with real glass and a drop-side bed.
  { const body = new Bucket(), trim = new Bucket(), chrome = new Bucket(), glass = new Bucket(), lamp = new Bucket(), PAINT = 0xd5c3a0, BLK = 0x1e1f20;
    const UP = 0.12, rb = (bk, w, h, d, x, y, z, c, r = 0.05, rz = 0) => bk.add(new RoundedBoxGeometry(w, h, d, 2, r), c, M(x, y + UP, z, 0, 1, 1, 1, 0, rz));   // the body rides 12 cm up on its frame, clear of the tyres
    rb(trim, 4.7, 0.18, 0.9, -0.1, 0.55, 0, 0x151515, 0.02);                                   // ladder frame
    rb(body, 1.12, 0.52, 1.74, 2.0, 0.99, 0, PAINT, 0.07);                                      // bonnet and front wings
    rb(body, 1.2, 0.62, 1.78, 0.85, 0.96, 0, PAINT, 0.06);                                      // cab, lower: the doors
    rb(body, 1.16, 0.64, 1.7, 0.84, 1.58, 0, PAINT, 0.08);                                      // cab, upper: pillars and roof
    rb(body, 1.2, 0.07, 1.74, 0.84, 1.92, 0, PAINT, 0.03);                                      // roof skin
    rb(trim, 0.06, 0.4, 1.26, 2.57, 0.97, 0, BLK, 0.02);                                        // grille
    for (let k = 0; k < 4; k++) rb(trim, 0.03, 0.025, 1.1, 2.6, 0.84 + k * 0.08, 0, 0x3a3b3d, 0.01);   // grille bars
    for (const z of [-0.66, 0.66]) { trim.add(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 20), BLK, M(2.57, 0.99 + UP, z, 0, 1, 1, 1, 0, Math.PI / 2));
      lamp.add(new THREE.CylinderGeometry(0.115, 0.115, 0.07, 20), 0xf4f1e6, M(2.585, 0.99 + UP, z, 0, 1, 1, 1, 0, Math.PI / 2));
      lamp.add(new THREE.BoxGeometry(0.05, 0.1, 0.12), 0xf0a63a, M(2.57, 0.99 + UP, z * 1.27)); }   // amber indicators
    rb(trim, 0.3, 0.3, 1.9, 2.62, 0.62, 0, BLK, 0.05);                                          // front bumper
    rb(trim, 0.22, 0.22, 1.86, -2.62, 0.62, 0, BLK, 0.04);                                      // rear step bumper
    // the cab glass, set just proud of the paint: a raked windscreen, door windows, a small back window
    glass.add(new THREE.BoxGeometry(0.03, 0.5, 1.5), 0xffffff, M(1.43, 1.6 + UP, 0, 0, 1, 1, 1, 0, -0.16));
    for (const z of [-0.857, 0.857]) glass.add(new THREE.BoxGeometry(0.92, 0.46, 0.02), 0xffffff, M(0.88, 1.6 + UP, z));
    glass.add(new THREE.BoxGeometry(0.02, 0.36, 1.2), 0xffffff, M(0.255, 1.62 + UP, 0));
    for (const z of [-1, 1]) { rb(trim, 0.08, 0.2, 0.14, 1.38, 1.42, z * 1.0, BLK, 0.02); rb(trim, 0.04, 0.03, 0.18, 1.38, 1.3, z * 0.93, BLK, 0.01);   // mirrors
      rb(trim, 0.16, 0.025, 0.02, 0.6, 1.16, z * 0.895, BLK, 0.008); }                          // door handles
    // the bed: floor, drop sides, headboard and tailgate, with a capped top rail
    rb(body, 2.62, 0.1, 1.76, -1.14, 0.8, 0, PAINT, 0.02); rb(trim, 2.5, 0.02, 1.62, -1.14, 0.86, 0, 0x4a4540, 0.005);
    for (const z of [-0.85, 0.85]) { rb(body, 2.62, 0.5, 0.06, -1.14, 1.1, z, PAINT, 0.02); rb(body, 2.62, 0.05, 0.1, -1.14, 1.36, z, PAINT, 0.02); }
    rb(body, 0.07, 0.62, 1.76, 0.2, 1.15, 0, PAINT, 0.02); rb(body, 0.06, 0.5, 1.76, -2.43, 1.1, 0, PAINT, 0.02);
    for (const z of [-0.88, 0.88]) lamp.add(new THREE.BoxGeometry(0.05, 0.22, 0.12), 0xb3261e, M(-2.47, 1.12 + UP, z));   // tail lamps
    for (const z of [-0.95, 0.95]) rb(chrome, 1.1, 0.04, 0.16, 0.85, 0.6, z, 0xb9bbbd, 0.015);                                  // side steps
    rb(body, 0.9, 0.24, 0.55, -1.7, 1.06, -0.35, 0xe6dcc4, 0.1); rb(body, 0.85, 0.22, 0.5, -1.62, 1.28, -0.3, 0xdcd0b4, 0.1);    // feed sacks in the bed
    rb(trim, 0.34, 0.46, 0.18, -0.4, 1.17, 0.55, 0x2f5a3a, 0.04);                                                               // a water can
    // wheels: tyres with a rounded shoulder, six-spoke alloys, black arch flares and rear mudflaps
    for (const [wx, wz] of [[1.75, 0.8], [1.75, -0.8], [-1.45, 0.8], [-1.45, -0.8]]) { const sd = Math.sign(wz);
      trim.add(new THREE.TorusGeometry(0.29, 0.11, 12, 28), 0x1a1a1a, M(wx, 0.4, wz + sd * 0.02));
      trim.add(new THREE.CylinderGeometry(0.31, 0.31, 0.24, 28), 0x1a1a1a, M(wx, 0.4, wz, 0, 1, 1, 1, Math.PI / 2));
      chrome.add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 24), 0x9a9c9e, M(wx, 0.4, wz + sd * 0.125, 0, 1, 1, 1, Math.PI / 2));
      for (let k = 0; k < 6; k++) { const a2 = (k / 6) * TAU; chrome.add(new THREE.BoxGeometry(0.05, 0.19, 0.03), 0xd9dadb, M(wx + Math.cos(a2) * 0.1, 0.4 + Math.sin(a2) * 0.1, wz + sd * 0.135, 0, 1, 1, 1, 0, a2 + Math.PI / 2)); }
      chrome.add(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12), 0x2a2a2a, M(wx, 0.4, wz + sd * 0.145, 0, 1, 1, 1, Math.PI / 2));
      trim.add(new THREE.TorusGeometry(0.5, 0.07, 6, 20, Math.PI), BLK, M(wx, 0.4, sd * 0.9, 0, 1, 1, 1));
      if (wx < 0) rb(trim, 0.02, 0.3, 0.26, wx - 0.55, 0.38, sd * 0.8, BLK, 0.005); }
    const carMat = new THREE.MeshPhysicalNodeMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.12, clearcoat: 0.9, clearcoatRoughness: 0.14 });
    const truck = new THREE.Group(); truck.position.set(-9, 0, -1.5); truck.rotation.y = Math.PI;
    for (const [bk, mt] of [[body, carMat], [trim, mats.plastic], [chrome, mats.metal], [glass, mats.glass], [lamp, mats.light]]) { const m = bk.mesh(mt); if (m) truck.add(m); }
    add(truck); }
  // two workers, tiny, in work clothes
  for (const [x, z, c] of [[19.8, 4.6, 0x3d5a8a], [-20, -15.5, 0x8b6a4a]]) { B.paint.add(new THREE.CapsuleGeometry(0.22, 0.95, 4, 8), c, M(x, 0.75, z)); B.paint.add(new THREE.SphereGeometry(0.15, 10, 8), 0x6b4a36, M(x, 1.62, z)); }

  for (const [k, m] of Object.entries(B)) { const mesh = m.mesh(mats[k], !["poly", "chain", "light", "pavers"].includes(k)); if (mesh) { if (k === "poly") mesh.renderOrder = 2; add(mesh); } }

  await breath();
  // a soft shadow far below, so the island reads as floating
  const blobC = canvas(256, 256, (x) => { const g = x.createRadialGradient(128, 128, 10, 128, 128, 128); g.addColorStop(0, "rgba(60,48,32,.42)"); g.addColorStop(0.55, "rgba(60,48,32,.16)"); g.addColorStop(1, "rgba(60,48,32,0)"); x.fillStyle = g; x.fillRect(0, 0, 256, 256); });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(190, 150), new THREE.MeshBasicNodeMaterial({ map: tex(blobC), transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.set(-10, -44, -30); blob.scale.set(1.35, 1.55, 1); world.add(blob);

  // ---------- zones: what each part is, where its label sits, how the camera frames it ----------
  const ZONES = {
    palms: { at: [-38, 10, -52], r: 40, view: [-36, 0, -50, 96] }, vegetables: { at: [-46, 2.5, 21.5], r: 9, view: [-46, 0, 21.5, 30] }, papaya: { at: [-9, 5.5, 21], r: 12, view: [-9, 0, 21, 40] },
    fodder: { at: [-29.5, 2.5, 22], r: 9, view: [-29.5, 0, 21.5, 36] }, greenhouses: { at: [32, 7.5, -23], r: 23, view: [32, 0, -22, 58] },
    cows: { at: [26, 5.5, 21], r: 14, view: [26, 0, 21, 54] }, goats: { at: [47, 4, 20.5], r: 9, view: [47, 0, 20.5, 42] },
    water: { at: [33, 6, -2], r: 15, view: [32, 0, -3, 64] }, home: { at: [-16, 7, -6], r: 13, view: [-15, 0, -5, 40] } };
  const zoneAt = (x, z) => { let best = null, bd = 1e9; for (const [id, zn] of Object.entries(ZONES)) { const d = Math.hypot(x - zn.at[0], z - zn.at[2]) / zn.r; if (d < 1.15 && d < bd) { bd = d; best = id; } } return best; };
  // the selected zone gets a soft gold ring on the ground
  const ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, color: 0xe8c66a });
  ringMat.opacityNode = sin(time.mul(2.4)).mul(0.18).add(0.55);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 96), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; ring.visible = false; ring.renderOrder = 3; isl.add(ring);

  await breath();
  // ---------- camera, controls, picture ----------
  const camera = new THREE.PerspectiveCamera(30, container.clientWidth / container.clientHeight, 1, 1600);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.55, zoomSpeed: 0.9, panSpeed: 0.7, minDistance: 16, maxDistance: 340,
    minPolarAngle: 0.25, maxPolarAngle: 1.3, autoRotateSpeed: 0.3, autoRotate: !reduced, screenSpacePanning: false, zoomToCursor: true });
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };      // one finger turns the island, two pinch and move it
  const home = { target: new THREE.Vector3(-12, -1, -22), pos: new THREE.Vector3(-12 + 166, -1 + 132, -22 + 190) };   // the whole land, palm plot included

  // Framing. The island is fitted either to the whole canvas (the explorer) or to a frame: the open space of the dashboard between its
  // panels, given in canvas pixels. The frame's centre is reached with a view offset (the picture slides, the camera does not turn),
  // and its size sets the camera's distance. On a tall frame the camera looks along the island's long side, so it runs down the screen.
  const W = () => container.clientWidth || 1, H = () => container.clientHeight || 1;
  let frameR = null, mode = "explore";
  const rect = () => frameR || { x: 0, y: 0, w: W(), h: H() };
  const fitFor = (a) => (a < 0.8 ? Math.max(1, 1.05 / a) : Math.max(1, 1.5 / a));
  const fit = () => { const r = rect(); return fitFor(r.w / r.h) * (H() / r.h) * (mode === "dash" ? 0.66 : frameR ? 0.8 : 1); };   // the dashboard frame has no labels round it, so the island fills it, edge to edge; between the explorer's rails it may come closer too
  const fitZ = () => { const r = rect(); return Math.pow(fitFor(r.w / r.h), 0.55) * (H() / r.h); };     // a part needs less room than the whole island
  const homePos = () => { const r = rect(); return (r.w / r.h < 0.8 ? new THREE.Vector3(250, 152, 64) : home.pos.clone().sub(home.target)).multiplyScalar(fit()).add(home.target); };
  camera.position.copy(homePos()).sub(home.target).multiplyScalar(1.9).add(home.target); controls.target.copy(home.target);
  const limits = () => { controls.maxDistance = 340 * fit(); controls.minDistance = 16 * (H() / rect().h); };
  limits();

  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera, { samples: coarse || lite ? 2 : 4 });
  scenePass.setMRT(mrt({ output, normal: normalView }));
  const aoPass = ao(scenePass.getTextureNode("depth"), scenePass.getTextureNode("normal"), camera);
  aoPass.resolutionScale = coarse ? 0.5 : 1; aoPass.radius.value = 0.5; aoPass.thickness.value = 0.8; aoPass.distanceExponent.value = 1;
  // tone map the scene only, then lay it over the backdrop by its coverage: soft edges, and the shadow blob darkens the backdrop.
  // Two backdrops: the explorer's studio cream (#f6f1e7, the page) and the dashboard's warm desert night (#16120d); `dark` blends between them.
  pipeline.outputColorTransform = false;
  const shot = scenePass.getTextureNode("output"), cov = shot.a, lit = shot.rgb.mul(mix(float(1), aoPass.getTextureNode().r, 0.75));
  const toned = renderOutput(vec4(lit.div(max(cov, 0.0001)), 1)), flat = renderOutput(vec4(shot.rgb.div(max(cov, 0.0001)), 1));
  const darkU = uniform(0), glowAt = uniform(new THREE.Vector2(0.5, 0.55));
  const glow = smoothstep(0.75, 0.0, length(screenUV.sub(glowAt).mul(vec3(1.2, 1, 0).xy)));
  const cream = mix(vec3(0.965, 0.945, 0.906), vec3(0.985, 0.973, 0.948), glow), deep = mix(vec3(0.086, 0.071, 0.051), vec3(0.18, 0.15, 0.1), glow);   // warm desert night, not green: the farm is the only green on the page
  const outAO = vec4(mix(mix(cream, deep, darkU), toned.rgb, cov.clamp(0, 1)), 1), outFlat = vec4(mix(mix(cream, deep, darkU), flat.rgb, cov.clamp(0, 1)), 1);
  pipeline.outputNode = outAO;

  // ---------- quality: a steady picture on cheaper phones and laptops ----------
  // Level 0 is full quality. A likely-slow device (opts.lite) starts at 2. After the arrival, the average time between frames is
  // checked every 90 frames; above 26 ms (fewer than ~38 a second) the level goes down one step, and never back up (no flicker):
  //   1: at most 1.25 canvas pixels per screen pixel; ambient occlusion at half resolution
  //   2: 1 canvas pixel per screen pixel; no ambient occlusion (the app also drops its glass blur)
  //   3: 30 frames a second; the sun's shadows drawn once and kept (the island stops its slow bob so they stay true)
  // Nothing is drawn while the island is off screen or the app is in the background.
  let level = 0, acc = 0, cnt = 0, settle = 0, lastNow = 0, lastDraw = 0, onScreen = true;
  function setLevel(n) {
    level = Math.max(0, Math.min(3, n)); acc = cnt = 0; settle = 20;
    renderer.setPixelRatio(level >= 2 ? 1 : level === 1 ? Math.min(dprTop, 1.25) : dprTop);
    aoPass.resolutionScale = level >= 1 || coarse ? 0.5 : 1;
    pipeline.outputNode = level >= 2 ? outFlat : outAO; pipeline.needsUpdate = true;
    sh.autoUpdate = level < 3; sh.needsUpdate = true;
    opts.onLevel?.(level);
  }
  if (lite) setLevel(2);
  const io = new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; }); io.observe(container);

  // ---------- camera moves ----------
  // A flight goes round the target in spherical terms (distance, height angle, bearing), so it takes the short way round and never
  // cuts through the island; a long flight, or a big change of distance, lifts away a little in the middle (a hop) and settles in.
  let tween = null, lastTouch = performance.now();
  const shift = { want: 0, now: 0 };                       // a part's card is open: the picture slides so the part sits in the open space
  const off = { x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, t0: 0, ms: 0 };   // the frame's centre, as a view offset (tweened)
  const dk = { from: 0, to: 0, t0: 0, ms: 0 };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const sA = new THREE.Spherical(), sB = new THREE.Spherical(), sph = new THREE.Spherical();
  function flyTo(target, pos, ms = 1500) {
    if (reduced) ms = 1;
    sA.setFromVector3(camera.position.clone().sub(controls.target)); sB.setFromVector3(pos.clone().sub(target));
    const dth = Math.atan2(Math.sin(sB.theta - sA.theta), Math.cos(sB.theta - sA.theta)), travel = controls.target.distanceTo(target) / fit();
    tween = { t0: performance.now(), ms, ft: controls.target.clone(), tt: target.clone(), r0: sA.radius, r1: sB.radius, th0: sA.theta, dth, ph0: sA.phi, ph1: sB.phi,
      lift: ms < 50 ? 0 : Math.min(0.35, travel / 160) + Math.min(0.2, Math.abs(Math.log(sB.radius / sA.radius)) * 0.12) };
  }
  function aimOffset(ms) { const r = rect(); Object.assign(off, { fx: off.x, fy: off.y, tx: W() / 2 - (r.x + r.w / 2), ty: H() / 2 - (r.y + r.h / 2), t0: performance.now(), ms: reduced ? 0 : ms });
    if (!off.ms) { off.x = off.tx; off.y = off.ty; } }
  function viewFor(id) { const v = ZONES[id].view, tgt = new THREE.Vector3(v[0], v[1], v[2]), dir = camera.position.clone().sub(controls.target).normalize();
    dir.y = Math.max(dir.y, 0.55); dir.normalize(); return [tgt, tgt.clone().addScaledVector(dir, v[3] * fitZ())]; }
  // resize(keep): keep: the canvas moved to a container of another height; the island keeps its size on screen (the distance follows)
  let lastH = H();
  function resize(keep = false) { const w = W(), h = H(); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (keep && lastH && h !== lastH) { const k = h / lastH; camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); if (tween) { tween.r0 *= k; tween.r1 *= k; } }
    lastH = h; limits(); aimOffset(0); }
  const setMode = (m) => { mode = m; const dash = m === "dash";
    controls.enableZoom = controls.enablePan = !dash;                                  // on the dashboard the wheel and the page scroll stay the page's
    controls.enabled = !(dash && coarse);                                               // on a phone the dashboard island only takes taps; a swipe scrolls the page
    renderer.domElement.style.touchAction = dash ? "pan-y" : "none"; };
  let running = true, loop = null;
  const api = {
    focus(id) { if (!ZONES[id]) return; controls.autoRotate = false; shift.want = 1; const [t, p] = viewFor(id); flyTo(t, p); ring.visible = true; ring.position.x = ZONES[id].at[0]; ring.position.z = ZONES[id].at[2]; ring.scale.setScalar(ZONES[id].r); lastTouch = performance.now(); },
    overview(ms = 1600) { ring.visible = false; shift.want = 0; flyTo(home.target.clone(), homePos(), ms); },
    look(t, p) { controls.autoRotate = false; shift.want = 0; flyTo(new THREE.Vector3(...t), new THREE.Vector3(...p), 1); },   // set the camera directly (used by checks)
    // frame(rect | null, ms, how): fit the island to part of the canvas (null: all of it). how: "home" flies to the whole-island view;
    // "slide" keeps the view and glides to the new size and place; "keep" does that at once (the canvas changed container: no jump)
    frame(r, ms = 1200, how = "home") { const f0 = fit(); frameR = r; limits(); aimOffset(how === "keep" ? 0 : ms);
      if (how === "home") { ring.visible = false; shift.want = 0; flyTo(home.target.clone(), homePos(), ms); return; }
      const k = fit() / f0, p = camera.position.clone().sub(controls.target).multiplyScalar(k).add(controls.target);
      if (how === "keep") { camera.position.copy(p); if (tween) { tween.r0 *= k; tween.r1 *= k; } }
      else if (tween) tween.r1 *= k;                                   // a flight is under way: it lands at the new size instead
      else if (Math.abs(k - 1) > 0.01) flyTo(controls.target.clone(), p, ms); },
    counts() { return { palms: allPalms.length, papaya: papSpots.length, vegetables: { ...vegCount }, greenhouses: { ...gh } }; },
    _state() { return { fit: fit(), dist: camera.position.distanceTo(controls.target), rect: rect(), W: W(), H: H(), mode, tween: !!tween, onScreen, running }; },
    dark(on, ms = 900) { Object.assign(dk, { from: darkU.value, to: on ? 1 : 0, t0: performance.now(), ms: reduced ? 0 : ms }); if (!dk.ms) darkU.value = dk.to; },
    mode: setMode, resize,
    level: (n) => (n == null ? level : setLevel(n)),                  // read or set the quality level (used by checks)
    // draw one frame now, even while hidden, so the shaders are compiled before the owner first sees the farm (no stall on the first showing)
    async warm(w = innerWidth, h = innerHeight) { try { if (!container.clientWidth) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
      const culled = []; scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });   // every part drawn once, even what the first view does not show
      pipeline.render(); culled.forEach((o) => (o.frustumCulled = true)); } catch (e) { /* the first real frame compiles instead */ } },
    pause() { if (running) { running = false; renderer.setAnimationLoop(null); } },
    // the canvas may have moved (built hidden, then placed in the dashboard): ask again whether it is on screen, as moving it does not always say
    resume() { io.unobserve(container); io.observe(container); if (!running) { running = true; renderer.setAnimationLoop(loop); } },
    dispose() { renderer.setAnimationLoop(null); ro.disconnect(); io.disconnect(); for (const [k, f] of evs) renderer.domElement.removeEventListener(k, f); controls.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove(); },
  };
  controls.addEventListener("start", () => { controls.autoRotate = false; tween = null; lastTouch = performance.now(); });
  controls.addEventListener("end", () => { lastTouch = performance.now(); });

  // taps: one tap on a part chooses it; a double tap (or double click) flies in toward that spot, or back out when it is already close
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let downAt = null, lastTap = null;
  const hitAt = (e) => { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); return ray.intersectObject(isl, true).find((h) => h.object !== ring && h.object !== blob); };
  const down = (e) => { downAt = [e.clientX, e.clientY, performance.now()]; };
  const up = (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 8 || performance.now() - downAt[2] > 500) return;
    const now = performance.now(), dbl = lastTap && now - lastTap[2] < 320 && Math.hypot(e.clientX - lastTap[0], e.clientY - lastTap[1]) < 30;
    // a double tap uses the spot under the first tap: by the second, the first may already have started to move the picture
    const hit = dbl ? lastTap[3] : hitAt(e);
    lastTap = dbl ? null : [e.clientX, e.clientY, now, hit && { point: hit.point.clone(), object: hit.object }]; lastTouch = now;
    if (dbl && mode === "explore") {
      controls.autoRotate = false;
      if (!hit) return api.overview();
      const d = camera.position.distanceTo(controls.target), near = d < 40 * fitZ(), t = hit.point.clone(); t.y = Math.max(0, t.y - isl.position.y);
      if (near) return api.overview();
      const dir = camera.position.clone().sub(controls.target).normalize(); return flyTo(t, t.clone().addScaledVector(dir, Math.max(controls.minDistance * 1.4, d * 0.45)), 1100);
    }
    if (!hit) return; const p = isl.worldToLocal(hit.point.clone()), id = zoneAt(p.x, p.z);
    if (id) { if (mode === "explore") api.focus(id); opts.onPick?.(id); }
  };
  const evs = [["pointerdown", down], ["pointerup", up]]; for (const [k, f] of evs) renderer.domElement.addEventListener(k, f);
  const ro = new ResizeObserver(() => resize()); ro.observe(container);

  // the arrival: the island rises out of the haze while the camera settles in
  const t0 = performance.now(), arrive = reduced ? 1 : 2600;
  flyTo(home.target.clone(), homePos(), arrive); if (tween) tween.lift = 0;
  const v = new THREE.Vector3(), screen = {}, lo = new THREE.Vector3(-88, -4, -100), hi = new THREE.Vector3(55, 6, 40), held = new THREE.Vector3();
  loop = () => {
    const now = performance.now();
    if (!onScreen || document.hidden) { lastNow = 0; return; }                       // off screen or in the background: draw nothing
    if (level >= 3 && now - lastDraw < 30) return;                                       // level 3: about 30 frames a second
    lastDraw = now;
    const k = Math.min(1, (now - t0) / arrive), e = 1 - Math.pow(1 - k, 3);
    if (lastNow && k >= 1 && level < 3) { const dt = now - lastNow;
      if (settle > 0) settle--; else if (dt < 250) { acc += dt; if (++cnt >= 90) { if (acc / cnt > 26) setLevel(level + 1); else acc = cnt = 0; } } }
    lastNow = now;
    isl.position.y = lerp(-26, 0, e) + (reduced || level >= 3 ? 0 : Math.sin(now / 2400) * 0.35); blob.material.opacity = e;
    if (dk.ms) { const q = Math.min(1, (now - dk.t0) / dk.ms); darkU.value = lerp(dk.from, dk.to, ease(q)); if (q >= 1) dk.ms = 0; }
    if (off.ms) { const q = Math.min(1, (now - off.t0) / off.ms), s = ease(q); off.x = lerp(off.fx, off.tx, s); off.y = lerp(off.fy, off.ty, s); if (q >= 1) off.ms = 0; }
    if (!reduced) for (const f of fans) f.rotation.z -= 0.25;
    // after a while without a touch (and no part open) the island starts turning slowly again
    if (!reduced && !tween && !controls.autoRotate && shift.want === 0 && now - lastTouch > 16000) controls.autoRotate = true;
    shift.now += (shift.want - shift.now) * (reduced ? 1 : 0.08);
    { const w = W(), h = H(), side = w > 640 && w / h >= 0.8;
      const ox = off.x + (side ? Math.min(200, w * 0.14) * shift.now * (document.documentElement.dir === "rtl" ? -1 : 1) : 0), oy = off.y + (side ? 0 : h * 0.2 * shift.now);
      if (Math.abs(ox) + Math.abs(oy) > 0.5) camera.setViewOffset(w, h, ox, oy, w, h); else if (camera.view) camera.clearViewOffset();
      glowAt.value.set(0.5 - ox / w, 0.55 - oy / h); }
    if (tween) {
      const q = Math.min(1, (now - tween.t0) / tween.ms), s = ease(q), hop = Math.sin(Math.PI * s);
      controls.target.lerpVectors(tween.ft, tween.tt, s);
      sph.set(Math.exp(lerp(Math.log(tween.r0), Math.log(tween.r1), s)) * (1 + tween.lift * hop), Math.max(0.22, lerp(tween.ph0, tween.ph1, s) - tween.lift * 0.3 * hop), tween.th0 + tween.dth * s);
      camera.position.setFromSpherical(sph).add(controls.target); camera.lookAt(controls.target);
      if (q >= 1) { tween = null; controls.update(); }
    } else {
      controls.update();
      // the camera's aim never leaves the island: a pan past its edge stops there (the camera moves with it, so nothing turns)
      held.copy(controls.target).clamp(lo, hi).sub(controls.target); if (held.lengthSq() > 0) { controls.target.add(held); camera.position.add(held); }
    }
    pipeline.render();
    if (opts.onFrame) { const w = W(), h = H();
      for (const [id, zn] of Object.entries(ZONES)) { v.set(zn.at[0], zn.at[1] + isl.position.y, zn.at[2]).project(camera); screen[id] = { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, on: v.z < 1 && k > 0.85 }; }
      opts.onFrame(screen); }
  };
  renderer.setAnimationLoop(loop);
  return api;
}
