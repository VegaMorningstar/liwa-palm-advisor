// The farm's animals: one carefully shaped cow and one goat, each built once and drawn many times (instanced). What makes copies
// different is the coat: every copy gets its own colours and pattern (solid with darker legs and muzzle, patched like a Holstein or
// a pied goat, a white face and belly, or dark with tan legs), its own patch layout (a seed) and size (calves and kids are smaller).
//
// Shape: each body part is a loft, a chain of smooth cross-sections (rounded-square ellipses) along a centre line taken from a
// standing animal's proportions (cow about 1.45 m at the withers, with the small hump of the local zebu crosses; goat about 0.75 m
// with long hanging ears). Lofts give smooth shading, unlike the earlier spheres and capsules. Units are metres, head toward +x.
import * as THREE from "three/webgpu";
import { attribute, instancedBufferAttribute, positionGeometry, positionLocal, normalGeometry, mx_noise_float, mix, smoothstep, step, abs, max, vec3, float, sin, time, hash, instanceIndex } from "three/tsl";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const PART = { coat: 0, hoof: 1, nose: 2, horn: 3, eye: 4, udder: 5, tuft: 6 };

// Catmull-Rom through rows of numbers (every column is smoothed together), `per` samples between two rows
function spline(rows, per) {
  const out = [], n = rows.length, at = (i) => rows[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < per; s++) {
    const t = s / per, t2 = t * t, t3 = t2 * t, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    out.push(b.map((_, k) => 0.5 * (2 * b[k] + (-a[k] + c[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t3)));
  }
  out.push(rows[n - 1].slice());
  return out;
}

// a loft: rows of [x, y, z, halfWidth, halfHeightTop, halfHeightBottom, roundness, pear, part]; closed at both ends
function loft(rows, per = 6, seg = 22) {
  const st = spline(rows, per), P = [], part = [], idx = [];
  let side = null;
  const T = new THREE.Vector3(), up = new THREE.Vector3(), c = new THREE.Vector3();
  st.forEach((r, i) => {
    const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i + 1)];
    T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    if (!side) { const ref = Math.abs(T.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0); side = new THREE.Vector3().crossVectors(T, ref).normalize(); }
    else side.addScaledVector(T, -T.dot(side)).normalize();      // carried along the line, so the sections never twist
    up.crossVectors(side, T).normalize(); c.set(r[0], r[1], r[2]);
    const [, , , w, ht, hb, n, pear, pt] = r, e = 2 / n;
    for (let j = 0; j < seg; j++) {
      const t = (j / seg) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
      const ex = Math.sign(cs) * Math.abs(cs) ** e, ey = Math.sign(sn) * Math.abs(sn) ** e, wv = w * (1 + pear * Math.max(0, -sn));
      const p = c.clone().addScaledVector(side, ex * wv).addScaledVector(up, ey * (sn >= 0 ? ht : hb)); P.push(p.x, p.y, p.z); part.push(Math.round(pt));
    }
  });
  const R = st.length;
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = (i + 1) * seg + j, c2 = i * seg + (j + 1) % seg, d = (i + 1) * seg + (j + 1) % seg;
    idx.push(a, b, c2, b, d, c2);
  }
  const c0 = R * seg, c1 = c0 + 1, f = st[0], l = st[R - 1];
  P.push(f[0], f[1], f[2], l[0], l[1], l[2]); part.push(Math.round(f[8]), Math.round(l[8]));
  for (let j = 0; j < seg; j++) { idx.push(c0, j, (j + 1) % seg); idx.push(c1, (R - 1) * seg + (j + 1) % seg, (R - 1) * seg + j); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("part", new THREE.Float32BufferAttribute(part, 1)); g.setIndex(idx);
  g.computeVertexNormals(); return g;
}
function blob(x, y, z, rx, ry, rz, pt) {
  const g = new THREE.SphereGeometry(1, 14, 10); g.scale(rx, ry, rz); g.translate(x, y, z); g.deleteAttribute("uv");
  g.setAttribute("part", new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(pt), 1)); return g;
}
// a body from [x, top, bottom, halfWidth, roundness, pear] rows (centre line straight, y from top and bottom)
const bodyRows = (rows, dy) => rows.map(([x, t, b, w, n, pr]) => [x, (t + b) / 2 + dy, 0, w, (t - b) / 2, (t - b) / 2, n, pr, PART.coat]);
// a leg from points [x, y, z, halfWidth, halfDepth]; the hoof is everything below hoofY
const legRows = (pts, hoofY) => pts.map(([x, y, z, w, d]) => [x, y, z, w, d, d, 2.2, 0, y < hoofY ? PART.hoof : PART.coat]);
const mirror = (rows) => rows.map((r) => { const q = r.slice(); q[2] = -q[2]; return q; });
const pair = (rows, per, seg) => [loft(rows, per, seg), loft(mirror(rows), per, seg)];

