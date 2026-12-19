/* Parts shared by the 3D journey: the detailed date palm, roots on the cut, the soil texture
   with salt haze per quarter of the root zone, and number labels. Moved here from the first
   root-zone explorer (scene.js), unchanged in what they show. Scene units; not to scale. */
import {
  Mesh, Group, PlaneGeometry, CylinderGeometry, SphereGeometry, TubeGeometry, CatmullRomCurve3, Vector3,
  MeshStandardMaterial, CanvasTexture, SRGBColorSpace, InstancedMesh, Object3D, Color, MathUtils, DoubleSide,
  Sprite, SpriteMaterial, RepeatWrapping,
} from "three";

export const W = 7, RZ = 3.2, BELOW = 1.1, Q = RZ / 4; // root zone 0..-3.2, drainage to -4.3
export const BOTTOM = -(RZ + BELOW);

// How much salt to draw for a soil salt (ECe, dS/m), 0..1: little up to about 6, where palms hardly suffer, then quickly more.
export const saltLook = (e) => Math.pow(MathUtils.clamp((e - 2) / 22, 0, 1), 1.5);

export function soilCanvas() {
  // Base: sandy soil, slightly darker and redder with depth, with grains. Drawn once.
  const w = 1024, h = Math.round(w * (RZ + BELOW) / W);
  const base = document.createElement("canvas"); base.width = w; base.height = h;
  const g = base.getContext("2d");
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, "#c98d55"); gr.addColorStop(0.72, "#b07440"); gr.addColorStop(1, "#946039");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  let s = 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 14000; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "255,236,200" : "70,40,20"},${0.05 + r() * 0.12})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2.2, 1 + r() * 2.2);
  }
  const face = document.createElement("canvas"); face.width = w; face.height = h;
  const f = face.getContext("2d");
  const rzH = h * RZ / (RZ + BELOW), qH = rzH / 4;
  function paintSalt(layers) {
    f.drawImage(base, 0, 0);
    layers.forEach((e, i) => {
      const a = 0.03 + saltLook(e) * 0.8;      // white haze grows with the quarter's salt
      f.fillStyle = `rgba(255,252,240,${a.toFixed(3)})`;
      f.fillRect(0, i * qH, w, qH);
    });
    f.strokeStyle = "rgba(255,255,255,.55)"; f.setLineDash([10, 8]); f.lineWidth = 2;
    for (let i = 1; i <= 4; i++) { f.beginPath(); f.moveTo(0, i * qH); f.lineTo(w, i * qH); f.stroke(); }
    f.setLineDash([]);
    f.fillStyle = "rgba(40,24,12,.18)"; f.fillRect(0, rzH, w, h - rzH); // below the roots
  }
  paintSalt([0, 0, 0, 0]);
  return { base, face, paintSalt };
}

export function label(text) {
  const c = document.createElement("canvas"); c.width = 64; c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(36,23,15,.85)"; g.beginPath(); g.arc(32, 32, 28, 0, 6.29); g.fill();
  g.fillStyle = "#fff"; g.font = "700 34px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, 32, 34);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  const sp = new Sprite(new SpriteMaterial({ map: t, depthTest: false }));
  sp.scale.set(0.42, 0.42, 1);
  return sp;
}

