/* Root-zone explorer: a 3D soil pit under a date palm.
   Source file; bundled to site/assets/rootzone.js by scripts/3d/build.sh (esbuild, three.js r187).

   The science (mirrors src/advisor/engine/rootzone.py, which is unit-tested against FAO-29):
   - Average root-zone soil salt ECe = ECw * X, X from FAO-29 Table 3 (equation 8).
   - Salt by depth, FAO-29 Example 2: water entering = ET/(1-LF); quarters take up 40-30-20-10 % of ET;
     soil water EC at the bottom of quarter i = ECw * D / (D - uptake so far), D = 1/(1-LF); ECe = ECsw/2.
   - Yield potential: FAO-29 Table 4 date palm points, linear in between (Maas & Hoffman).
   Surface irrigation only; FAO-29 has no drip equivalent (said on the page).

   What the picture shows: drops of irrigation water sink through the soil. In each quarter the roots
   take up their share; a drop that is taken up leaves its salt behind as a crystal. Only the leaching
   fraction drains below the roots, carrying salt away. More water given -> more drains -> less salt.

   Power tiers: full | lite (low memory, low battery, data saver, small screen) | still (reduced motion:
   renders a frame on each change, nothing moves) | static (no WebGL: page shows the image and numbers). */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, HemisphereLight, DirectionalLight, AmbientLight,
  Mesh, Group, BoxGeometry, PlaneGeometry, CylinderGeometry, SphereGeometry, OctahedronGeometry,
  TubeGeometry, CatmullRomCurve3, Vector3, MeshStandardMaterial, CanvasTexture,
  SRGBColorSpace, InstancedMesh, Object3D, BufferGeometry, Float32BufferAttribute, Points, PointsMaterial,
  PCFSoftShadowMap, MathUtils, DoubleSide, Sprite, SpriteMaterial, Clock, BufferAttribute,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { model, UPTAKE } from "./model.js";

// ---------------- scene geometry (scene units; not to scale) ----------------
const W = 7, DEPTH_Z = 3.2, RZ = 3.2, BELOW = 1.1, Q = RZ / 4; // root zone 0..-3.2, drainage to -4.3
const BOTTOM = -(RZ + BELOW);

function tier() {
  const c = navigator.connection || {};
  const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8;
  if (c.saveData || mem <= 4 || cores <= 4 || Math.min(screen.width, screen.height) < 400) return "lite";
  return "full";
}