// ---------- the cow ----------
export function cowGeometry(lying = false) {
  const dy = lying ? -0.52 : 0, parts = [];
  parts.push(loft(bodyRows([      // rump squared off at the hooks and pins, a deep narrow barrel, the hump over the withers
    [-1.075, 1.3, 1.22, 0.025, 2.2, 0], [-1.06, 1.35, 1.15, 0.08, 2.4, 0], [-1.02, 1.39, 1.08, 0.14, 2.6, 0], [-0.94, 1.43, 0.98, 0.21, 2.8, 0], [-0.8, 1.45, 0.82, 0.27, 2.8, 0.04],
    [-0.6, 1.43, 0.7, 0.3, 2.7, 0.1], [-0.3, 1.4, 0.64, 0.31, 2.6, 0.16], [0.0, 1.4, 0.61, 0.32, 2.6, 0.18], [0.3, 1.43, 0.63, 0.31, 2.5, 0.14],
    [0.52, 1.5, 0.68, 0.28, 2.4, 0.06], [0.64, 1.55, 0.72, 0.25, 2.3, 0.02], [0.8, 1.44, 0.76, 0.22, 2.3, 0], [0.93, 1.28, 0.84, 0.16, 2.2, 0], [1.0, 1.14, 0.93, 0.06, 2.2, 0]], dy), 5, 28));
  // neck with the hanging dewlap underneath, then the head: broad forehead, long face, a wider muzzle
  parts.push(loft([[0.55, 1.15 + dy, 0, 0.2, 0.26, 0.3, 2.3, 0.1, 0], [0.82, 1.24 + dy, 0, 0.17, 0.2, 0.3, 2.3, 0.2, 0], [1.02, 1.3 + dy, 0, 0.13, 0.15, 0.22, 2.3, 0.1, 0],
    [1.15, 1.36 + dy, 0, 0.11, 0.11, 0.13, 2.2, 0, 0]], 5, 22));
  parts.push(loft([[1.11, 1.41 + dy, 0, 0.1, 0.1, 0.1, 2.3, 0, 0], [1.24, 1.38 + dy, 0, 0.145, 0.12, 0.13, 2.5, 0, 0], [1.36, 1.27 + dy, 0, 0.11, 0.1, 0.11, 2.4, 0, 0],
    [1.48, 1.15 + dy, 0, 0.095, 0.085, 0.09, 2.4, 0, 0], [1.565, 1.075 + dy, 0, 0.105, 0.08, 0.09, 2.5, 0, 2], [1.62, 1.02 + dy, 0, 0.095, 0.068, 0.072, 2.4, 0, 2],
    [1.645, 0.995 + dy, 0, 0.04, 0.03, 0.035, 2.0, 0, 2]], 5, 20));
  parts.push(...pair([[1.2, 1.4 + dy, 0.1, 0.012, 0.03, 0.03, 2, 0, 0], [1.21, 1.39 + dy, 0.2, 0.02, 0.06, 0.06, 2, 0, 0], [1.22, 1.37 + dy, 0.3, 0.015, 0.045, 0.045, 2, 0, 0],
    [1.22, 1.365 + dy, 0.34, 0.006, 0.01, 0.01, 2, 0, 0]], 4, 12));                                                                   // ears
  parts.push(...pair([[1.17, 1.46 + dy, 0.07, 0.03, 0.03, 0.03, 2, 0, 3], [1.18, 1.52 + dy, 0.12, 0.022, 0.022, 0.022, 2, 0, 3], [1.2, 1.55 + dy, 0.17, 0.012, 0.012, 0.012, 2, 0, 3],
    [1.22, 1.56 + dy, 0.19, 0.004, 0.004, 0.004, 2, 0, 3]], 4, 10));                                                                  // short horns
  parts.push(blob(1.31, 1.335 + dy, 0.118, 0.026, 0.024, 0.02, PART.eye), blob(1.31, 1.335 + dy, -0.118, 0.026, 0.024, 0.02, PART.eye));
  if (!lying) {
    parts.push(...pair(legRows([[0.62, 1.05, 0.17, 0.12, 0.16], [0.56, 0.7, 0.17, 0.085, 0.11], [0.6, 0.4, 0.16, 0.058, 0.065], [0.61, 0.13, 0.16, 0.045, 0.05],
      [0.63, 0.05, 0.16, 0.055, 0.062], [0.64, 0.0, 0.16, 0.06, 0.066]], 0.075), 5, 14));
    parts.push(...pair(legRows([[-0.78, 1.22, 0.14, 0.12, 0.2], [-0.74, 1.0, 0.17, 0.13, 0.22], [-0.64, 0.74, 0.18, 0.1, 0.14], [-0.84, 0.47, 0.17, 0.058, 0.075], [-0.78, 0.13, 0.17, 0.045, 0.05],
      [-0.76, 0.05, 0.17, 0.055, 0.062], [-0.75, 0.0, 0.17, 0.06, 0.066]], 0.075), 5, 14));
    parts.push(blob(-0.5, 0.62, 0, 0.13, 0.09, 0.12, PART.udder));
  } else {                                   // folded legs: forelegs tucked forward under the chest, hind legs out to the side
    parts.push(...pair(legRows([[0.6, 0.5, 0.2, 0.12, 0.14], [0.55, 0.16, 0.24, 0.08, 0.09], [0.78, 0.08, 0.26, 0.05, 0.05], [0.66, 0.05, 0.27, 0.05, 0.05], [0.6, 0.05, 0.27, 0.055, 0.055]], -1), 4, 12));
    parts.push(...pair(legRows([[-0.72, 0.55, 0.22, 0.15, 0.18], [-0.56, 0.22, 0.38, 0.1, 0.1], [-0.3, 0.08, 0.42, 0.05, 0.05], [-0.12, 0.06, 0.4, 0.05, 0.05], [-0.06, 0.06, 0.39, 0.055, 0.055]], -1), 4, 12));
  }
  parts.push(loft([[-1.0, 1.33 + dy, 0, 0.035, 0.035, 0.035, 2, 0, 0], [-1.04, 1.15 + dy, 0, 0.028, 0.028, 0.028, 2, 0, 0], [-1.06, 0.85 + dy, 0, 0.02, 0.02, 0.02, 2, 0, 0],
    [-1.06, (lying ? 0.32 : 0.64) + dy * 0, 0, 0.018, 0.018, 0.018, 2, 0, 6], [-1.06, (lying ? 0.22 : 0.52), 0, 0.04, 0.04, 0.04, 2, 0, 6], [-1.06, lying ? 0.12 : 0.42, 0, 0.01, 0.01, 0.01, 2, 0, 6]], 4, 10));
  return mergeGeometries(parts, false);
}

