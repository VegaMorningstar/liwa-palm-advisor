/* The 3D journey on the proof page: one camera, four chapters, driven by a progress value u (0..3).
   Source file; bundled with three.js to site/assets/journey/scene.js by scripts/3d/build.sh.

   Chapter 1 (u 0 to 0.75): REAL DATA. Liwa as a slab: Copernicus DEM heights (raised 10 times) under the
     Sentinel-2 composite (true colour, green plants or change since 2019), made by scripts/maps/build_journey.py.
     If those files are missing, chapter 1 shows a plain sand slab instead of inventing data.
   Haze at u = 0.75 hides the switch from the real map to the drawing.
   Chapters 2 to 4 (u 0.75 to 3): A DRAWING, labelled as such on the page. One farm, cut open at the front like
     a slice of cake. Rows of palms, drip lines, a well house, dunes, camels walking on a ridge, houbara
     bustards flying past, a peregrine falcon circling, and at night a flying carpet.
   Chapter 4 looks at the cut under one palm: the FAO-29 root-zone model (model.js, tested against
     src/advisor/engine/rootzone.py): water drops sink, roots take up 40-30-20-10 % of the water by quarter,
     salt crystals build up where water is taken up, and only the leaching fraction drains below the roots.

   Power tiers: full | lite (low memory, few cores, small screen: no shadows, fewer palms and drops, 30 fps).
   The loader (journey.js) decides whether 3D runs at all (WebGL, Lite mode, reduced motion, reader's choice). */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, HemisphereLight, DirectionalLight, PointLight,
  Mesh, Group, BoxGeometry, PlaneGeometry, CylinderGeometry, SphereGeometry, OctahedronGeometry, ConeGeometry,
  RingGeometry, CircleGeometry, Vector3, MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, TextureLoader,
  SRGBColorSpace, InstancedMesh, Object3D, BufferGeometry, BufferAttribute, Points, PointsMaterial,
  MathUtils, DoubleSide, CatmullRomCurve3, ACESFilmicToneMapping, PCFShadowMap, RepeatWrapping, Timer,
  AdditiveBlending,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { model, UPTAKE } from "./model.js";
import { soilCanvas, label, buildPalm, buildRoots, W, RZ, BELOW, Q, BOTTOM } from "./parts.js";

const SPLIT = 0.75; // u where the real map hands over to the drawing (inside the haze)

function tier() {
  const c = navigator.connection || {};
  const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8;
  if (c.saveData || mem <= 4 || cores <= 4 || Math.min(screen.width, screen.height) < 420) return "lite";
  return "full";
}

// Seeded random numbers: the farm looks the same on every visit.
function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

// Give the page a turn between building steps, so building the scene never blocks taps and scrolling for long.
const breathe = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 120 }) : setTimeout(r, 0)));