export function mount(root, S, opts = {}) {
  const canvasBox = root.querySelector(".rz-canvas");
  let t = opts.tier || tier();
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lite = () => t === "lite";

  // ----- renderer -----
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: !lite(), powerPreference: lite() ? "low-power" : "default", alpha: false });
  } catch (_) { root.classList.add("rz-nogl"); return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite() ? 1 : 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = !lite();
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.domElement.setAttribute("aria-hidden", "true");
  canvasBox.prepend(renderer.domElement);

  const scene = new Scene();
  scene.background = skyTexture();
  scene.fog = new Fog(0xf2d9b3, 14, 38);
  const camera = new PerspectiveCamera(42, 1, 0.1, 100);
  const HOME = new Vector3(6.4, 2.6, 13.2), TARGET = new Vector3(0, 0.5, 0);
  camera.position.copy(HOME);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(TARGET);
  controls.enableDamping = !still;
  controls.minDistance = 5; controls.maxDistance = 20;
  controls.minPolarAngle = 0.35; controls.maxPolarAngle = 1.62;
  controls.minAzimuthAngle = -1.1; controls.maxAzimuthAngle = 1.1;
  controls.enablePan = false;
  controls.update();

  // ----- light -----
  scene.add(new HemisphereLight(0xfff4e0, 0x8a5a2b, 1.1));
  scene.add(new AmbientLight(0xffffff, 0.25));
  const sun = new DirectionalLight(0xffe2b0, 2.4);
  sun.position.set(-6, 10, 7);
  sun.castShadow = !lite();
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
  scene.add(sun);

  // ----- ground and soil pit -----
  const soilTex = soilCanvas();
  const sideMat = new MeshStandardMaterial({ map: new CanvasTexture(soilTex.base), roughness: 1 });
  sideMat.map.colorSpace = SRGBColorSpace;
  const pit = new Mesh(new BoxGeometry(W, RZ + BELOW, DEPTH_Z), [sideMat, sideMat, sandTop(), sideMat, sideMat, sideMat]);
  pit.position.set(0, BOTTOM / 2, -DEPTH_Z / 2);
  pit.receiveShadow = true;
  scene.add(pit);

  // Front face = the cut. Its texture shows soil plus the salt in each quarter.
  const faceTex = new CanvasTexture(soilTex.face);
  faceTex.colorSpace = SRGBColorSpace;
  const face = new Mesh(new PlaneGeometry(W, RZ + BELOW), new MeshStandardMaterial({ map: faceTex, roughness: 0.95 }));
  face.position.set(0, BOTTOM / 2, 0.001);
  face.receiveShadow = true;
  scene.add(face);

  // Desert floor around the pit (behind and to the sides; the front stays open as the cut).
  const dune = new Mesh(new PlaneGeometry(60, 40, 60, 40), new MeshStandardMaterial({ color: 0xe3b77d, roughness: 1 }));
  dune.rotation.x = -Math.PI / 2;
  dune.position.set(0, -0.002, -20 - DEPTH_Z);
  const p = dune.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, Math.max(0, (y - 2) * 0.12) * (1.2 + Math.sin(x * 0.35) * 0.6 + Math.cos(y * 0.5 + x * 0.2) * 0.4));
  }
  dune.geometry.computeVertexNormals();
  dune.receiveShadow = true;
  scene.add(dune);
  for (const sx of [-1, 1]) { // side strips level with the pit
    const s = new Mesh(new PlaneGeometry(20, DEPTH_Z), new MeshStandardMaterial({ color: 0xe3b77d, roughness: 1 }));
    s.rotation.x = -Math.PI / 2; s.position.set(sx * (W / 2 + 10), -0.002, -DEPTH_Z / 2); s.receiveShadow = true;
    scene.add(s);
  }

  // Quarter markers on the cut (numbers only, so they read in every language).
  for (let i = 0; i < 4; i++) {
    const sp = label(String(i + 1));
    sp.position.set(-W / 2 - 0.32, -Q * (i + 0.5), 0.05);
    scene.add(sp);
  }

  // ----- palm -----
  const palm = buildPalm(lite());
  palm.position.set(0.4, 0, -0.9);
  scene.add(palm);

  // ----- roots on the cut face (denser near the top: 40-30-20-10) -----
  const roots = buildRoots(lite());
  scene.add(roots);

  // ----- drip line on the surface -----
  const pipe = new Mesh(new CylinderGeometry(0.035, 0.035, W - 0.4, 10), new MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.6 }));
  pipe.rotation.z = Math.PI / 2; pipe.position.set(0, 0.04, 0.35);
  scene.add(pipe);

  // ----- salt crystals (instanced) -----
  const MAXC = lite() ? 500 : 1400;
  const salt = new InstancedMesh(new OctahedronGeometry(0.045, 0),
    new MeshStandardMaterial({ color: 0xfffdf6, roughness: 0.35, metalness: 0, emissive: 0x3a3226, emissiveIntensity: 0.15 }), MAXC);
  salt.count = 0;
  scene.add(salt);
  const crystalSlots = []; // [x, y, z, rot] pre-generated per quarter for stable placement
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let q = 0; q < 4; q++) {
    const list = [];
    for (let k = 0; k < MAXC; k++) list.push([(rnd() * 2 - 1) * (W / 2 - 0.3), -Q * q - rnd() * Q, 0.02 + rnd() * 0.08, rnd() * 6.28, 0.6 + rnd() * 0.8]);
    crystalSlots.push(list);
  }

  // ----- water drops -----
  const N = lite() ? 260 : 900;
  const drops = new Float32Array(N * 3), dropCol = new Float32Array(N * 3);
  const fate = new Float32Array(N), speed = new Float32Array(N);
  const dg = new BufferGeometry();
  dg.setAttribute("position", new BufferAttribute(drops, 3));
  dg.setAttribute("color", new BufferAttribute(dropCol, 3));
  const dropMat = new PointsMaterial({ size: lite() ? 0.09 : 0.07, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false });
  const water = new Points(dg, dropMat);
  scene.add(water);

  let state = model(opts.ecw ?? 6.2, opts.row ?? 1);
  function newFate() {
    // Where this drop ends: taken up in quarter i (share (1-LF)*u_i) or drains (LF).
    const r = Math.random();
    let acc = state.lf;
    if (r < acc) return BOTTOM - 0.4;
    for (let i = 0; i < 4; i++) { acc += (1 - state.lf) * UPTAKE[i]; if (r < acc) return -Q * i - Math.random() * Q; }
    return -Q * 4;
  }
  function seedDrop(i, top) {
    drops[i * 3] = (Math.random() * 2 - 1) * (W / 2 - 0.4);
    drops[i * 3 + 1] = top ? Math.random() * 0.3 : -Math.random() * (RZ + BELOW);
    drops[i * 3 + 2] = 0.06 + Math.random() * 0.06;
    fate[i] = newFate();
    speed[i] = 0.55 + Math.random() * 0.4;
    setDropColour(i);
  }
  const WATER = new Color(0x2f8fc4), DRAIN = new Color(0xe9eef2);
  function setDropColour(i) {
    const c = drops[i * 3 + 1] < -RZ ? DRAIN : WATER;
    dropCol[i * 3] = c.r; dropCol[i * 3 + 1] = c.g; dropCol[i * 3 + 2] = c.b;
  }
  for (let i = 0; i < N; i++) seedDrop(i, false);

  // ----- apply model -----
  let shown = [0, 0, 0, 0];   // crystals currently drawn per quarter (animated toward target)
  function targets() {
    // Crystal density per quarter follows that quarter's ECe. Scale: ECe 32 (FAO-29 max) fills the quarter.
    return state.layers.map((e) => Math.round(Math.min(1, e / 32) * (MAXC / 4)));
  }
  function drawCrystals() {
    const o = new Object3D(); let n = 0;
    for (let q = 0; q < 4; q++) {
      for (let k = 0; k < shown[q]; k++) {
        const [x, y, z, r, s] = crystalSlots[q][k];
        o.position.set(x, y, z); o.rotation.set(r, r * 0.7, 0); o.scale.setScalar(s); o.updateMatrix();
        salt.setMatrixAt(n++, o.matrix);
      }
    }
    salt.count = n; salt.instanceMatrix.needsUpdate = true;
  }
  function paintFace() {
    soilTex.paintSalt(state.layers);
    faceTex.needsUpdate = true;
  }
  function palmHealth() {
    const h = state.yieldPct / 100;
    palm.userData.setHealth(h);
  }

  // ----- render loop (only while visible) -----
  const clock = new Clock();
  let running = false, visible = false, paused = still, raf = 0;
  const FPS_CAP = lite() ? 30 : 60;
  let acc = 0;
  function frame() {
    raf = 0;
    const dt = Math.min(0.05, clock.getDelta());
    acc += dt;
    if (acc < 1 / FPS_CAP - 0.002) { schedule(); return; }
    const step = acc; acc = 0;
    if (!paused) {
      for (let i = 0; i < N; i++) {
        let y = drops[i * 3 + 1] - speed[i] * step;
        if (y <= fate[i]) { seedDrop(i, true); continue; }
        drops[i * 3 + 1] = y;
        if (y < -RZ) setDropColour(i);
      }
      dg.attributes.position.needsUpdate = true; dg.attributes.color.needsUpdate = true;
      const tg = targets();
      let changed = false;
      for (let q = 0; q < 4; q++) if (shown[q] !== tg[q]) { shown[q] += Math.sign(tg[q] - shown[q]) * Math.max(1, Math.round(Math.abs(tg[q] - shown[q]) * 0.08)); changed = true; }
      if (changed) drawCrystals();
      palm.userData.sway(clock.elapsedTime);
    }
    controls.update();
    renderer.render(scene, camera);
    schedule();
  }
  function schedule() { if (running && visible && !document.hidden && !raf) raf = requestAnimationFrame(frame); }
  function renderOnce() { controls.update(); renderer.render(scene, camera); }

  function resize() {
    const r = canvasBox.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.fov = camera.aspect < 1.2 ? 52 : 42;
    camera.updateProjectionMatrix();
    renderOnce();
  }
  new ResizeObserver(resize).observe(canvasBox);
  new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); schedule(); }, { rootMargin: "100px" }).observe(canvasBox);
  document.addEventListener("visibilitychange", schedule);
  controls.addEventListener("change", () => { if (paused) renderOnce(); });

  // Low battery: drop to the lite frame rate (Battery API where available).
  if (navigator.getBattery) navigator.getBattery().then((b) => {
    const check = () => { if (!b.charging && b.level <= 0.2) root.classList.add("rz-lowpower"); };
    check(); b.addEventListener("levelchange", check); b.addEventListener("chargingchange", check);
  }).catch(() => {});

  function set(ecw, row) {
    state = model(ecw, row);
    paintFace(); palmHealth();
    if (paused) { shown = targets(); drawCrystals(); renderOnce(); }
    return state;
  }

  // ----- camera buttons (no drag-only control) -----
  const api = {
    set,
    rotate(dir) { const a = controls.getAzimuthalAngle() + dir * 0.35; orbitTo(a, controls.getPolarAngle(), camera.position.distanceTo(controls.target)); },
    zoom(f) { orbitTo(controls.getAzimuthalAngle(), controls.getPolarAngle(), MathUtils.clamp(camera.position.distanceTo(controls.target) * f, 5, 20)); },
    reset() { camera.position.copy(HOME); controls.target.copy(TARGET); controls.update(); if (paused) renderOnce(); },
    view(name) {
      const v = { palm: [0.25, 1.15, 12], roots: [0.35, 1.45, 7.5], below: [0.2, 1.55, 7.8] }[name];
      if (name === "below") controls.target.set(0, -2.8, 0); else if (name === "roots") controls.target.set(0, -1.4, 0); else controls.target.copy(TARGET);
      orbitTo(v[0], v[1], v[2]);
    },
    pause(p) { paused = p; if (!p) { clock.getDelta(); schedule(); } else renderOnce(); },
    get paused() { return paused; },
    start() { running = true; resize(); set(state.ecw, state.row); shown = targets(); drawCrystals(); schedule(); },
  };
  function orbitTo(az, pol, dist) {
    az = MathUtils.clamp(az, controls.minAzimuthAngle, controls.maxAzimuthAngle);
    pol = MathUtils.clamp(pol, controls.minPolarAngle, controls.maxPolarAngle);
    const t0 = controls.target;
    camera.position.set(t0.x + dist * Math.sin(pol) * Math.sin(az), t0.y + dist * Math.cos(pol), t0.z + dist * Math.sin(pol) * Math.cos(az));
    controls.update(); if (paused) renderOnce();
  }
  return api;
}