// ---------- the goat (a local breed: long hanging ears, horns curving back, short tail held up) ----------
export function goatGeometry(lying = false) {
  const dy = lying ? -0.3 : 0, parts = [];
  parts.push(loft(bodyRows([[-0.55, 0.7, 0.6, 0.05, 2.2, 0], [-0.52, 0.74, 0.5, 0.12, 2.3, 0], [-0.42, 0.76, 0.42, 0.16, 2.4, 0.05], [-0.22, 0.75, 0.38, 0.19, 2.4, 0.12],
    [0.0, 0.75, 0.36, 0.2, 2.4, 0.14], [0.2, 0.77, 0.4, 0.18, 2.4, 0.08], [0.35, 0.79, 0.44, 0.15, 2.3, 0.03], [0.46, 0.74, 0.5, 0.11, 2.2, 0], [0.5, 0.66, 0.56, 0.05, 2.2, 0]], dy), 5, 24));
  parts.push(loft([[0.32, 0.64 + dy, 0, 0.1, 0.12, 0.13, 2.2, 0, 0], [0.45, 0.78 + dy, 0, 0.075, 0.09, 0.1, 2.2, 0, 0], [0.52, 0.9 + dy, 0, 0.06, 0.07, 0.07, 2.2, 0, 0]], 5, 18));
  parts.push(loft([[0.5, 0.95 + dy, 0, 0.055, 0.055, 0.06, 2.2, 0, 0], [0.58, 0.955 + dy, 0, 0.07, 0.065, 0.07, 2.3, 0, 0], [0.68, 0.885 + dy, 0, 0.055, 0.05, 0.055, 2.3, 0, 0],
    [0.755, 0.815 + dy, 0, 0.045, 0.04, 0.045, 2.2, 0, 2], [0.785, 0.785 + dy, 0, 0.025, 0.022, 0.025, 2, 0, 2]], 5, 16));
  parts.push(...pair([[0.56, 0.95 + dy, 0.055, 0.03, 0.008, 0.008, 2, 0, 0], [0.57, 0.89 + dy, 0.11, 0.045, 0.01, 0.01, 2, 0, 0], [0.585, 0.81 + dy, 0.13, 0.04, 0.009, 0.009, 2, 0, 0],
    [0.6, 0.76 + dy, 0.13, 0.012, 0.004, 0.004, 2, 0, 0]], 4, 10));                                                                    // hanging ears
  parts.push(...pair([[0.55, 0.99 + dy, 0.03, 0.02, 0.02, 0.02, 2, 0, 3], [0.5, 1.06 + dy, 0.045, 0.015, 0.015, 0.015, 2, 0, 3], [0.44, 1.08 + dy, 0.06, 0.01, 0.01, 0.01, 2, 0, 3],
    [0.4, 1.06 + dy, 0.075, 0.004, 0.004, 0.004, 2, 0, 3]], 4, 8));                                                                     // horns, curving back
  parts.push(blob(0.62, 0.935 + dy, 0.058, 0.014, 0.013, 0.01, PART.eye), blob(0.62, 0.935 + dy, -0.058, 0.014, 0.013, 0.01, PART.eye));
  parts.push(blob(0.73, 0.77 + dy, 0, 0.018, 0.04, 0.018, PART.coat));                                                               // little beard
  if (!lying) {
    parts.push(...pair(legRows([[0.36, 0.56, 0.1, 0.06, 0.075], [0.33, 0.4, 0.1, 0.045, 0.05], [0.36, 0.22, 0.09, 0.03, 0.033], [0.37, 0.065, 0.085, 0.022, 0.024],
      [0.38, 0.0, 0.085, 0.027, 0.03]], 0.035), 5, 12));
    parts.push(...pair(legRows([[-0.4, 0.6, 0.11, 0.08, 0.1], [-0.32, 0.42, 0.11, 0.055, 0.065], [-0.44, 0.26, 0.1, 0.03, 0.036], [-0.41, 0.065, 0.095, 0.022, 0.024],
      [-0.4, 0.0, 0.095, 0.027, 0.03]], 0.035), 5, 12));
  } else {
    parts.push(...pair(legRows([[0.34, 0.3, 0.1, 0.06, 0.07], [0.32, 0.08, 0.12, 0.04, 0.04], [0.46, 0.04, 0.13, 0.025, 0.025], [0.4, 0.03, 0.13, 0.025, 0.025]], -1), 4, 10));
    parts.push(...pair(legRows([[-0.4, 0.32, 0.11, 0.08, 0.09], [-0.3, 0.1, 0.2, 0.05, 0.05], [-0.12, 0.04, 0.21, 0.025, 0.025], [-0.04, 0.035, 0.2, 0.025, 0.025]], -1), 4, 10));
  }
  parts.push(loft([[-0.52, 0.72 + dy, 0, 0.025, 0.025, 0.025, 2, 0, 0], [-0.56, 0.78 + dy, 0, 0.02, 0.02, 0.02, 2, 0, 0], [-0.58, 0.83 + dy, 0, 0.008, 0.008, 0.008, 2, 0, 0]], 4, 8));
  return mergeGeometries(parts, false);
}