export function buildPalm(lite) {
  const g = new Group();
  // Trunk: tapered, with leaf-base rings.
  const H = 3.4;
  const tg = new CylinderGeometry(0.17, 0.24, H, lite ? 10 : 18, lite ? 24 : 60);
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i), k = 1 + 0.09 * Math.max(0, Math.sin((y + H / 2) * 9));
    tp.setX(i, tp.getX(i) * k); tp.setZ(i, tp.getZ(i) * k);
  }
  tg.computeVertexNormals();
  const bark = barkTexture(); bark.repeat.set(2, 6);
  const trunk = new Mesh(tg, new MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 1.5, roughness: 1 }));
  trunk.position.y = H / 2; trunk.castShadow = true;
  g.add(trunk);

  const crown = new Group(); crown.position.y = H; g.add(crown);
  const frondMat = new MeshStandardMaterial({ color: 0x5f9442, roughness: 0.75, side: DoubleSide, emissive: 0x16240c, emissiveIntensity: 0.6 });
  const FR = lite ? 12 : 18, LEAF = lite ? 16 : 30;
  const leafGeo = new PlaneGeometry(0.07, 0.62); leafGeo.translate(0, 0.31, 0);
  const leaves = new InstancedMesh(leafGeo, frondMat, FR * LEAF * 2);
  leaves.castShadow = true;
  const spineMat = new MeshStandardMaterial({ color: 0x6f8b3c, roughness: 0.8 });
  const o = new Object3D(); let n = 0;
  for (let f = 0; f < FR; f++) {
    const az = (f / FR) * Math.PI * 2 + (f % 2) * 0.2;
    const up = f < FR / 3 ? 0.9 : f < (2 * FR) / 3 ? 0.35 : -0.25; // upper, middle, drooping fronds
    const len = 2.2 + (f % 3) * 0.25;
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const s = k / 8, r = s * len;
      pts.push(new Vector3(Math.cos(az) * r, Math.sin(up) * r - 0.55 * s * s * len * 0.5, Math.sin(az) * r));
    }
    const curve = new CatmullRomCurve3(pts);
    const spine = new Mesh(new TubeGeometry(curve, 16, 0.025, 5, false), spineMat);
    spine.castShadow = true; crown.add(spine);
    for (let k = 0; k < LEAF; k++) {
      const s = 0.12 + (k / LEAF) * 0.86, p0 = curve.getPointAt(s), tan = curve.getTangentAt(s);
      for (const side of [-1, 1]) {
        o.position.copy(p0);
        o.lookAt(p0.clone().add(tan));
        o.rotateX(Math.PI / 2);
        o.rotateZ(side * 1.05);
        o.rotateX(-0.35);
        o.scale.set(1, 1 - s * 0.55, 1);
        o.updateMatrix();
        leaves.setMatrixAt(n++, o.matrix);
      }
    }
  }
  leaves.count = n; crown.add(leaves);

  // Date bunches: number shown follows the expected harvest.
  const dateMat = new MeshStandardMaterial({ color: 0xb5651d, roughness: 0.55 });
  const bunches = [];
  for (let b = 0; b < 6; b++) {
    const bg = new Group(), az = b * 1.05;
    bg.position.set(Math.cos(az) * 0.35, -0.35, Math.sin(az) * 0.35);
    for (let k = 0; k < (lite ? 10 : 22); k++) {
      const d = new Mesh(new SphereGeometry(0.045, 6, 5), dateMat);
      d.position.set((Math.random() - 0.5) * 0.25, -Math.random() * 0.45, (Math.random() - 0.5) * 0.25);
      d.scale.y = 1.4; bg.add(d);
    }
    crown.add(bg); bunches.push(bg);
  }

  // h: the model's harvest, 0..1. The drawing spreads 50..90 % over the whole range from dry to green, so that a difference a
  // farmer would care about (68 % against 86 %) can be seen at a glance: colour, droop, bare lower fronds and fewer dates.
  const GREEN = new Color(0x4c9a34), YELLOW = new Color(0xd0a53a), DRY = new Color(0x8c5a2b), full = n;
  g.userData.setHealth = (h) => {
    const v = MathUtils.clamp((h - 0.5) / 0.4, 0, 1), c = v > 0.5 ? YELLOW.clone().lerp(GREEN, (v - 0.5) * 2) : DRY.clone().lerp(YELLOW, v * 2);
    frondMat.color.copy(c); frondMat.emissive.copy(c); frondMat.emissiveIntensity = 0.42;          // some light of its own: the sun stands behind the palms
    spineMat.color.copy(c).multiplyScalar(0.85);
    leaves.count = Math.round(full * (0.6 + 0.4 * v));                                               // the lowest fronds lose their leaves first
    const s = 0.84 + 0.16 * v; crown.scale.set(s, s * (0.72 + 0.28 * v), s);
    bunches.forEach((b, i) => (b.visible = i < Math.round(v * bunches.length)));
    crown.rotation.x = (1 - v) * 0.1;
  };
  g.userData.sway = (t) => { crown.rotation.z = Math.sin(t * 0.8) * 0.025; crown.rotation.y = Math.sin(t * 0.35) * 0.05; };
  return g;
}

export function buildRoots(lite) {
  const g = new Group();
  const mat = new MeshStandardMaterial({ color: 0xe8d3b0, roughness: 0.9 });
  let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const COUNT = lite ? 26 : 54;
  for (let i = 0; i < COUNT; i++) {
    // Deeper roots are fewer (40-30-20-10): pick the end depth from that pattern.
    const u = r(); const q = u < 0.4 ? 0 : u < 0.7 ? 1 : u < 0.9 ? 2 : 3;
    const endY = -Q * q - r() * Q;
    const startX = 0.4 + (r() - 0.5) * 0.4;
    const endX = startX + (r() * 2 - 1) * (1.2 + (-endY) * 0.55);
    const pts = [new Vector3(startX, -0.02, 0.03)];
    const steps = 5;
    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      pts.push(new Vector3(MathUtils.lerp(startX, endX, f) + (r() - 0.5) * 0.18, endY * f + (r() - 0.5) * 0.06, 0.03 + r() * 0.03));
    }
    const tube = new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), lite ? 10 : 20, 0.012 + 0.018 * (1 - q / 4), 4, false), mat);
    g.add(tube);
  }
  return g;
}