// ---------------- builders ----------------
function skyTexture() {
  const c = document.createElement("canvas"); c.width = 4; c.height = 256;
  const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, "#9cc6dc"); gr.addColorStop(0.55, "#f6dcb4"); gr.addColorStop(1, "#f2d9b3");
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

function sandTop() {
  return new MeshStandardMaterial({ color: 0xe6bd85, roughness: 1 });
}

function soilCanvas() {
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
      // White haze grows with the quarter's ECe (0 at ECe 0, full at the FAO-29 maximum, 32).
      const a = Math.min(0.62, (e / 32) * 0.75);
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

function label(text) {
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

function buildPalm(lite) {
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
  const trunk = new Mesh(tg, new MeshStandardMaterial({ color: 0x8a6a48, roughness: 1 }));
  trunk.position.y = H / 2; trunk.castShadow = true;
  g.add(trunk);

  const crown = new Group(); crown.position.y = H; g.add(crown);
  const frondMat = new MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.8, side: DoubleSide });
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

  const GREEN = new Color(0x4f7a3a), BROWN = new Color(0xa8834a);
  g.userData.setHealth = (h) => {
    frondMat.color.copy(GREEN).lerp(BROWN, MathUtils.clamp((1 - h) * 1.6, 0, 1));
    bunches.forEach((b, i) => (b.visible = i < Math.round(h * bunches.length)));
    crown.rotation.x = (1 - h) * 0.12;
  };
  g.userData.sway = (t) => { crown.rotation.z = Math.sin(t * 0.8) * 0.025; crown.rotation.y = Math.sin(t * 0.35) * 0.05; };
  return g;
}

function buildRoots(lite) {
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