// ---------- the cat (and, smaller, her kittens): standing, tail up in a curve ----------
export function catGeometry() {
  const parts = [];
  parts.push(loft(bodyRows([[-0.24, 0.27, 0.2, 0.02, 2, 0], [-0.22, 0.3, 0.16, 0.06, 2.2, 0], [-0.12, 0.31, 0.15, 0.075, 2.2, 0.05], [0.02, 0.305, 0.15, 0.075, 2.2, 0.08],
    [0.14, 0.315, 0.17, 0.07, 2.2, 0], [0.2, 0.31, 0.2, 0.05, 2.1, 0], [0.23, 0.29, 0.23, 0.02, 2, 0]], 0), 5, 18));
  parts.push(loft([[0.19, 0.33, 0, 0.045, 0.045, 0.045, 2.2, 0, 0], [0.25, 0.365, 0, 0.062, 0.056, 0.054, 2.3, 0, 0], [0.3, 0.36, 0, 0.055, 0.05, 0.05, 2.2, 0, 0],
    [0.333, 0.348, 0, 0.032, 0.03, 0.03, 2, 0, 2], [0.345, 0.342, 0, 0.012, 0.012, 0.012, 2, 0, 2]], 5, 16));
  for (const z of [0.032, -0.032]) parts.push(loft([[0.255, 0.4, z, 0.024, 0.012, 0.012, 2, 0, 0], [0.262, 0.43, z * 1.25, 0.012, 0.006, 0.006, 2, 0, 0], [0.266, 0.448, z * 1.35, 0.002, 0.002, 0.002, 2, 0, 0]], 3, 8));
  parts.push(blob(0.3, 0.372, 0.028, 0.012, 0.011, 0.008, PART.eye), blob(0.3, 0.372, -0.028, 0.012, 0.011, 0.008, PART.eye));
  parts.push(...pair(legRows([[0.15, 0.21, 0.042, 0.026, 0.032], [0.16, 0.11, 0.042, 0.018, 0.02], [0.165, 0.015, 0.042, 0.018, 0.022], [0.172, 0, 0.042, 0.02, 0.024]], -1), 4, 10));
  parts.push(...pair(legRows([[-0.15, 0.23, 0.048, 0.036, 0.048], [-0.12, 0.13, 0.048, 0.022, 0.026], [-0.165, 0.055, 0.046, 0.016, 0.018], [-0.155, 0, 0.046, 0.019, 0.024]], -1), 4, 10));
  parts.push(loft([[-0.225, 0.275, 0, 0.018, 0.018, 0.018, 2, 0, 0], [-0.3, 0.32, 0, 0.016, 0.016, 0.016, 2, 0, 0], [-0.335, 0.42, 0, 0.014, 0.014, 0.014, 2, 0, 0],
    [-0.315, 0.5, 0, 0.012, 0.012, 0.012, 2, 0, 0], [-0.27, 0.535, 0, 0.007, 0.007, 0.007, 2, 0, 0]], 4, 8));
  return mergeGeometries(parts, false);
}