// ---------------- procedural textures (drawn in the browser: nothing extra to download) ----------------
function tileCanvas(size, draw) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  draw(c.getContext("2d"), size);
  return c;
}
const rand = (seed) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

/** Wind ripples in sand, as a tiling normal map (height field -> normals). */
export function sandNormalTexture(size = 256) {
  const r = rand(11), H = new Float32Array(size * size);
  const waves = Array.from({ length: 5 }, () => ({ a: 0.35 + r() * 0.3, f: 6 + Math.floor(r() * 5), p: r() * 6.28, w: 0.5 + r() * 0.5 }));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let h = 0;
    for (const v of waves) {
      // integer frequencies along x and y keep the tile seamless
      const t = ((x * Math.round(v.f * Math.cos(v.a))) + (y * Math.round(v.f * Math.sin(v.a)))) / size * Math.PI * 2 + v.p;
      h += v.w * Math.pow(0.5 + 0.5 * Math.sin(t), 2.2); // sharp crests, soft troughs, like real ripples
    }
    H[y * size + x] = h + (r() - 0.5) * 0.25; // grain
  }
  const c = tileCanvas(size, (g) => {
    const img = g.createImageData(size, size), d = img.data;
    const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.6, dy = (at(x, y + 1) - at(x, y - 1)) * 1.6;
      const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
      d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (-dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; return t;
}

/** Date palm bark: the diamond pattern left by old leaf bases. Colour map, also used as a bump map. */
export function barkTexture() {
  const c = tileCanvas(128, (g, s) => {
    g.fillStyle = "#8a6a48"; g.fillRect(0, 0, s, s);
    const r = rand(23);
    for (let row = -1; row < 9; row++) for (let k = -1; k < 5; k++) {
      const x = k * 32 + (row % 2 ? 16 : 0), y = row * 16;
      const gr = g.createLinearGradient(x, y, x, y + 16);
      gr.addColorStop(0, "#a5825c"); gr.addColorStop(0.7, "#7a5a3a"); gr.addColorStop(1, "#4e3824");
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 15, y + 8); g.lineTo(x, y + 16); g.lineTo(x - 15, y + 8); g.closePath(); g.fill();
      g.fillStyle = `rgba(255,235,200,${0.05 + r() * 0.08})`; g.fillRect(x - 6, y + 3, 12, 2);
    }
  });
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; return t;
}

/** A frond seen flat: leaflet stripes along a spine. Opaque (no cut-out), so crowns stay solid at a distance;
    the frond's outline comes from its geometry. White-ish so each palm's own colour tints it. */
export function frondTexture() {
  const c = document.createElement("canvas"); c.width = 64; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#cfd9b8"; g.fillRect(0, 0, 64, 256);
  g.lineCap = "round";
  for (let y = 4; y < 256; y += 6) {
    const s = y / 256;
    for (const side of [-1, 1]) {
      g.strokeStyle = side < 0 ? "#f2f6e6" : "#dfe8cb"; g.lineWidth = 3.4 * (1 - s * 0.3);
      g.beginPath(); g.moveTo(32, y); g.lineTo(32 + side * 34, y - 12); g.stroke();
      g.strokeStyle = "rgba(60,80,30,.35)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(32, y + 2.5); g.lineTo(32 + side * 34, y - 9.5); g.stroke();
    }
  }
  g.fillStyle = "#b9a66a"; g.fillRect(30, 0, 4, 256);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

/** A soft round shadow, for contact shadows under palms and buildings (cheap, works without shadow maps). */
export function blobTexture() {
  const c = tileCanvas(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, "rgba(60,32,12,.55)"); gr.addColorStop(0.55, "rgba(60,32,12,.25)"); gr.addColorStop(1, "rgba(60,32,12,0)");
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  return new CanvasTexture(c);
}

/** A text label as a sprite that stays the same size on screen (for the two halves of the root-zone fork). */
export function textSprite(text, { bg = "rgba(24,18,12,.82)", fg = "#fff", dir = "ltr" } = {}) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  const font = "700 44px system-ui, 'Noto Sans', 'Noto Nastaliq Urdu', sans-serif";
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 56, h = 84;
  c.width = w; c.height = h;
  g.font = font; g.direction = dir;
  g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, h, 42); g.fill();
  g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, h / 2 + 2);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  const sp = new Sprite(new SpriteMaterial({ map: t, depthTest: false, sizeAttenuation: false }));
  sp.userData.aspect = w / h;
  sp.renderOrder = 10;
  return sp;
}