export async function mount(stage, opts) {
  const t = opts.tier || tier(), lite = t === "lite";
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: !lite, powerPreference: lite ? "low-power" : "high-performance", alpha: false, preserveDrawingBuffer: !!opts.stills });
  } catch (_) { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.setAttribute("aria-hidden", "true");
  stage.prepend(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.08, 1200);
  let night = !!opts.night;

  // ---------------- light ----------------
  const hemi = new HemisphereLight(0xfff1dc, 0x8a5a2b, 1.15);
  const sun = new DirectionalLight(0xffe0b0, 2.6);
  sun.castShadow = !lite;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 160 });
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun, sun.target);
  const lamp = new PointLight(0xffb45a, 0, 26, 1.6); // well house lamp, night only
  scene.add(lamp);

  // =====================================================================
  // CHAPTER 1: Liwa from space (real data)
  // =====================================================================
  const space = new Group(); scene.add(space);
  const base = opts.dataBase;
  let info = null, heights = null;
  try {
    info = await (await fetch(base + "journey.json")).json();
    heights = new Uint16Array(await (await fetch(base + "heights.bin")).arrayBuffer());
  } catch (_) { info = null; }
  const KM_W = info ? info.width_km : 117.7, KM_H = info ? info.height_km : 71.9, EXAG = 10;
  const [GW, GH] = info ? info.grid : [64, 40];
  const tg = new PlaneGeometry(KM_W, KM_H, GW - 1, GH - 1);
  tg.rotateX(-Math.PI / 2);
  const hMin = info ? info.h_min : 0;
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) tp.setY(i, heights ? ((heights[i] / 10 - hMin) / 1000) * EXAG : 0);
  tg.computeVertexNormals();
  const loader = new TextureLoader();
  const tex = {};
  const loadTex = (name) => tex[name] || (tex[name] = new Promise((res) => {
    loader.load(base + name + ".jpg", (tx) => { tx.colorSpace = SRGBColorSpace; tx.anisotropy = lite ? 1 : 8; res(tx); }, undefined, () => res(null));
  }));
  const terrMat = new MeshStandardMaterial({ color: info ? 0xffffff : 0xd9a36a, roughness: 1, metalness: 0 });
  const terrain = new Mesh(tg, terrMat);
  space.add(terrain);
  if (info) {
    const sat = await loadTex("sat");
    if (sat) { terrMat.map = sat; terrMat.needsUpdate = true; }
  }
  // the slab's sides, so the map reads as a solid block of ground
  const slab = new Mesh(new BoxGeometry(KM_W, 3, KM_H), new MeshStandardMaterial({ color: 0x8a5a33, roughness: 1 }));
  slab.position.y = -1.5;
  space.add(slab);
  // the close-up point: a gold ring and a beam of light
  const fu = info ? info.focus_uv : [0.37, 0.48];
  const fIdx = Math.round(fu[1] * (GH - 1)) * GW + Math.round(fu[0] * (GW - 1));
  const FOCUS = new Vector3((fu[0] - 0.5) * KM_W, heights ? ((heights[fIdx] / 10 - hMin) / 1000) * EXAG : 0, (fu[1] - 0.5) * KM_H);
  const ring = new Mesh(new RingGeometry(1.1, 1.5, 48), new MeshBasicMaterial({ color: 0xe8b65a, transparent: true, opacity: 0.95, side: DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.copy(FOCUS).y += 0.08;
  const beam = new Mesh(new CylinderGeometry(0.18, 0.18, 14, 16, 1, true), new MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false }));
  beam.position.copy(FOCUS).y += 7;
  space.add(ring, beam);

  await breathe();
  // =====================================================================
  // CHAPTERS 2-4: one farm (a drawing)
  // =====================================================================
  const farm = new Group(); farm.visible = false; scene.add(farm);
  const R = rng(17);
  const FARM_X = 44, FARM_Z0 = -2, FARM_Z1 = -78, SP = 5.5;

  // Dune height around the farm (flat inside the farm and next to the cut).
  function duneY(x, z) {
    const fx = Math.max(0, Math.abs(x) - 54) / 30, fz = Math.max(0, -z - 90) / 30;
    const k = Math.min(1, Math.max(fx, fz));
    if (k <= 0) return 0;
    const ridge = 7 * Math.pow(Math.abs(Math.sin(x * 0.045 + z * 0.02)), 0.7) + 3 * Math.sin(z * 0.09 + x * 0.03) + 2 * Math.cos(x * 0.12);
    return k * k * (6 + ridge);
  }
  // ground: only behind the cut (z <= 0), so the front shows the soil like a slice of cake
  const GSX = lite ? 70 : 140, GSZ = lite ? 50 : 100;
  const gg = new PlaneGeometry(420, 300, GSX, GSZ);
  gg.rotateX(-Math.PI / 2);
  gg.translate(0, 0, -150);
  const gp = gg.attributes.position, gcol = new Float32Array(gp.count * 3);
  const SAND = new Color(0xe2b47c), SAND2 = new Color(0xd39c62), SOIL = new Color(0xa97a4e), c = new Color();
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    const y = duneY(x, z);
    gp.setY(i, y);
    const inFarm = Math.abs(x) < FARM_X + 3 && z < FARM_Z0 + 1 && z > FARM_Z1 - 3;
    c.copy(SAND).lerp(SAND2, MathUtils.clamp(y / 14 + R() * 0.25, 0, 1));
    if (inFarm) c.copy(SOIL).lerp(SAND, 0.25 + R() * 0.2);
    gcol[i * 3] = c.r; gcol[i * 3 + 1] = c.g; gcol[i * 3 + 2] = c.b;
  }
  gg.setAttribute("color", new BufferAttribute(gcol, 3));
  gg.computeVertexNormals();
  const ground = new Mesh(gg, new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  ground.receiveShadow = true;
  farm.add(ground);

  // the cut: a soil wall along the whole front, with the root-zone window under the hero palm
  const soil = soilCanvas();
  const wallTex = new CanvasTexture(soil.base); wallTex.colorSpace = SRGBColorSpace;
  wallTex.wrapS = RepeatWrapping; wallTex.repeat.set(420 / W, 1);
  const wall = new Mesh(new PlaneGeometry(420, RZ + BELOW), new MeshStandardMaterial({ map: wallTex, roughness: 1 }));
  wall.position.set(0, BOTTOM / 2, 0);
  farm.add(wall);
  const under = new Mesh(new PlaneGeometry(420, 60), new MeshBasicMaterial({ color: 0x3a2416 }));
  under.position.set(0, BOTTOM - 30, -0.01); farm.add(under);
  const faceTex = new CanvasTexture(soil.face); faceTex.colorSpace = SRGBColorSpace;
  const face = new Mesh(new PlaneGeometry(W, RZ + BELOW), new MeshStandardMaterial({ map: faceTex, roughness: 0.95 }));
  face.position.set(0, BOTTOM / 2, 0.004);
  farm.add(face);
  for (let i = 0; i < 4; i++) { const sp = label(String(i + 1)); sp.position.set(-W / 2 - 0.32, -Q * (i + 0.5), 0.05); farm.add(sp); }

  // hero palm (detailed) above the window, roots on the cut
  const hero = buildPalm(lite);
  hero.position.set(0.4, 0, -0.9);
  hero.traverse((o) => { if (o.isMesh) o.castShadow = !lite; });
  farm.add(hero);
  const roots = buildRoots(lite);
  farm.add(roots);

  await breathe();
  // farm palms: instanced trunks and crowns
  function crownGeo() {
    const parts = [];
    const n = 9;
    for (let k = 0; k < n; k++) {
      const g = new PlaneGeometry(0.55, 2.5, 2, 6);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) + 1.25, s = y / 2.5; // 0 at base, 1 at tip
        p.setX(i, p.getX(i) * (1 - s * 0.75));
        p.setZ(i, -0.9 * s * s);            // droop
        p.setY(i, y * 0.9);
      }
      g.rotateX(-0.55 - (k % 3) * 0.35);
      g.rotateY((k / n) * Math.PI * 2);
      parts.push(g);
    }
    const m = mergeGeometries(parts); m.computeVertexNormals(); return m;
  }
  const palms = [];
  for (let ix = -FARM_X; ix <= FARM_X + 0.01; ix += SP) {
    for (let iz = -0.9; iz > FARM_Z1; iz -= SP) {
      if (Math.abs(ix) < 0.5 && iz > -2) continue; // the hero palm stands here
      if (lite && R() < 0.35) continue;
      palms.push([ix + (R() - 0.5) * 0.5, iz + (R() - 0.5) * 0.5, 0.85 + R() * 0.35, R() * 6.28, R()]);
    }
  }
  const trunkGeo = new CylinderGeometry(0.15, 0.24, 3.4, 7, 4); trunkGeo.translate(0, 1.7, 0);
  const trunks = new InstancedMesh(trunkGeo, new MeshStandardMaterial({ color: 0x8a6a48, roughness: 1, flatShading: true }), palms.length);
  const crowns = new InstancedMesh(crownGeo(), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: DoubleSide, flatShading: true }), palms.length);
  trunks.castShadow = crowns.castShadow = !lite; trunks.receiveShadow = true;
  const o = new Object3D(), GREEN = new Color(0x4f7a3a), GREEN2 = new Color(0x6e9a45), DRY = new Color(0x9c8a4a);
  palms.forEach(([x, z, s, r, h], i) => {
    o.position.set(x, 0, z); o.rotation.set(0, r, 0); o.scale.set(s, s, s); o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    o.position.y = 3.4 * s; o.updateMatrix();
    crowns.setMatrixAt(i, o.matrix);
    c.copy(GREEN).lerp(GREEN2, h); if (h > 0.93) c.lerp(DRY, 0.6);
    crowns.setColorAt(i, c);
  });
  farm.add(trunks, crowns);

  // drip lines along each column of palms
  const nLines = Math.round((2 * FARM_X) / SP) + 1;
  const drip = new InstancedMesh(new BoxGeometry(0.07, 0.07, -FARM_Z1), new MeshStandardMaterial({ color: 0x222222, roughness: 0.6 }), nLines);
  for (let k = 0; k < nLines; k++) { o.position.set(-FARM_X + k * SP + 0.35, 0.04, FARM_Z1 / 2); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); drip.setMatrixAt(k, o.matrix); }
  farm.add(drip);

  // well house, tank and a few green shrubs (ghaf-like trees) for shade
  const house = new Group();
  const white = new MeshStandardMaterial({ color: 0xeee4d3, roughness: 0.9, flatShading: true });
  const walls = new Mesh(new BoxGeometry(3.6, 2.6, 3.2), white); walls.position.y = 1.3;
  const roof = new Mesh(new BoxGeometry(4.0, 0.25, 3.6), new MeshStandardMaterial({ color: 0xb9773f, roughness: 0.9 })); roof.position.y = 2.72;
  const door = new Mesh(new PlaneGeometry(0.9, 1.7), new MeshStandardMaterial({ color: 0x1f6f6a, roughness: 0.8 })); door.position.set(-0.6, 0.85, 1.61);
  const tank = new Mesh(new CylinderGeometry(1.1, 1.1, 1.6, 20), new MeshStandardMaterial({ color: 0x5f87a8, roughness: 0.5, metalness: 0.2 })); tank.position.set(2.9, 3.6, -0.4);
  const stand = new Mesh(new BoxGeometry(1.8, 2.8, 1.8), new MeshStandardMaterial({ color: 0x6e5a48, roughness: 1, wireframe: false })); stand.position.set(2.9, 1.4, -0.4);
  [walls, roof, tank, stand].forEach((m) => { m.castShadow = !lite; m.receiveShadow = true; });
  house.add(walls, roof, door, tank, stand);
  house.position.set(FARM_X + 7, 0, -6);
  farm.add(house);
  lamp.position.set(FARM_X + 6.4, 2.4, -4.2);
  const shrubMat = new MeshStandardMaterial({ color: 0x6b8f45, roughness: 0.9, flatShading: true });
  for (let k = 0; k < 9; k++) {
    const tr = new Group();
    const top = new Mesh(new SphereGeometry(1.3 + R() * 0.8, 7, 5), shrubMat); top.scale.y = 0.62; top.position.y = 2.1;
    const st = new Mesh(new CylinderGeometry(0.12, 0.18, 2.1, 5), trunks.material); st.position.y = 1;
    tr.add(top, st); tr.position.set(FARM_X + 4 + R() * 9, 0, -12 - k * 7 - R() * 3);
    top.castShadow = !lite; farm.add(tr);
  }

  await breathe();
  // camels: low-poly, walking along a ridge behind the farm
  const furMat = new MeshStandardMaterial({ color: 0xc8915a, roughness: 0.85, flatShading: true });
  function camelMesh() {
    const g = new Group();
    const body = new Mesh(new SphereGeometry(1, 9, 7), furMat); body.scale.set(1.25, 0.62, 0.5); body.position.y = 2.05;
    const hump = new Mesh(new SphereGeometry(0.62, 8, 6), furMat); hump.scale.set(1, 0.9, 0.8); hump.position.set(-0.05, 2.62, 0);
    const neckG = new Group(); neckG.position.set(1.05, 2.25, 0);
    const neck = new Mesh(new CylinderGeometry(0.16, 0.26, 1.35, 6), furMat); neck.position.set(0.3, 0.45, 0); neck.rotation.z = -0.62;
    const head = new Mesh(new BoxGeometry(0.62, 0.3, 0.28), furMat); head.position.set(0.82, 0.95, 0);
    neckG.add(neck, head);
    const tail = new Mesh(new CylinderGeometry(0.04, 0.06, 0.7, 4), furMat); tail.position.set(-1.25, 1.85, 0); tail.rotation.z = 0.35;
    g.add(body, hump, neckG, tail);
    const legs = [];
    for (const [lx, lz] of [[0.78, 0.22], [0.78, -0.22], [-0.82, 0.22], [-0.82, -0.22]]) {
      const pivot = new Group(); pivot.position.set(lx, 1.75, lz);
      const leg = new Mesh(new CylinderGeometry(0.09, 0.07, 1.75, 5), furMat); leg.position.y = -0.875;
      pivot.add(leg); g.add(pivot); legs.push(pivot);
    }
    g.traverse((m) => { if (m.isMesh) m.castShadow = !lite; });
    g.userData = { legs, neckG };
    return g;
  }
  const camels = [0, 1, 2].map((k) => { const m = camelMesh(); if (k === 2) m.scale.setScalar(0.62); farm.add(m); return { m, off: k === 0 ? 0 : k === 1 ? -6.5 : -11 }; });

  // birds: a small flock of houbara bustards and one peregrine falcon
  function birdMesh(colBody, colWing, span) {
    const g = new Group();
    const body = new Mesh(new OctahedronGeometry(0.35, 0), new MeshStandardMaterial({ color: colBody, roughness: 0.8, flatShading: true }));
    body.scale.set(1.9, 0.55, 0.55);
    const wingGeo = new BufferGeometry();
    wingGeo.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, -0.35, 0, span, 0.45, 0, 0.12]), 3));
    wingGeo.computeVertexNormals();
    const wm = new MeshStandardMaterial({ color: colWing, roughness: 0.9, side: DoubleSide, flatShading: true });
    const wl = new Mesh(wingGeo, wm), wr = new Mesh(wingGeo, wm); wr.scale.z = -1;
    g.add(body, wl, wr);
    g.userData = { wl, wr };
    return g;
  }
  const flock = Array.from({ length: lite ? 3 : 5 }, (_, k) => { const b = birdMesh(0xd8b57e, 0x3a2f25, 1.3); b.userData.k = k; farm.add(b); return b; });
  const falcon = birdMesh(0x4a5866, 0x39444f, 1.9); falcon.scale.setScalar(1.2); farm.add(falcon);

  // night: stars, a crescent moon and a flying carpet
  const starsGeo = new BufferGeometry(), SN = lite ? 500 : 1400, sp = new Float32Array(SN * 3);
  for (let i = 0; i < SN; i++) {
    const th = R() * Math.PI * 2, ph = Math.acos(1 - R() * 0.9), r = 600;
    sp[i * 3] = r * Math.sin(ph) * Math.cos(th); sp[i * 3 + 1] = r * Math.cos(ph); sp[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  starsGeo.setAttribute("position", new BufferAttribute(sp, 3));
  const stars = new Points(starsGeo, new PointsMaterial({ color: 0xfff6e0, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
  scene.add(stars);
  const moon = new Mesh(new CircleGeometry(14, 40), new MeshBasicMaterial({ color: 0xfff1cc, fog: false }));
  const moonCut = new Mesh(new CircleGeometry(13, 40), new MeshBasicMaterial({ color: 0x15173f, fog: false }));
  moon.position.set(-160, 190, -420); moonCut.position.set(-152, 195, -419); moon.lookAt(0, 0, 0); moonCut.lookAt(0, 0, 0);
  scene.add(moon, moonCut);
  const carpetCv = document.createElement("canvas"); carpetCv.width = 256; carpetCv.height = 128;
  { const g = carpetCv.getContext("2d"); g.fillStyle = "#8E2A1E"; g.fillRect(0, 0, 256, 128); g.fillStyle = "#24170F"; g.fillRect(0, 0, 256, 14); g.fillRect(0, 114, 256, 14);
    g.fillStyle = "#F3E6CF"; for (let k = 0; k < 8; k++) { g.beginPath(); const x = 16 + k * 32; g.moveTo(x, 40); g.lineTo(x + 14, 64); g.lineTo(x, 88); g.lineTo(x - 14, 64); g.fill(); }
    g.strokeStyle = "#E8B65A"; g.lineWidth = 3; g.strokeRect(6, 20, 244, 88); }
  const carpetTex = new CanvasTexture(carpetCv); carpetTex.colorSpace = SRGBColorSpace;
  const carpetGeo = new PlaneGeometry(4.2, 2.2, 16, 4); carpetGeo.rotateX(-Math.PI / 2);
  const carpetBase = carpetGeo.attributes.position.array.slice();
  const carpet = new Mesh(carpetGeo, new MeshStandardMaterial({ map: carpetTex, side: DoubleSide, roughness: 0.9, emissive: 0x2a0d08, emissiveIntensity: 0.4 }));
  farm.add(carpet);

  await breathe();
  // ---------------- root zone: water drops and salt crystals in the window ----------------
  const MAXC = lite ? 500 : 1400;
  const salt = new InstancedMesh(new OctahedronGeometry(0.045, 0),
    new MeshStandardMaterial({ color: 0xfffdf6, roughness: 0.35, emissive: 0x3a3226, emissiveIntensity: 0.15 }), MAXC);
  salt.count = 0; farm.add(salt);
  const slots = [];
  for (let q = 0; q < 4; q++) {
    const list = [];
    for (let k = 0; k < MAXC; k++) list.push([(R() * 2 - 1) * (W / 2 - 0.3), -Q * q - R() * Q, 0.02 + R() * 0.08, R() * 6.28, 0.6 + R() * 0.8]);
    slots.push(list);
  }
  const N = lite ? 260 : 900;
  const drops = new Float32Array(N * 3), dcol = new Float32Array(N * 3), fate = new Float32Array(N), speed = new Float32Array(N);
  const dg = new BufferGeometry();
  dg.setAttribute("position", new BufferAttribute(drops, 3)); dg.setAttribute("color", new BufferAttribute(dcol, 3));
  const water = new Points(dg, new PointsMaterial({ size: lite ? 0.09 : 0.07, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
  farm.add(water);
  let state = model(opts.ecw ?? 6.2, opts.row ?? 1);
  const WATER = new Color(0x2f8fc4), DRAIN = new Color(0xe9eef2);
  function newFate() {
    const r = Math.random(); let acc = state.lf;
    if (r < acc) return BOTTOM - 0.4;
    for (let i = 0; i < 4; i++) { acc += (1 - state.lf) * UPTAKE[i]; if (r < acc) return -Q * i - Math.random() * Q; }
    return -Q * 4;
  }
  function seedDrop(i, top) {
    drops[i * 3] = (Math.random() * 2 - 1) * (W / 2 - 0.4);
    drops[i * 3 + 1] = top ? Math.random() * 0.3 : -Math.random() * (RZ + BELOW);
    drops[i * 3 + 2] = 0.06 + Math.random() * 0.06;
    fate[i] = newFate(); speed[i] = 0.55 + Math.random() * 0.4; colour(i);
  }
  function colour(i) { const cc = drops[i * 3 + 1] < -RZ ? DRAIN : WATER; dcol[i * 3] = cc.r; dcol[i * 3 + 1] = cc.g; dcol[i * 3 + 2] = cc.b; }
  for (let i = 0; i < N; i++) seedDrop(i, false);
  let shown = [0, 0, 0, 0];
  const targets = () => state.layers.map((e) => Math.round(Math.min(1, e / 32) * (MAXC / 4)));
  function drawCrystals() {
    let n = 0;
    for (let q = 0; q < 4; q++) for (let k = 0; k < shown[q]; k++) {
      const [x, y, z, r, s] = slots[q][k];
      o.position.set(x, y, z); o.rotation.set(r, r * 0.7, 0); o.scale.setScalar(s); o.updateMatrix();
      salt.setMatrixAt(n++, o.matrix);
    }
    salt.count = n; salt.instanceMatrix.needsUpdate = true;
  }
  function setRZ(ecw, row) {
    state = model(ecw, row);
    soil.paintSalt(state.layers); faceTex.needsUpdate = true;
    hero.userData.setHealth(state.yieldPct / 100);
    if (paused) { shown = targets(); drawCrystals(); }
    requestFrame();
  }
  soil.paintSalt(state.layers); hero.userData.setHealth(state.yieldPct / 100);
  shown = targets(); drawCrystals();

  // ---------------- sky and theme ----------------
  function skyTex(stops) {
    const cv = document.createElement("canvas"); cv.width = 4; cv.height = 256;
    const g = cv.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
    stops.forEach(([o2, col]) => gr.addColorStop(o2, col)); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const tx = new CanvasTexture(cv); tx.colorSpace = SRGBColorSpace; return tx;
  }
  const SKY = {
    spaceDay: skyTex([[0, "#0b1d3d"], [0.45, "#3d6d9e"], [0.8, "#d9c3a2"], [1, "#f0d6ae"]]),
    spaceNight: skyTex([[0, "#05061a"], [0.6, "#17184a"], [1, "#3b2a55"]]),
    farmDay: skyTex([[0, "#7fb2d6"], [0.55, "#f3d9b3"], [1, "#f6e2c4"]]),
    farmNight: skyTex([[0, "#070826"], [0.55, "#1a1b4b"], [1, "#3b2a55"]]),
  };
  function applyTheme() {
    const inSpace = space.visible;
    scene.background = inSpace ? (night ? SKY.spaceNight : SKY.spaceDay) : (night ? SKY.farmNight : SKY.farmDay);
    scene.fog = inSpace ? new Fog(night ? 0x1a1b4b : 0xe9d3b0, 90, 330) : new Fog(night ? 0x1d1c4a : 0xf2dcb8, 70, 300);
    // space: neutral light, so the satellite colours stay true; farm: warm sun by day, blue moonlight at night
    hemi.color.set(night ? 0x9aa3ff : inSpace ? 0xffffff : 0xfff1dc); hemi.groundColor.set(night ? 0x3a2c4a : inSpace ? 0x777777 : 0x8a5a2b);
    hemi.intensity = night ? 1.1 : inSpace ? 1.3 : 1.15;
    sun.color.set(night ? 0xb4c2ff : inSpace ? 0xffffff : 0xffe0b0); sun.intensity = night ? 1.5 : inSpace ? 1.6 : 2.6;
    sun.position.set(night ? 40 : -45, night ? 60 : 55, night ? -30 : 40);
    lamp.intensity = night && !inSpace ? 40 : 0;
    stars.visible = night; moon.visible = moonCut.visible = night && !inSpace; carpet.visible = night && !inSpace;
    renderer.toneMappingExposure = night ? 1.35 : inSpace ? 0.95 : 1.05;
    requestFrame();
  }

  // ---------------- camera path ----------------
  const v3 = (x, y, z) => new Vector3(x, y, z);
  const F = FOCUS;
  const spacePos = new CatmullRomCurve3([v3(-14, 78, 82), v3(F.x + 18, 34, F.z + 44), v3(F.x + 5, 9, F.z + 12), v3(F.x + 0.6, F.y + 1.6, F.z + 1.4)]);
  const spaceTgt = new CatmullRomCurve3([v3(0, 0, 4), v3(F.x * 0.6, 0, F.z * 0.6), v3(F.x, F.y, F.z), v3(F.x, F.y, F.z)]);
  const farmKeys = [ // u, position, target
    [SPLIT, v3(0, 130, 46), v3(0, 0, -30)],
    [1.0, v3(40, 50, 64), v3(0, 0, -32)],
    [1.55, v3(12, 9, 14), v3(1, 3, -24)],
    [2.0, v3(2.75, 1.75, -9), v3(2.75, 3.2, -60)],
    [2.45, v3(3.6, 1.4, 3.2), v3(0.4, 0.8, -6)],
    [2.75, v3(5.0, -0.3, 8.0), v3(0.2, -1.0, -0.5)],
    [3.0, v3(5.4, -1.55, 9.4), v3(0, -1.75, 0)],
  ];
  const farmPos = new CatmullRomCurve3(farmKeys.map((k) => k[1]), false, "centripetal");
  const farmTgt = new CatmullRomCurve3(farmKeys.map((k) => k[2]), false, "centripetal");
  function farmT(u) { // u -> curve parameter, so each key lands on its own u
    for (let i = 1; i < farmKeys.length; i++) if (u <= farmKeys[i][0]) {
      const a = farmKeys[i - 1][0], b = farmKeys[i][0];
      return (i - 1 + (u - a) / (b - a)) / (farmKeys.length - 1);
    }
    return 1;
  }
  const ease = (x) => x * x * (3 - 2 * x);
  let u = 0, yaw = 0, pitch = 0;
  const P = new Vector3(), T = new Vector3();
  function placeCamera() {
    const inSpace = u < SPLIT;
    if (space.visible !== inSpace) { space.visible = inSpace; farm.visible = !inSpace; applyTheme(); }
    if (inSpace) { const s = ease(MathUtils.clamp(u / SPLIT, 0, 1)); spacePos.getPoint(s, P); spaceTgt.getPoint(s, T); }
    else { const s = farmT(MathUtils.clamp(u, SPLIT, 3)); farmPos.getPoint(s, P); farmTgt.getPoint(s, T); }
    // the reader's turn (drag, arrow keys, buttons): orbit around the target
    const d = P.clone().sub(T);
    d.applyAxisAngle(new Vector3(0, 1, 0), yaw);
    const side = new Vector3(0, 1, 0).cross(d).normalize();
    if (side.lengthSq() > 0) d.applyAxisAngle(side, pitch);
    camera.position.copy(T).add(d);
    camera.lookAt(T);
    // keep the sun's shadow box on what the camera sees in the farm
    if (!inSpace) { sun.target.position.set(T.x, 0, Math.min(T.z, -6)); sun.position.copy(sun.target.position).add(night ? v3(40, 60, -30) : v3(-45, 55, 40)); }
  }

  // ---------------- animation ----------------
  const timer = new Timer();
  let running = false, visible = true, paused = !!opts.paused, raf = 0, acc = 0, time = 0, dirty = true;
  const FPS = lite ? 30 : 60;
  function animate(dt) {
    time += dt;
    // camels along the ridge behind the farm, walking to the right and looping
    camels.forEach(({ m, off }, k) => {
      const x = -120 + ((time * 1.5 + off * 1 + 400) % 240);
      const z = -98 - k * 0.6;
      m.position.set(x + off, duneY(x + off, z) + 0.02, z);
      m.rotation.y = 0;
      const ph = time * 3.2 + k;
      m.userData.legs.forEach((l, j) => { l.rotation.z = Math.sin(ph + (j % 2 ? Math.PI : 0)) * 0.38; });
      m.userData.neckG.rotation.z = Math.sin(ph * 2) * 0.05;
    });
    // houbaras: a loose flock crossing the sky in a long loop
    flock.forEach((b) => {
      const k = b.userData.k, a = time * 0.09 + k * 0.05;
      b.position.set(Math.cos(a) * 70 + k * 2.2, 18 + Math.sin(a * 2) * 3 + (k % 2) * 1.5, -40 + Math.sin(a) * 45 - k * 1.6);
      b.rotation.y = -a - Math.PI / 2;
      const f = Math.sin(time * 9 + k) * 0.7; b.userData.wl.rotation.x = f; b.userData.wr.rotation.x = -f;
    });
    // falcon: high, slow circles, wings held out, banked
    const fa = time * 0.16;
    falcon.position.set(Math.cos(fa) * 34 - 10, 34 + Math.sin(fa * 0.5) * 3, Math.sin(fa) * 34 - 40);
    falcon.rotation.set(0, -fa, 0.35);
    falcon.userData.wl.rotation.x = 0.12; falcon.userData.wr.rotation.x = -0.12;
    // carpet (night): drifts over the farm and ripples
    if (carpet.visible) {
      const ca = time * 0.12;
      carpet.position.set(Math.cos(ca) * 26, 10 + Math.sin(ca * 2) * 1.2, -26 + Math.sin(ca) * 18);
      carpet.rotation.y = -ca;
      const pa = carpetGeo.attributes.position;
      for (let i = 0; i < pa.count; i++) pa.setY(i, carpetBase[i * 3 + 1] + Math.sin(carpetBase[i * 3] * 1.6 + time * 4) * 0.12);
      pa.needsUpdate = true;
    }
    // beacon at the close-up point
    ring.scale.setScalar(1 + 0.25 * Math.sin(time * 3)); beam.material.opacity = 0.25 + 0.12 * Math.sin(time * 3);
    // palm sway, water drops, salt crystals
    hero.userData.sway(time);
    for (let i = 0; i < N; i++) {
      const y = drops[i * 3 + 1] - speed[i] * dt;
      if (y <= fate[i]) { seedDrop(i, true); continue; }
      drops[i * 3 + 1] = y; if (y < -RZ) colour(i);
    }
    dg.attributes.position.needsUpdate = true; dg.attributes.color.needsUpdate = true;
    const tg2 = targets(); let ch = false;
    for (let q = 0; q < 4; q++) if (shown[q] !== tg2[q]) { shown[q] += Math.sign(tg2[q] - shown[q]) * Math.max(1, Math.round(Math.abs(tg2[q] - shown[q]) * 0.08)); ch = true; }
    if (ch) drawCrystals();
  }
  function frame() {
    raf = 0;
    timer.update();
    const dt = Math.min(0.05, timer.getDelta());
    acc += dt;
    if (acc < 1 / FPS - 0.002) { schedule(); return; }
    const step = acc; acc = 0;
    if (!paused) animate(step);
    placeCamera();
    renderer.render(scene, camera);
    dirty = false;
    schedule();
  }
  function schedule() { if (running && visible && !document.hidden && !raf && (!paused || dirty)) raf = requestAnimationFrame(frame); }
  function requestFrame() { dirty = true; schedule(); }
  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.fov = camera.aspect < 1 ? 62 : 48;
    // Move the centre of the view away from the text cards: to the right on wide screens (left in Arabic and
    // Urdu, where the cards sit on the right), and up on phones, where the cards sit at the bottom.
    const rtl = document.dir === "rtl";
    if (opts.stills) camera.clearViewOffset();
    else if (camera.aspect >= 1.1) camera.setViewOffset(r.width, r.height, (rtl ? 1 : -1) * r.width * 0.15, 0, r.width, r.height);
    else camera.setViewOffset(r.width, r.height, 0, r.height * 0.2, r.width, r.height);
    camera.updateProjectionMatrix();
    requestFrame();
  }
  new ResizeObserver(resize).observe(stage);
  document.addEventListener("visibilitychange", schedule);

  applyTheme();
  animate(0.001);
  placeCamera();
  // Compile every shader before the first frame, without blocking the page where the browser allows it.
  farm.visible = true;
  if (renderer.extensions.has("KHR_parallel_shader_compile")) { try { await renderer.compileAsync(scene, camera); } catch (_) { /* compiled on first frame instead */ } }
  farm.visible = u >= SPLIT; space.visible = !farm.visible;

  return {
    setProgress(v) { u = MathUtils.clamp(v, 0, 3); requestFrame(); },
    orbitBy(dy, dp = 0) { yaw = MathUtils.clamp(yaw + dy, -1.0, 1.0); pitch = MathUtils.clamp(pitch + dp, -0.25, 0.3); requestFrame(); },
    resetOrbit() { yaw = 0; pitch = 0; requestFrame(); },
    setLayer: async (name) => { if (!info) return; const tx = await loadTex(name); if (tx) { terrMat.map = tx; terrMat.needsUpdate = true; requestFrame(); } },
    setRZ,
    setTheme(n) { night = n; applyTheme(); },
    setVisible(v) { visible = v; schedule(); },
    pause(p) { paused = p; if (!p) timer.update(); requestFrame(); },
    get paused() { return paused; },
    start() { running = true; resize(); schedule(); },
    renderNow() { placeCamera(); renderer.render(scene, camera); },
    hasData: !!info,
    canvas: renderer.domElement,
  };
}