// ---------- coats ----------
// pattern: 0 solid, legs and muzzle shading to colour 2; 1 patches of colour 2 (Holstein, pied); 2 white face and belly; 3 dark with tan legs and muzzle;
// 4 tabby: stripes of colour 2 round the body, a paler belly
export const COWS = [
  [0x6b3820, 0x2e1810, 0], [0x111010, 0xf1ede5, 1], [0x4a2c1d, 0x241812, 0], [0x7a3c22, 0xf0ebe2, 1], [0xb8875a, 0x6b4a33, 0], [0x7e3b20, 0xf3eee6, 2],
  [0xcfc8bc, 0x5f5a54, 0], [0x15130f, 0xf1ede5, 1], [0x6a3520, 0x2a1810, 0], [0x84492a, 0xf2ece2, 2]];
export const CATS = [[0xc8803e, 0x8a4c20, 4], [0xd08a46, 0x93532a, 4], [0x8f8b85, 0x46433f, 4], [0x161412, 0xf0ece4, 1]];
export const GOATS = [
  [0xf1ece2, 0xe8e0d2, 0], [0x1c1917, 0x0f0d0c, 0], [0x7b4b2a, 0x2a1d15, 0], [0x1a1716, 0xf0ebe2, 1], [0x8a5532, 0xf1ece4, 1], [0x1d1a18, 0xa8743f, 3],
  [0x9a5a30, 0xf3eee6, 2], [0xe9e2d4, 0x6e4a30, 1], [0x5a3d2b, 0xc79a6a, 3]];

// the coat shader. coatA = base colour + pattern, coatB = second colour + seed (both per copy). `size` sets where knees, the head
// and the muzzle are for this animal's proportions.
export function coatMaterial(coatA, coatB, size, { graze = false, reduced = false } = {}) {
  const A = instancedBufferAttribute(coatA), B = instancedBufferAttribute(coatB), p = positionGeometry, part = attribute("part", "float");
  const base = A.xyz, two = B.xyz, type = A.w, seed = vec3(B.w.mul(17.31), B.w.mul(7.13), B.w.mul(3.77));
  const n = mx_noise_float(p.mul(size.patch).add(seed)).add(mx_noise_float(p.mul(size.patch * 3.1).add(seed)).mul(0.3));
  const patch = smoothstep(0.0, 0.08, n);
  const legLow = smoothstep(size.knee + 0.06, size.knee - 0.06, p.y);
  const belly = smoothstep(-0.35, -0.8, normalGeometry.y).mul(smoothstep(size.knee + 0.25, size.knee + 0.05, p.y).oneMinus());
  const face = smoothstep(size.head, size.head + 0.08, p.x).mul(smoothstep(-0.1, 0.5, normalGeometry.x));
  const muzzle = smoothstep(size.muzzle - 0.1, size.muzzle, p.x);
  const isT = (k) => float(1).sub(step(0.5, abs(type.sub(k))));
  const solid = mix(mix(mix(base, two, legLow.mul(0.85)), two, muzzle.mul(0.6)), base.mul(1.18), belly.mul(0.4));
  const pied = mix(mix(mix(base, two, patch), two, legLow), two, belly.mul(0.7));
  const blaze = mix(base, two, max(max(face.mul(0.95), belly.mul(0.85)), legLow.mul(0.6)));
  const tan = mix(base, two, max(max(legLow, muzzle.mul(0.8)), belly.mul(0.4)));
  const stripes = smoothstep(0.42, 0.68, sin(p.x.mul(size.stripe || 1).add(n.mul(3.0)).add(p.y.mul(9))).mul(0.5).add(0.5));
  const tabby = mix(mix(base, two, stripes.mul(0.85)), base.mul(1.35), belly.mul(0.7));
  let coat = solid.mul(isT(0)).add(pied.mul(isT(1))).add(blaze.mul(isT(2))).add(tan.mul(isT(3))).add(tabby.mul(isT(4)));
  coat = coat.mul(mx_noise_float(p.mul(size.grain).add(seed)).mul(0.1).add(0.93));                     // hair: a fine, uneven grain
  const isP = (k) => float(1).sub(step(0.5, abs(part.sub(k))));
  const pink = isT(2).add(isT(1).mul(step(0.6, two.x)));                                                // pale-faced animals have pink noses
  const nose = mix(vec3(0.06, 0.05, 0.05), vec3(0.5, 0.33, 0.31), pink.clamp(0, 1).mul(muzzle));
  let c = coat.mul(float(1).sub(isP(1)).sub(isP(2)).sub(isP(3)).sub(isP(4)).sub(isP(5)).sub(isP(6)));
  c = c.add(vec3(0.045, 0.04, 0.035).mul(isP(1))).add(nose.mul(isP(2))).add(mix(vec3(0.62, 0.56, 0.45), vec3(0.2, 0.18, 0.15), smoothstep(0.3, 1, abs(p.z).div(size.hornZ))).mul(isP(3)))
    .add(vec3(0.015, 0.012, 0.01).mul(isP(4))).add(vec3(0.62, 0.42, 0.38).mul(isP(5))).add(base.mul(0.35).mul(isP(6)));
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.8, metalness: 0 });
  m.colorNode = c;
  m.roughnessNode = float(0.8).sub(isP(2).mul(0.45)).sub(isP(4).mul(0.7)).sub(isP(3).mul(0.3)).sub(isP(1).mul(0.2));
  m.sheen = 1; m.sheenNode = coat.mul(0.55).add(0.08); m.sheenRoughnessNode = float(0.55);                   // the soft light along the edge of a coat
  if (graze && !reduced) {                                    // now and then a standing animal lowers its head to the ground and lifts it again
    const ph = hash(instanceIndex).mul(Math.PI * 2), w = smoothstep(size.head - 0.6, size.head + 0.1, p.x);
    const g = sin(time.mul(0.45).add(ph)).mul(0.5).add(0.5).pow(4);
    m.positionNode = positionLocal.sub(vec3(0, w.mul(g).mul(p.x.sub(size.head - 0.6)).mul(1.15), 0));
  }
  return m;
}
export const COW_SIZE = { patch: 1.7, grain: 34, knee: 0.42, head: 1.12, muzzle: 1.6, hornZ: 0.19 };
export const CAT_SIZE = { patch: 9, grain: 140, knee: 0.09, head: 0.2, muzzle: 0.34, hornZ: 1, stripe: 70 };
export const GOAT_SIZE = { patch: 3.2, grain: 60, knee: 0.22, head: 0.5, muzzle: 0.77, hornZ: 0.075 };

// copies: places them, gives each a coat (cycling a palette, with a seed and a slight change of shade), returns the InstancedMesh
export function herd(geo, spots, palette, size, opts, rng) {
  const n = spots.length, A = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), Bv = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  const mesh = new THREE.InstancedMesh(geo, coatMaterial(A, Bv, size, opts), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), c1 = new THREE.Color(), c2 = new THREE.Color();
  spots.forEach(([x, z, r, s = 1], i) => {
    m.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r), new THREE.Vector3(s, s, s)); mesh.setMatrixAt(i, m);
    const [a, b, t] = palette[i % palette.length], k = 0.92 + rng() * 0.16;
    c1.setHex(a).multiplyScalar(k); c2.setHex(b); A.setXYZW(i, c1.r, c1.g, c1.b, t); Bv.setXYZW(i, c2.r, c2.g, c2.b, rng() * 100);
  });
  mesh.castShadow = mesh.receiveShadow = true; return mesh;
}
