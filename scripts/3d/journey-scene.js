/* The 3D journey on the proof page: one camera, four chapters, driven by a progress value u (0..3).
   Source file; bundled with three.js to site/assets/journey/scene.js by scripts/3d/build.sh.

   Chapter 1 (u 0 to 0.75): REAL DATA. Liwa as a slab: Copernicus DEM heights (raised 10 times) under the
     Sentinel-2 composite (true colour, green plants or change since 2019), made by scripts/maps/build_journey.py.
     If those files are missing, chapter 1 shows a plain sand slab instead of inventing data.
   Haze at u = 0.75 hides the switch from the real map to the drawing.
   Chapters 2 to 4 (u 0.75 to 3): A DRAWING, labelled as such on the page. One farm, cut open at the front like
     a slice of cake. Rows of palms, drip lines, a well house, dunes, camels walking on a ridge, houbara
     bustards flying past, a peregrine falcon circling, and at night a flying carpet.
   Chapter 4, "the fork in the root zone": the cut under two palms side by side. Left: usual watering (the
     reader's extra-water setting). Right: the extra water the advisor would send for the same water salt
     (advisorWater in model.js, the same rule as src/advisor/engine/salinity.py, checked by
     tests/test_site_model.py). Both use the FAO-29 root-zone model: water drops sink, roots take up
     40-30-20-10 % of the water by quarter, salt crystals build up where water is taken up, only the leaching
     fraction drains below the roots, and each palm's crown follows its expected harvest.

   Look: golden-hour sun with soft shadows, warm haze with distance, procedural sand ripples, bark and frond
   textures, contact shadows. Every camera move (scroll, chapter buttons, drag, zoom) goes through the same
   smoothing, so nothing jumps.

   Power tiers: full | lite (low memory, few cores, small screen: no shadows, fewer palms and drops, 30 fps).
   The loader (journey.js) decides whether 3D runs at all (WebGL, Lite mode, reduced motion, reader's choice). */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, HemisphereLight, DirectionalLight, PointLight,
  Mesh, Group, BoxGeometry, PlaneGeometry, CylinderGeometry, SphereGeometry, OctahedronGeometry, ConeGeometry,
  RingGeometry, CircleGeometry, Vector3, MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, TextureLoader,
  SRGBColorSpace, InstancedMesh, Object3D, BufferGeometry, BufferAttribute, Points, PointsMaterial,
  MathUtils, DoubleSide, CatmullRomCurve3, ACESFilmicToneMapping, PCFShadowMap, RepeatWrapping, Timer,
  AdditiveBlending, FogExp2, Vector2, LatheGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { model, UPTAKE, advisorWater } from "./model.js";
import { buildFarmer, buildPump, buildTruck, buildCat, buildKit, buildBucket, buildPhone3d } from "./mission-parts.js";
import { soilCanvas, label, buildPalm, buildRoots, W, RZ, BELOW, Q, BOTTOM, sandNormalTexture, barkTexture, frondTexture, blobTexture, textSprite } from "./parts.js";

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
  // 1.5 is the ceiling: a phone at 3x would draw 2.25x the pixels for a difference nobody sees on this soft-lit scene
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.5));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = PCFShadowMap; // (three removed the soft variant: asking for it only logged a warning)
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
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
  scene.add(hemi, sun, sun.target);
  // Day sun low in the west-south-west, about 19 degrees up: late-afternoon light with long shadows across the rows
  // (was about 26 degrees). Night: the moon, high.
  const SUN_DAY = new Vector3(-62, 26, 40), SUN_NIGHT = new Vector3(40, 60, -30);
  const lamp = new PointLight(0xffb45a, 0, 26, 1.6); // well house lamp, night only
  scene.add(lamp);

  // =====================================================================
  // CHAPTER 1: Liwa from space (real data)
  // =====================================================================
  const space = new Group(); scene.add(space);
  const base = opts.dataBase;
  let info = null, heights = null;
  try {
    if (opts.mission) throw new Error("the mission plays on the farm only: no map data needed");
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
  // "blocks": the satellite picture with the real palm blocks outlined (MOCCAE palm map, status from the dashboard's
  // weekly check: green = as usual, amber = weaker than usual). The picture and the box are drawn on one canvas.
  async function blocksTexture() {
    const sat = await loadTex("sat");
    if (!sat || !opts.blocksUrl) return null;
    const fc = await (await fetch(opts.blocksUrl)).json();
    const cw = info.tex[0], ch = info.tex[1], [w0, s0, e0, n0] = info.bbox;
    const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
    const g = cv.getContext("2d"); g.drawImage(sat.image, 0, 0, cw, ch);
    const px = ([lon, lat]) => [((lon - w0) / (e0 - w0)) * cw, ((n0 - lat) / (n0 - s0)) * ch];
    g.lineJoin = "round";
    for (const f of fc.features) {
      const flag = f.properties && f.properties.status === "flag";
      const rings = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      let cx = 0, cy = 0, k = 0;
      g.beginPath();
      for (const poly of rings) for (const ring of poly) { ring.forEach((pt, i) => { const [x, y] = px(pt); i ? g.lineTo(x, y) : g.moveTo(x, y); cx += x; cy += y; k++; }); g.closePath(); }
      g.fillStyle = flag ? "rgba(232,163,23,.55)" : "rgba(62,142,65,.35)"; g.fill();
      g.strokeStyle = flag ? "#E8A317" : "#CFEFC8"; g.lineWidth = 2; g.stroke();
      if (k) { g.beginPath(); g.arc(cx / k, cy / k, flag ? 7 : 5, 0, 7); g.fillStyle = flag ? "#E8A317" : "#3E8E41"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(); }
    }
    const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = lite ? 1 : 8;
    return t;
  }
  const loadTex = (name) => tex[name] || (tex[name] = name === "blocks" ? blocksTexture().catch(() => null) : new Promise((res) => {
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
    const fx = Math.max(0, Math.abs(x) - 54) / 30, fz = Math.max(0, -z - 90, opts.mission ? z - 38 : 0) / 30;
    const k = Math.min(1, Math.max(fx, fz));
    if (k <= 0) return 0;
    const ridge = 7 * Math.pow(Math.abs(Math.sin(x * 0.045 + z * 0.02)), 0.7) + 3 * Math.sin(z * 0.09 + x * 0.03) + 2 * Math.cos(x * 0.12);
    return k * k * (6 + ridge);
  }
  // ground: only behind the cut (z <= 0), so the front shows the soil like a slice of cake
  const GSX = lite ? 70 : 140, GSZ = lite ? 50 : 100;
  // In the mission there is no cut: the sand carries on in front of the farm (dunes rise again further out).
  const FRONT = opts.mission ? 130 : 0;
  const gg = new PlaneGeometry(420, 300 + FRONT, GSX, GSZ + (FRONT ? Math.round(GSZ * FRONT / 300) : 0));
  gg.rotateX(-Math.PI / 2);
  gg.translate(0, 0, -150 + FRONT / 2);
  const gp = gg.attributes.position, gcol = new Float32Array(gp.count * 3);
  const SAND = new Color(0xe2b47c), SAND2 = new Color(0xd39c62), SOIL = new Color(0xa97a4e), c = new Color();
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    const y = duneY(x, z);
    gp.setY(i, y);
    const inFarm = Math.abs(x) < FARM_X + 3 && z < (opts.mission ? 3 : FARM_Z0 + 1) && z > FARM_Z1 - 3;
    c.copy(SAND).lerp(SAND2, MathUtils.clamp(y / 14 + R() * 0.25, 0, 1));
    if (inFarm) c.copy(SOIL).lerp(SAND, 0.25 + R() * 0.2);
    gcol[i * 3] = c.r; gcol[i * 3 + 1] = c.g; gcol[i * 3 + 2] = c.b;
  }
  gg.setAttribute("color", new BufferAttribute(gcol, 3));
  gg.computeVertexNormals();
  const sandN = sandNormalTexture(lite ? 128 : 256); sandN.repeat.set(70, 50);
  const ground = new Mesh(gg, new MeshStandardMaterial({ vertexColors: true, roughness: 0.96, normalMap: sandN, normalScale: new Vector2(0.55, 0.55) }));
  ground.receiveShadow = true;
  farm.add(ground);
  // The mission's sand never ends in view: a coarse ring of the same dunes carries on from the detailed ground's
  // edge (x +-210, z -300..130) out to 800 m, where the haze has taken it completely. Without it, a low camera at
  // the edge saw the end of the plane against the bare sky. Cells line up with the edge so there is no overlap.
  if (opts.mission) {
    const CELL = lite ? 20 : 10, X0 = -800, X1 = 800, Z0 = -890, Z1 = 710, NX = (X1 - X0) / CELL, NZ = (Z1 - Z0) / CELL;
    const pos = new Float32Array((NX + 1) * (NZ + 1) * 3), col = new Float32Array(pos.length), idx = [];
    for (let j = 0, v = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++, v++) {
      const x = X0 + i * CELL, z = Z0 + j * CELL, y = duneY(x, z);
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
      c.copy(SAND).lerp(SAND2, MathUtils.clamp(y / 14, 0, 1)); col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const cx = X0 + (i + 0.5) * CELL, cz = Z0 + (j + 0.5) * CELL;
      if (Math.abs(cx) < 210 && cz > -300 && cz < 130) continue; // the detailed ground covers this cell
      const a = j * (NX + 1) + i, b = a + 1, d2 = a + NX + 1, e = d2 + 1;
      idx.push(a, d2, b, b, d2, e);
    }
    const ag = new BufferGeometry();
    ag.setAttribute("position", new BufferAttribute(pos, 3)); ag.setAttribute("color", new BufferAttribute(col, 3));
    ag.setIndex(idx); ag.computeVertexNormals();
    const apron = new Mesh(ag, new MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }));
    apron.receiveShadow = false; farm.add(apron);
  }

  // The cut belongs to the journey's root-zone chapters. The mission hides all of it (wall, fork windows, label numbers,
  // the two hero palms and roots) so the farm reads as a field in the desert, not a slice of cake.
  const cutG = new Group(); cutG.visible = !opts.mission; farm.add(cutG);
  // the cut: a soil wall along the whole front, with the root-zone window under the hero palm
  const soil = soilCanvas();
  const wallTex = new CanvasTexture(soil.base); wallTex.colorSpace = SRGBColorSpace;
  wallTex.wrapS = RepeatWrapping; wallTex.repeat.set(420 / W, 1);
  const wall = new Mesh(new PlaneGeometry(420, RZ + BELOW), new MeshStandardMaterial({ map: wallTex, bumpMap: wallTex, bumpScale: 1.2, roughness: 1 }));
  wall.position.set(0, BOTTOM / 2, 0);
  cutG.add(wall);
  const under = new Mesh(new PlaneGeometry(420, 60), new MeshBasicMaterial({ color: 0x3a2416 }));
  under.position.set(0, BOTTOM - 30, -0.01); cutG.add(under);
  // The fork: two windows in the cut, one under each of two palms. Left = usual watering, right = advisor.
  const GAP = 0.9, XC = [-(W / 2 + GAP / 2), W / 2 + GAP / 2];
  const divider = new Mesh(new BoxGeometry(GAP * 0.55, RZ + BELOW + 0.2, 0.12), new MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.9 }));
  divider.position.set(0, BOTTOM / 2 + 0.1, 0.06); cutG.add(divider);
  const sides = XC.map((xc, k) => {
    const sc = soilCanvas();
    const tx = new CanvasTexture(sc.face); tx.colorSpace = SRGBColorSpace;
    const face = new Mesh(new PlaneGeometry(W, RZ + BELOW), new MeshStandardMaterial({ map: tx, roughness: 0.95 }));
    face.position.set(xc, BOTTOM / 2, 0.004); cutG.add(face);
    // quarter numbers on the outer edge of each window
    for (let i = 0; i < 4; i++) { const sp = label(String(i + 1)); sp.position.set(xc + (k ? 1 : -1) * (W / 2 + 0.32), -Q * (i + 0.5), 0.05); cutG.add(sp); }
    const palm = buildPalm(lite);
    palm.position.set(xc, 0, -0.9);
    palm.traverse((o2) => { if (o2.isMesh) o2.castShadow = !lite; });
    cutG.add(palm);
    const rts = buildRoots(lite); rts.position.x = xc - 0.4; cutG.add(rts);
    return { xc, soil: sc, tex: tx, palm };
  });
  const hero = sides[1].palm; // the palm the camera walks up to in chapter 3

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
  // Crop mosaic (rear-left of the farm): the fodder and vegetables that SCAD's Agricultural Statistics 2019 list for
  // Al Dhafra (Rhodes grass, alfalfa, corn; cabbage, cucumber, tomato). Date palms stay the main crop. Nothing here is
  // a species the source does not name. A drawing, like the rest of the farm.
  const CROP_X0 = -43, CROP_W = 14, CROP_GAP = 1.2, CROP_Z0 = -12, CROP_D = 10, CROP_ZGAP = 1.6;
  const inCrops = (x, z) => x > CROP_X0 - 3 && x < CROP_X0 + 2 * CROP_W + CROP_GAP + 3 && z < CROP_Z0 + 3 && z > CROP_Z0 - 3 * CROP_D - 2 * CROP_ZGAP - 3;
  const palms = [];
  for (let ix = -FARM_X; ix <= FARM_X + 0.01; ix += SP) {
    for (let iz = -0.9; iz > FARM_Z1; iz -= SP) {
      if (Math.abs(ix) < 8 && iz > -2) continue; // the two fork palms stand here
      if (inCrops(ix, iz)) continue; // the fodder and vegetable plots stand here
      if (lite && R() < 0.35) continue;
      palms.push([ix + (R() - 0.5) * 0.5, iz + (R() - 0.5) * 0.5, 0.85 + R() * 0.35, R() * 6.28, R()]);
    }
  }
  const trunkGeo = new CylinderGeometry(0.15, 0.24, 3.4, 7, 4); trunkGeo.translate(0, 1.7, 0);
  const barkT = barkTexture(); barkT.repeat.set(1, 4);
  const trunks = new InstancedMesh(trunkGeo, new MeshStandardMaterial({ map: barkT, bumpMap: barkT, bumpScale: 1, roughness: 1 }), palms.length);
  const frondT = frondTexture();
  const crowns = new InstancedMesh(crownGeo(), new MeshStandardMaterial({ color: 0xffffff, map: frondT, roughness: 0.75, side: DoubleSide, emissive: 0x1a2a0e, emissiveIntensity: 0.55 }), palms.length);
  trunks.castShadow = crowns.castShadow = !lite; trunks.receiveShadow = true;
  const palmBase = []; // each palm's own colour (the mission fades blocks towards dry and back)
  const o = new Object3D(), GREEN = new Color(0x5f9442), GREEN2 = new Color(0x84b055), DRY = new Color(0xa8965a);
  palms.forEach(([x, z, s, r, h], i) => {
    o.position.set(x, 0, z); o.rotation.set(0, r, 0); o.scale.set(s, s, s); o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    o.position.y = 3.4 * s; o.updateMatrix();
    crowns.setMatrixAt(i, o.matrix);
    c.copy(GREEN).lerp(GREEN2, h); if (h > 0.93) c.lerp(DRY, 0.6);
    crowns.setColorAt(i, c); palmBase[i] = c.clone();
  });
  farm.add(trunks, crowns);
  // contact shadows: a soft dark patch under every palm and the well house (also in the light tier, where
  // shadow maps are off), so things sit on the ground instead of floating
  const blobMat = new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false });
  const blobGeo = new PlaneGeometry(1, 1); blobGeo.rotateX(-Math.PI / 2);
  const blobs = new InstancedMesh(blobGeo, blobMat, palms.length + 3);
  palms.forEach(([x, z, sc], i) => { o.position.set(x + 0.4, 0.03, z + 0.3); o.rotation.set(0, 0, 0); o.scale.set(3.6 * sc, 1, 3.0 * sc); o.updateMatrix(); blobs.setMatrixAt(i, o.matrix); });
  XC.forEach((xc, k) => { o.position.set(xc + 0.4, 0.03, -0.6); o.scale.set(3.8, 1, 2.2); o.updateMatrix(); blobs.setMatrixAt(palms.length + k, o.matrix); });
  o.position.set(FARM_X + 7.6, 0.03, -5.4); o.scale.set(8, 1, 6.5); o.updateMatrix(); blobs.setMatrixAt(palms.length + 2, o.matrix);
  blobs.renderOrder = 1; farm.add(blobs);

  // drip lines along each column of palms
  const nLines = Math.round((2 * FARM_X) / SP) + 1;
  const drip = new InstancedMesh(new BoxGeometry(0.07, 0.07, -FARM_Z1), new MeshStandardMaterial({ color: 0x222222, roughness: 0.6 }), nLines);
  for (let k = 0; k < nLines; k++) { o.position.set(-FARM_X + k * SP + 0.35, 0.04, FARM_Z1 / 2); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); drip.setMatrixAt(k, o.matrix); }
  farm.add(drip);

  // Basins and drippers (audit round 17). Every palm stands in a basin: a low rim of dug-up sand, with the floor inside
  // dark and damp where the water stands. The drip line runs through it, and two inline drippers sit on the line, one each
  // side of the trunk, each with its own wet patch: the pipe visibly feeds this tree. Instanced, so a few hundred palms
  // cost three draw calls. The rim rises 12 cm; the ground is flat, so the "dish" is made by the rim, not by digging the mesh.
  {
    const RIM_IN = new Color(0x6e4c30), RIM = new Color(0xc99a68), EDGE = new Color(0xb88a5b), tc = new Color();
    const prof = [[0, 0.014], [0.95, 0.014], [1.08, 0.04], [1.22, 0.11], [1.38, 0.125], [1.58, 0.06], [1.85, -0.01]].reverse().map(([r, y]) => new Vector2(r, y)); // outside in, so the faces look up
    const bg = new LatheGeometry(prof, lite ? 12 : 20);
    const bp = bg.attributes.position, bcol = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) {
      const r = Math.hypot(bp.getX(i), bp.getZ(i));
      if (r < 1.0) tc.copy(RIM_IN); else if (r < 1.38) tc.copy(RIM_IN).lerp(RIM, (r - 1.0) / 0.38); else tc.copy(RIM).lerp(EDGE, (r - 1.38) / 0.47);
      bcol[i * 3] = tc.r; bcol[i * 3 + 1] = tc.g; bcol[i * 3 + 2] = tc.b;
    }
    bg.setAttribute("color", new BufferAttribute(bcol, 3)); bg.computeVertexNormals();
    const basins = new InstancedMesh(bg, new MeshStandardMaterial({ vertexColors: true, roughness: 1 }), palms.length);
    basins.receiveShadow = true;
    const fit = new CylinderGeometry(0.075, 0.075, 0.2, 8); fit.rotateX(Math.PI / 2);
    const drippers = new InstancedMesh(fit, new MeshStandardMaterial({ color: 0x1f3a2a, roughness: 0.55 }), palms.length * 2);
    const spotG = new CircleGeometry(0.38, 12); spotG.rotateX(-Math.PI / 2);
    const spots = new InstancedMesh(spotG, new MeshBasicMaterial({ color: 0x3e2a1a, transparent: true, opacity: 0.55, depthWrite: false }), palms.length * 2);
    palms.forEach(([x, z, sc], i) => {
      o.rotation.set(0, 0, 0);
      o.position.set(x, 0, z); o.scale.set(sc, 1, sc); o.updateMatrix(); basins.setMatrixAt(i, o.matrix);
      const lx = -FARM_X + Math.round((x + FARM_X) / SP) * SP + 0.35;
      [-0.75, 0.75].forEach((dz, k) => {
        o.scale.set(1, 1, 1);
        o.position.set(lx, 0.06, z + dz); o.updateMatrix(); drippers.setMatrixAt(i * 2 + k, o.matrix);
        o.position.set(lx, 0.022, z + dz); o.updateMatrix(); spots.setMatrixAt(i * 2 + k, o.matrix);
      });
    });
    spots.renderOrder = 1;
    farm.add(basins, drippers, spots);
  }

  // ---- crop plots: [column, row, kind, ground colour] ----
  {
    const plots = [[0, 0, "rhodes", 0x86b24c], [1, 0, "alfalfa", 0x4f8f3d], [0, 1, "cabbage", 0xa97a4e], [1, 1, "corn", 0xa97a4e], [0, 2, "cucumber", 0xa97a4e], [1, 2, "tomato", 0xa97a4e]];
    const dummy = new Object3D(), tint = new Color();
    const mk = (geo, col, n) => { const m = new InstancedMesh(geo, new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), n); m.userData = { col, n: 0 }; m.castShadow = !lite; m.count = 0; farm.add(m); return m; };
    const add = (m, x, y, z, sx, sy, sz, color, rot = 0) => {
      dummy.position.set(x, y, z); dummy.rotation.set(0, rot, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
      const i = m.userData.n++; m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, tint.set(color)); m.count = m.userData.n;
    };
    const tuft = new ConeGeometry(0.1, 1, 4); tuft.translate(0, 0.5, 0);
    const ball = new SphereGeometry(1, 6, 4), bush = new SphereGeometry(1, 6, 5), stalk = new ConeGeometry(0.1, 1, 5); stalk.translate(0, 0.5, 0);
    const wall = new BoxGeometry(1, 1, 1);
    const rhodes = mk(tuft, 0, lite ? 260 : 700), alfalfa = mk(ball, 0, lite ? 180 : 420), cabbage = mk(ball, 0, 120), corn = mk(stalk, 0, lite ? 160 : 420);
    const cuke = mk(wall, 0, 40), post = mk(wall, 0, 60), tomato = mk(bush, 0, 120), tomRed = mk(ball, 0, 160);
    for (const [col, row, kind, gc] of plots) {
      const x0 = CROP_X0 + col * (CROP_W + CROP_GAP), z0 = CROP_Z0 - row * (CROP_D + CROP_ZGAP);
      const bed = new Mesh(new PlaneGeometry(CROP_W, CROP_D), new MeshStandardMaterial({ color: gc, roughness: 1 }));
      bed.rotation.x = -Math.PI / 2; bed.position.set(x0 + CROP_W / 2, 0.05, z0 - CROP_D / 2); bed.receiveShadow = true; farm.add(bed);
      const cx = x0 + CROP_W / 2, cz = z0 - CROP_D / 2;
      if (kind === "rhodes") for (let i = 0; i < (lite ? 200 : 520); i++) add(rhodes, x0 + R() * CROP_W, 0.05, z0 - R() * CROP_D, 1 + R() * 0.6, 0.45 + R() * 0.45, 1 + R() * 0.6, R() < 0.5 ? 0x7da845 : 0x9bc25a);
      else if (kind === "alfalfa") for (let i = 0; i < (lite ? 140 : 340); i++) add(alfalfa, x0 + R() * CROP_W, 0.14, z0 - R() * CROP_D, 0.42, 0.24, 0.42, R() < 0.5 ? 0x3f7f35 : 0x5a9a42);
      else if (kind === "cabbage") for (let rx = 1; rx < CROP_W; rx += 1.6) for (let rz = 1; rz < CROP_D; rz += 1.4) add(cabbage, x0 + rx, 0.3, z0 - rz, 0.42, 0.34, 0.42, R() < 0.5 ? 0x8fb58f : 0xa5c79e);
      else if (kind === "corn") for (let rx = 1; rx < CROP_W; rx += 1.4) for (let rz = 0.8; rz < CROP_D; rz += 0.85) add(corn, x0 + rx + (R() - 0.5) * 0.2, 0.05, z0 - rz, 1, 1.5 + R() * 0.4, 1, R() < 0.5 ? 0x6f9a3a : 0x8cb04a);
      else if (kind === "cucumber") for (let rx = 2; rx < CROP_W; rx += 3.6) { // green vine walls on posts, one per row
        add(cuke, x0 + rx, 0.8, cz, 0.35, 1.5, CROP_D - 1.4, 0x4f9a3f);
        for (const dz of [-CROP_D / 2 + 0.7, 0, CROP_D / 2 - 0.7]) add(post, x0 + rx, 0.85, cz + dz, 0.12, 1.7, 0.12, 0x6e5a48);
      }
      else if (kind === "tomato") for (let rx = 1.5; rx < CROP_W; rx += 3) for (let rz = 0.9; rz < CROP_D; rz += 1.2) {
        add(tomato, x0 + rx, 0.38, z0 - rz, 0.42, 0.4, 0.42, 0x3f7f35);
        if (R() < 0.8) add(tomRed, x0 + rx + (R() - 0.5) * 0.5, 0.45 + R() * 0.2, z0 - rz + (R() - 0.5) * 0.4, 0.09, 0.09, 0.09, 0xd5382b);
      }
    }
    [rhodes, alfalfa, cabbage, corn, cuke, post, tomato, tomRed].forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }

  // well house, tank, and a windbreak of ghaf trees along the farm's east edge
  const house = new Group();
  const white = new MeshStandardMaterial({ color: 0xeee4d3, roughness: 0.9, flatShading: true });
  const walls = new Mesh(new BoxGeometry(3.6, 2.6, 3.2), white); walls.position.y = 1.3;
  const roof = new Mesh(new BoxGeometry(4.0, 0.25, 3.6), new MeshStandardMaterial({ color: 0xb9773f, roughness: 0.9 })); roof.position.y = 2.72;
  const door = new Mesh(new PlaneGeometry(0.9, 1.7), new MeshStandardMaterial({ color: 0x1f6f6a, roughness: 0.8 })); door.position.set(-0.6, 0.85, 1.61);
  const tank = new Mesh(new CylinderGeometry(1.1, 1.1, 1.6, 20), new MeshStandardMaterial({ color: 0x5f87a8, roughness: 0.5, metalness: 0.2 })); tank.position.set(2.9, 3.6, -0.4);
  const stand = new Mesh(new BoxGeometry(1.8, 2.8, 1.8), new MeshStandardMaterial({ color: 0x6e5a48, roughness: 1, wireframe: false })); stand.position.set(2.9, 1.4, -0.4);
  [walls, roof, tank, stand].forEach((m) => { m.castShadow = !lite; m.receiveShadow = true; });
  house.add(walls, roof, door, tank, stand);
  // detail a visitor sees up close: window with a shutter, a door frame and handle, a roof lip, a step, tank bands and a ladder
  const trim = new MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.9 }), metal = new MeshStandardMaterial({ color: 0x7d868c, roughness: 0.5, metalness: 0.5 });
  const doorFrame = new Mesh(new BoxGeometry(1.1, 1.85, 0.06), trim); doorFrame.position.set(-0.6, 0.93, 1.585);
  const handle = new Mesh(new BoxGeometry(0.05, 0.14, 0.05), metal); handle.position.set(-0.25, 0.9, 1.66);
  const win = new Mesh(new PlaneGeometry(0.8, 0.6), new MeshStandardMaterial({ color: 0x28323a, roughness: 0.3, metalness: 0.3 })); win.position.set(0.9, 1.55, 1.61);
  const shutter = new Mesh(new BoxGeometry(0.42, 0.64, 0.05), new MeshStandardMaterial({ color: 0x1f6f6a, roughness: 0.8 })); shutter.position.set(1.52, 1.55, 1.64);
  const lip = new Mesh(new BoxGeometry(4.1, 0.12, 3.7), trim); lip.position.y = 2.88;
  const step = new Mesh(new BoxGeometry(1.3, 0.14, 0.5), new MeshStandardMaterial({ color: 0xb9b4a8, roughness: 1 })); step.position.set(-0.6, 0.07, 1.95);
  const bands = [3.3, 3.9].map((y) => { const b = new Mesh(new CylinderGeometry(1.13, 1.13, 0.07, 20), metal); b.position.set(2.9, y, -0.4); return b; });
  const ladder = new Group();
  [-0.17, 0.17].forEach((x) => { const rail = new Mesh(new BoxGeometry(0.05, 3.5, 0.05), metal); rail.position.set(x, 1.75, 0); ladder.add(rail); });
  for (let k = 0; k < 8; k++) { const rung = new Mesh(new BoxGeometry(0.34, 0.04, 0.04), metal); rung.position.set(0, 0.4 + k * 0.42, 0); ladder.add(rung); }
  ladder.position.set(2.9, 0, 0.75);
  house.add(doorFrame, handle, win, shutter, lip, step, ...bands, ladder);
  house.position.set(FARM_X + 7, 0, -6);
  farm.add(house);
  const obstacles = [[FARM_X + 7, -6, 3.2], [FARM_X + 9.9, -6.4, 1.4]]; // circles (x, z, radius) the mission's walker cannot enter
  lamp.position.set(FARM_X + 6.4, 2.4, -4.2);
  // Ghaf (Prosopis cineraria), the native windbreak tree the site's own caption names. Not a round bush: a short, leaning,
  // gnarled trunk that splits low into a few spreading limbs, and a wide, irregular, flat-topped crown of fine grey-green
  // feathery leaves you can see through, its underside cut flat where camels and goats browse. The leaves are crossed
  // cards with a drawn texture of tiny paired leaflets (alpha-tested, so they also cast lacy shadows).
  const ghafLeafTex = (() => {
    const cv = document.createElement("canvas"); cv.width = cv.height = 128; const g = cv.getContext("2d");
    const cols = ["#7c9157", "#93a86a", "#6a7f4a", "#88a061"];
    for (let k = 0; k < 70; k++) {
      let x = 10 + R() * 108, y = 14 + R() * 100; const a = R() * Math.PI * 2, len = 14 + R() * 16;
      g.strokeStyle = "#5e5a3c"; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
      g.fillStyle = cols[k % 4];
      for (let t = 0.15; t < 1; t += 0.12) {
        const px = x + Math.cos(a) * len * t, py = y + Math.sin(a) * len * t;
        for (const sd of [-1, 1]) { g.beginPath(); g.ellipse(px + Math.cos(a + sd * 1.3) * 2.6, py + Math.sin(a + sd * 1.3) * 2.6, 2.6, 1.2, a + sd * 1.3, 0, 7); g.fill(); }
      }
    }
    const tx = new CanvasTexture(cv); tx.colorSpace = SRGBColorSpace; return tx;
  })();
  const ghafLeaf = new MeshStandardMaterial({ map: ghafLeafTex, alphaTest: 0.3, side: DoubleSide, roughness: 0.9, color: 0xdfe8c8 });
  const ghafBark = new MeshStandardMaterial({ color: 0x5b4a3a, roughness: 1, flatShading: true });
  const padH = new PlaneGeometry(2.6, 2.6); padH.rotateX(-Math.PI / 2);
  const padV = new PlaneGeometry(2.6, 1.0);
  function ghafTree() {
    const tr = new Group(), lean = (R() - 0.5) * 0.3, H = 1.5 + R() * 0.5;
    const trunk = new Mesh(new CylinderGeometry(0.15, 0.26, H, 6), ghafBark); trunk.position.y = H / 2; trunk.rotation.z = lean; tr.add(trunk);
    const top = new Vector3(-Math.sin(lean) * H, H, 0);
    const n = 3 + Math.floor(R() * 2), yaw0 = R() * 6.28;
    for (let k = 0; k < n; k++) {
      const yaw = yaw0 + (k / n) * Math.PI * 2 + (R() - 0.5) * 0.6, tilt = 0.75 + R() * 0.35, L = 1.4 + R() * 0.8;
      const limb = new Mesh(new CylinderGeometry(0.06, 0.12, L, 5), ghafBark);
      const dir = new Vector3(Math.sin(tilt) * Math.cos(yaw), Math.cos(tilt), Math.sin(tilt) * Math.sin(yaw));
      limb.position.copy(top).addScaledVector(dir, L / 2); limb.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir); tr.add(limb);
      const end = top.clone().addScaledVector(dir, L);
      // a leaf pad at the limb's end: one flat card on top, two crossed hanging cards under it (the flat browse line)
      const pad = new Group(); pad.position.set(end.x, end.y + 0.15, end.z); pad.rotation.y = R() * 3.14; pad.scale.setScalar(0.8 + R() * 0.45);
      const h = new Mesh(padH, ghafLeaf); h.position.y = 0.3 + R() * 0.15; h.rotation.z = (R() - 0.5) * 0.25;
      const v1 = new Mesh(padV, ghafLeaf), v2 = new Mesh(padV, ghafLeaf); v2.rotation.y = Math.PI / 2;
      pad.add(h, v1, v2); tr.add(pad);
      [h, v1, v2].forEach((m) => { m.castShadow = !lite; });
    }
    const crownTop = new Mesh(padH, ghafLeaf); crownTop.position.set(top.x, top.y + 1.25 + R() * 0.3, top.z); crownTop.scale.setScalar(1.1 + R() * 0.3); crownTop.castShadow = !lite; tr.add(crownTop);
    trunk.castShadow = !lite;
    return tr;
  }
  for (let k = 0; k < 9; k++) {
    const tr = ghafTree(); tr.rotation.y = R() * 6.28;
    tr.position.set(FARM_X + 4 + R() * 9, 0, -12 - k * 7 - R() * 3); obstacles.push([tr.position.x, tr.position.z, 0.7]);
    farm.add(tr);
  }

  await breathe();
  // camels: low-poly, walking along a ridge behind the farm
  // Two-tone coat (light back, darker belly, legs and hooves), a lift of self-light so a camel seen against the sun is
  // shaded, not a black cut-out, a woven saddle blanket on the leader, and a walking gait: legs pace (same side
  // together) with the knee folding as the foot comes forward, and the body bobs and rolls a little with each stride.
  const furMat = new MeshStandardMaterial({ color: 0xd2a066, roughness: 0.85, flatShading: true, emissive: 0x4a3018, emissiveIntensity: 0.55 });
  const furDark = new MeshStandardMaterial({ color: 0xa97a48, roughness: 0.9, flatShading: true, emissive: 0x2e1c0c, emissiveIntensity: 0.55 });
  const hoofMat = new MeshStandardMaterial({ color: 0x4a3626, roughness: 0.95, flatShading: true });
  const muzzleMat = new MeshStandardMaterial({ color: 0xe6c9a0, roughness: 0.9, flatShading: true, emissive: 0x4a3018, emissiveIntensity: 0.4 });
  const blanketTex = (() => {
    const cv = document.createElement("canvas"); cv.width = 64; cv.height = 32; const g = cv.getContext("2d");
    g.fillStyle = "#9c2f22"; g.fillRect(0, 0, 64, 32); g.fillStyle = "#f0dcb4";
    for (let k = 0; k < 4; k++) { g.beginPath(); const x = 8 + k * 16; g.moveTo(x, 6); g.lineTo(x + 6, 16); g.lineTo(x, 26); g.lineTo(x - 6, 16); g.fill(); }
    g.fillStyle = "#23170f"; g.fillRect(0, 0, 64, 3); g.fillRect(0, 29, 64, 3);
    const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; return t;
  })();
  const blanketMat = new MeshStandardMaterial({ map: blanketTex, roughness: 0.9, side: DoubleSide });
  function camelMesh(blanket) {
    const g = new Group(), rig = new Group(); g.add(rig);
    const body = new Mesh(new SphereGeometry(1, 10, 8), furMat); body.scale.set(1.45, 0.66, 0.56); body.position.y = 2.4;
    const belly = new Mesh(new SphereGeometry(1, 9, 6, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), furDark); belly.scale.set(1.43, 0.6, 0.55); belly.position.y = 2.4;
    const chest = new Mesh(new SphereGeometry(0.55, 8, 6), furMat); chest.scale.set(0.9, 1.05, 0.95); chest.position.set(1.0, 2.35, 0);
    const hump = new Mesh(new SphereGeometry(0.72, 9, 7), furMat); hump.scale.set(1.0, 1.05, 0.8); hump.position.set(-0.05, 2.95, 0);
    const neckG = new Group(); neckG.position.set(1.15, 2.55, 0);
    const lower = new Mesh(new CylinderGeometry(0.24, 0.36, 1.05, 7), furMat); lower.position.set(0.42, -0.1, 0); lower.rotation.z = 1.0;
    const upper = new Mesh(new CylinderGeometry(0.17, 0.25, 1.3, 7), furMat); upper.position.set(1.0, 0.5, 0); upper.rotation.z = -0.28;
    const head = new Mesh(new BoxGeometry(0.7, 0.34, 0.3), furMat); head.position.set(1.4, 1.2, 0); head.rotation.z = -0.22;
    const muzzle = new Mesh(new BoxGeometry(0.3, 0.26, 0.26), muzzleMat); muzzle.position.set(1.72, 1.1, 0); muzzle.rotation.z = -0.22;
    const earG = new ConeGeometry(0.06, 0.2, 4), eyeG = new SphereGeometry(0.045, 5, 4);
    for (const zz of [0.11, -0.11]) {
      const ear = new Mesh(earG, furDark); ear.position.set(1.18, 1.42, zz); ear.rotation.z = -0.3;
      const eye = new Mesh(eyeG, hoofMat); eye.position.set(1.52, 1.27, zz * 1.45);
      neckG.add(ear, eye);
    }
    neckG.add(lower, upper, head, muzzle);
    const tail = new Mesh(new CylinderGeometry(0.04, 0.07, 0.95, 5), furDark); tail.position.set(-1.45, 2.05, 0); tail.rotation.z = 0.25;
    rig.add(body, belly, chest, hump, neckG, tail);
    if (blanket) {
      const bl = new Mesh(new BoxGeometry(1.3, 0.05, 1.45), blanketMat); bl.position.set(0.1, 2.92, 0); bl.rotation.z = 0.0;
      const drape = new Mesh(new BoxGeometry(1.2, 0.5, 0.05), blanketMat); drape.position.set(0.1, 2.5, 0.78); const drape2 = drape.clone(); drape2.position.z = -0.78;
      bl.scale.set(0.95, 1, 1); rig.add(bl, drape, drape2);
    }
    const legs = [], thighG = new CylinderGeometry(0.2, 0.14, 1.1, 6), shinG = new CylinderGeometry(0.11, 0.09, 1.05, 6);
    const kneeG = new SphereGeometry(0.14, 6, 5), footG = new BoxGeometry(0.4, 0.1, 0.26);
    for (const [lx, lz] of [[0.85, 0.28], [0.85, -0.28], [-0.9, 0.28], [-0.9, -0.28]]) {
      const pivot = new Group(); pivot.position.set(lx, 2.15, lz);
      const thigh = new Mesh(thighG, furDark); thigh.position.y = -0.55;
      const kg = new Group(); kg.position.y = -1.1;
      const knee = new Mesh(kneeG, furDark);
      const shin = new Mesh(shinG, furDark); shin.position.y = -0.55;
      const foot = new Mesh(footG, hoofMat); foot.position.set(0.07, -1.08, 0);
      kg.add(knee, shin, foot); pivot.add(thigh, kg); pivot.userData.knee = kg; g.add(pivot); legs.push(pivot);
    }
    g.traverse((m) => { if (m.isMesh) m.castShadow = !lite; });
    g.userData = { legs, neckG, rig };
    return g;
  }
  const camels = [0, 1, 2].map((k) => { const m = camelMesh(k === 0); m.scale.setScalar(k === 2 ? 0.9 : 1.45); farm.add(m); return { m, off: k === 0 ? 0 : k === 1 ? -6.5 : -11 }; });

  // birds: a small flock of houbara bustards and one peregrine falcon. Each wing is a flat
  // polygon in the x/z plane (x forward, z out along the span), hinged at the body for flapping.
  function wingGeo(pts) {
    const v = [];
    for (let i = 1; i < pts.length - 1; i++) v.push(...pts[0], ...pts[i], ...pts[i + 1]);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(v.flatMap((n, i) => (i % 2 ? [0, n] : [n]))), 3));
    geo.computeVertexNormals();
    return geo;
  }
  function wingPair(g, inner, outer, cIn, cOut) {
    const mIn = new MeshStandardMaterial({ color: cIn, roughness: 0.9, side: DoubleSide, flatShading: true });
    const mOut = new MeshStandardMaterial({ color: cOut, roughness: 0.9, side: DoubleSide, flatShading: true });
    const wl = new Group(), wr = new Group(); wr.scale.z = -1;
    for (const w of [wl, wr]) w.add(new Mesh(wingGeo(inner), mIn), new Mesh(wingGeo(outer), mOut));
    g.add(wl, wr);
    return { wl, wr };
  }
  // Houbara: heavy level body, long neck held straight out, broad rounded wings, black hands.
  function houbaraMesh() {
    const g = new Group(), mat = new MeshStandardMaterial({ color: 0xd2b07c, roughness: 0.85, flatShading: true });
    const body = new Mesh(new SphereGeometry(0.42, 7, 5), mat); body.scale.set(1.6, 0.75, 0.8);
    const neck = new Mesh(new CylinderGeometry(0.07, 0.13, 0.8, 5), new MeshStandardMaterial({ color: 0xe8dfcf, roughness: 0.9, flatShading: true }));
    neck.rotation.z = -Math.PI / 2 + 0.08; neck.position.set(0.95, 0.02, 0);
    const head = new Mesh(new SphereGeometry(0.11, 5, 4), mat); head.scale.set(1.5, 1, 1); head.position.set(1.4, 0, 0);
    const tail = new Mesh(new ConeGeometry(0.16, 0.45, 4), mat); tail.rotation.z = -Math.PI / 2; tail.position.set(-0.8, 0, 0);
    g.add(body, neck, head, tail);
    Object.assign(g.userData, wingPair(g,
      [[0.25, 0.1], [0.3, 0.7], [-0.45, 0.75], [-0.45, 0.1]],
      [[0.3, 0.7], [0.15, 1.3], [-0.15, 1.45], [-0.45, 1.3], [-0.45, 0.75]], 0xc29a62, 0x221c17));
    return g;
  }
  // Peregrine: compact deep body, long pointed wings swept back from the wrist, narrow tail.
  function falconMesh() {
    const g = new Group(), mat = new MeshStandardMaterial({ color: 0x5b6670, roughness: 0.8, flatShading: true });
    const body = new Mesh(new SphereGeometry(0.34, 7, 5), mat); body.scale.set(1.5, 0.85, 0.85);
    const head = new Mesh(new SphereGeometry(0.15, 6, 4), new MeshStandardMaterial({ color: 0x2b3138, roughness: 0.8, flatShading: true }));
    head.position.set(0.5, 0.04, 0);
    const tail = new Mesh(new BoxGeometry(0.6, 0.04, 0.2), mat); tail.position.set(-0.75, 0, 0);
    g.add(body, head, tail);
    Object.assign(g.userData, wingPair(g,
      [[0.25, 0.1], [0.15, 0.75], [-0.3, 0.7], [-0.3, 0.1]],
      [[0.15, 0.75], [-0.45, 1.75], [-0.3, 0.7]], 0x8a929a, 0x353c44));
    return g;
  }
  const flock = Array.from({ length: lite ? 3 : 5 }, (_, k) => { const b = houbaraMesh(); b.scale.setScalar(1.2); b.userData.k = k; farm.add(b); return b; });
  const falcon = falconMesh(); falcon.scale.setScalar(1.5); farm.add(falcon);


  // =====================================================================
  // THE FARMER MISSION (opts.mission): the same farm, with a neighbour's weak block, a pump, a person and a pickup.
  // The mission (assets/mission/mission.js) drives this through the `mission` object returned by mount().
  // Nothing here exists in the journey, so the journey is unchanged.
  // =====================================================================
  let mission = null;
  const MCAM = {}; // named camera views, filled in below (needs v3)
  const fence = { lines: null }; // the farm's frond fence outline (set in the mission block); the walker cannot cross it except at the gate
  let camObs = null; // solid circles [x, z, r] the camera is kept out of (set by the mission's walk section; see keepCameraAboveGround)
  if (opts.mission) {
    const DRYC = new Color(0xe3c24a), tmp = new Color();
    crowns.material.emissive.set(0x2a2410); // a neutral glow, so a stressed palm reads yellow and not green
    const yoursIdx = [], theirsIdx = [];
    palms.forEach(([x, z], i) => { if (x > 15 && z > -42) theirsIdx.push(i); else if (Math.abs(x) <= 13 && z > -34) yoursIdx.push(i); });
    // salt on the neighbour's ground: white crust patches
    const saltMat = new MeshStandardMaterial({ color: 0xfff7ea, roughness: 1 });
    const saltGeo = new CircleGeometry(1, 10); saltGeo.rotateX(-Math.PI / 2);
    const NS = lite ? 22 : 46, saltI = new InstancedMesh(saltGeo, saltMat, NS), RR = rng(91);
    for (let i = 0; i < NS; i++) {
      o.position.set(16 + RR() * 28, 0.07, -3 - RR() * 38); o.rotation.set(0, RR() * 6.28, 0); const k = 0.5 + RR() * 1.4; o.scale.set(k * 1.5, 1, k); o.updateMatrix(); saltI.setMatrixAt(i, o.matrix);
    }
    farm.add(saltI);
    // The edge of the farm: a woven palm-frond fence (areesh / barasti), the way Gulf farms are fenced: panels of dried
    // fronds laced to date-palm posts, on the same outline as before. Open on the east side by the pump and well house,
    // where the track comes in. Panels are one instanced box with a woven, jagged-topped texture; posts are another.
    const X0 = -FARM_X - 3.5, X1 = FARM_X + 3.5, ZF = 2.8, ZB = FARM_Z1 - 3, ZG = -12; // outline; ZG: the gate gap runs from ZG to ZF on the east side
    const FH = 1.85, PANEL = 3.1;
    const weave = (() => {
      const cv = document.createElement("canvas"); cv.width = 256; cv.height = 160; const g = cv.getContext("2d");
      const W2 = 256, TOP = 26, tones = ["#d9bb7a", "#c9a45f", "#b88f4c", "#e2c98f", "#a97f3f"], r = rng(7);
      g.fillStyle = "#b8924f"; g.fillRect(0, TOP, W2, 160 - TOP);
      // frond leaflets: rows of slanted strokes, each row leaning the other way (a herringbone), one colour per stroke
      for (let row = 0; row < 14; row++) for (let x = -8; x < W2 + 8; x += 7) {
        g.strokeStyle = tones[Math.floor(r() * tones.length)]; g.lineWidth = 3.2; g.lineCap = "round";
        const y = TOP + 4 + row * 9.4, lean = row % 2 ? 1 : -1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + lean * 8, y + 9); g.stroke();
      }
      // jagged tips along the top edge (leaflet ends sticking up)
      for (let x = 0; x < W2; x += 6) { g.strokeStyle = tones[Math.floor(r() * 3)]; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 2, TOP + 6); g.lineTo(x + 2 + (r() - 0.5) * 6, 4 + r() * 16); g.stroke(); }
      // the lacing: two dark twine bands and the thin top and bottom rails
      g.fillStyle = "#4a3320"; g.fillRect(0, TOP + 22, W2, 4); g.fillRect(0, 106, W2, 4); g.fillRect(0, 150, W2, 10);
      g.fillStyle = "rgba(60,40,22,0.35)"; for (let x = 0; x < W2; x += 32) g.fillRect(x, TOP + 22, 2, 88);
      const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
    })();
    const fp = [], fq = []; // panels [cx, cz, length, rotY] and posts [x, z]
    const addRun = (ax, az, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / PANEL)), dx = (bx - ax) / n, dz = (bz - az) / n, rot = Math.atan2(-dz, dx);
      for (let i = 0; i < n; i++) { fp.push([ax + dx * (i + 0.5), az + dz * (i + 0.5), Math.hypot(dx, dz) + 0.06, rot]); fq.push([ax + dx * i, az + dz * i]); }
      fq.push([bx, bz]);
    };
    addRun(X0, ZF, X1, ZF); addRun(X0, ZB, X1, ZB); addRun(X0, ZF, X0, ZB); addRun(X1, ZB, X1, ZG);
    const fenceM = new MeshStandardMaterial({ map: weave, alphaTest: 0.5, roughness: 1, side: DoubleSide });
    const panelI = new InstancedMesh(new BoxGeometry(1, FH, 0.1), fenceM, fp.length);
    fp.forEach(([x, z, L, rot], i) => { o.position.set(x, FH / 2 + 0.05, z); o.rotation.set(0, rot, 0); o.scale.set(L, 1, 1); o.updateMatrix(); panelI.setMatrixAt(i, o.matrix); });
    panelI.castShadow = !lite; panelI.receiveShadow = true; farm.add(panelI);
    const postI = new InstancedMesh(new CylinderGeometry(0.08, 0.11, FH + 0.45, 6), new MeshStandardMaterial({ color: 0x6a4a2c, roughness: 1, flatShading: true }), fq.length);
    fq.forEach(([x, z], i) => { o.position.set(x, (FH + 0.45) / 2 - 0.1, z); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); postI.setMatrixAt(i, o.matrix); });
    postI.castShadow = !lite; farm.add(postI);
    fence.lines = { X0, X1, ZF, ZB, ZG };
    // wet ground under your palms while the pump runs
    const wetMat = new MeshBasicMaterial({ color: 0x3f2c1c, transparent: true, opacity: 0, depthWrite: false });
    const wetGeo = new CircleGeometry(1, 14); wetGeo.rotateX(-Math.PI / 2);
    const wetI = new InstancedMesh(wetGeo, wetMat, yoursIdx.length);
    yoursIdx.forEach((pi, j) => { const [x, z] = palms[pi]; o.position.set(x, 0.08, z); o.rotation.set(0, 0, 0); o.scale.set(1.8, 1, 1.8); o.updateMatrix(); wetI.setMatrixAt(j, o.matrix); });
    wetI.renderOrder = 1; farm.add(wetI);
    // water moving along the drip lines of your block
    const lineXs = []; for (let k = 0; k < nLines; k++) { const lx = -FARM_X + k * SP + 0.35; if (Math.abs(lx) <= 13) lineXs.push(lx); }
    const ND = lite ? 120 : 280, dropPos = new Float32Array(ND * 3), dropT = new Float32Array(ND);
    for (let i = 0; i < ND; i++) { dropT[i] = RR(); dropPos[i * 3] = lineXs[i % lineXs.length]; dropPos[i * 3 + 1] = 0.14; }
    const dropG = new BufferGeometry(); dropG.setAttribute("position", new BufferAttribute(dropPos, 3));
    const drops = new Points(dropG, new PointsMaterial({ color: 0x6fc0f0, size: 0.6, transparent: true, opacity: 0.95, depthWrite: false }));
    drops.visible = false; drops.frustumCulled = false; farm.add(drops);
    // the pump station, the old pickup, the farmer and a cat (all in mission-parts.js)
    const pipeM = new MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
    const pumpP = buildPump(lite), pumpG = pumpP.g, led = pumpP.led; pumpG.position.set(FARM_X + 3.4, 0, -2.4); pumpG.rotation.y = 0;
    let heroPalm = null;
    const mainM = pipeM.clone(); mainM.emissive = new Color(0x000000);
    const main = new Mesh(new CylinderGeometry(0.07, 0.07, 2 * FARM_X + 6, 8), mainM); main.rotation.z = Math.PI / 2; main.position.set(3, 0.1, -2.4);
    farm.add(pumpG, main);
    // water moving along the main from the pump to the rows (the drops below take over along each drip line)
    const NF = lite ? 36 : 70, flowPos = new Float32Array(NF * 3), flowT = new Float32Array(NF);
    for (let i = 0; i < NF; i++) { flowT[i] = i / NF; flowPos[i * 3 + 1] = 0.21; flowPos[i * 3 + 2] = -2.4; }
    const flowG = new BufferGeometry(); flowG.setAttribute("position", new BufferAttribute(flowPos, 3));
    const flow = new Points(flowG, new PointsMaterial({ color: 0x8fd4ff, size: 0.5, transparent: true, opacity: 0.95, depthWrite: false }));
    flow.visible = false; flow.frustumCulled = false; farm.add(flow);
    // one full-size date palm beside the well house, with its bunches, as a shade tree
    if (!lite) { const hero = buildPalm(false); hero.position.set(FARM_X + 11.6, 0, -2.4); hero.rotation.y = 1.1; hero.scale.setScalar(1.15); hero.userData.setHealth(0.9); farm.add(hero); obstacles.push([hero.position.x, hero.position.z, 0.6]); heroPalm = hero; }
    // the UAE flag on a pole by the well house, as on most Gulf farms (a place marker: red hoist band, green, white, black)
    const fcv = document.createElement("canvas"); fcv.width = 256; fcv.height = 128; const fg = fcv.getContext("2d");
    [["#00732F", 0], ["#FFFFFF", 43], ["#000000", 86]].forEach(([c, y]) => { fg.fillStyle = c; fg.fillRect(0, y, 256, 43); });
    fg.fillStyle = "#EF3340"; fg.fillRect(0, 0, 64, 128);
    const flagTex = new CanvasTexture(fcv); flagTex.colorSpace = SRGBColorSpace;
    const flagPole = new Group(); flagPole.position.set(FARM_X + 6.4, 0, 4.4);
    const poleM = new Mesh(new CylinderGeometry(0.08, 0.12, 9.5, 8), new MeshStandardMaterial({ color: 0xcfcfcf, roughness: 0.4, metalness: 0.6 })); poleM.position.y = 4.75; poleM.castShadow = !lite;
    const ball = new Mesh(new SphereGeometry(0.2, 10, 8), new MeshStandardMaterial({ color: 0xd4a73a, roughness: 0.3, metalness: 0.7 })); ball.position.y = 9.6;
    const flagPivot = new Group(); flagPivot.position.set(0.08, 8.7, 0);
    // Cloth, not a board: a 16 x 8 grid whose waves travel from the pole to the free end, growing as they go (the hoist is
    // tied to the pole and barely moves), with a second, faster ripple and a little sag at the fly. Lit, so the folds shade;
    // a touch of self-light keeps the colours readable at night under the well-house lamp.
    const flagGeo = new PlaneGeometry(3.2, 1.6, 16, 8); flagGeo.translate(1.6, 0, 0);
    const flagBase = flagGeo.attributes.position.array.slice();
    const flagM = new Mesh(flagGeo, new MeshStandardMaterial({ map: flagTex, side: DoubleSide, roughness: 0.85, emissive: 0xffffff, emissiveMap: flagTex, emissiveIntensity: 0.18 }));
    flagM.castShadow = !lite;
    const waveFlag = (t) => {
      const a = flagGeo.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) {
        const x0 = flagBase[i], y0 = flagBase[i + 1], u = Math.max(0, x0 / 3.2), amp = Math.pow(u, 1.15); // (x0 can be -2e-16 at the pole: pow of a negative is NaN)
        a[i + 2] = amp * (0.3 * Math.sin(5.5 * u * Math.PI - t * 5.2) + 0.09 * Math.sin(13 * u - t * 9.1 + y0 * 2.2));
        a[i] = x0 - amp * (0.1 + 0.05 * Math.sin(t * 2.1));
        a[i + 1] = y0 - u * u * 0.14 + amp * 0.04 * Math.sin(7 * u - t * 6 + 1);
      }
      flagGeo.attributes.position.needsUpdate = true; flagGeo.computeVertexNormals();
    };
    waveFlag(0);
    flagPivot.add(flagM); flagPole.add(poleM, ball, flagPivot); farm.add(flagPole); obstacles.push([flagPole.position.x, flagPole.position.z, 0.3]);
    const truck = buildTruck(lite); truck.position.set(FARM_X + 14, 0, -13); truck.rotation.y = -0.5; farm.add(truck);
    const farmer = buildFarmer(lite), person = farmer.g, head = farmer.head, lg = farmer.legs, am = farmer.arms, kn = farmer.knees, el2 = farmer.elbows;
    const HOME = [FARM_X + 3.4, -0.6], HOME_ROT = -2.98; // in front of the pump, facing it
    person.position.set(HOME[0], 0, HOME[1]); person.rotation.y = HOME_ROT;
    const skinM = farmer.mats.skin, trM = farmer.mats.trouser;
    farm.add(person);
    const cat = buildCat(lite); cat.g.position.set(FARM_X + 6.2, 0, -3.3); cat.g.rotation.y = 0.3; farm.add(cat.g); obstacles.push([FARM_X + 6.2, -3.3, 0.35]);
    // ---- the cold open: two other farmers who water another way (basin, flood), so the reader sees the choice ----
    const folk = (shirt, px, pz, ry) => { const f = buildFarmer(lite); f.g.userData.ownColour = true; f.mats.shirt.color.set(shirt); f.mats.shirt.userData.robe.color.set(shirt); f.g.position.set(px, 0, pz); f.g.rotation.y = ry; farm.add(f.g); return { g: f.g, a2: f.arms, e2: f.elbows }; };
    const blueM = new MeshBasicMaterial({ color: 0x4aa3d8, transparent: true, opacity: 0.8, depthWrite: false });
    const basinFolk = folk(0xb5651d, 22.5, -17, 2.4), floodFolk = folk(0x6b7280, 4.5, -57.2, -1.2);
    // basin: a ring of standing water round each palm near the first farmer
    const basinGeo = new CircleGeometry(1.22, 20); basinGeo.rotateX(-Math.PI / 2); // the water stands inside the basin's rim
    palms.forEach(([x, z, sc]) => { if (Math.hypot(x - 22.5, z + 17) < 9.5 && x > 15) { const b = new Mesh(basinGeo, blueM); b.position.set(x, 0.07, z); b.scale.set(sc, 1, sc); b.renderOrder = 1; farm.add(b); } });
    // flood: a whole strip between two rows, under water
    const strip = new Mesh(new PlaneGeometry(26, 3.4), blueM.clone()); strip.rotation.x = -Math.PI / 2; strip.position.set(-9, 0.1, -58.6); strip.renderOrder = 1; farm.add(strip);
    // labels over the three farmers, shown only during the cold open
    const labels = [];
    const tag = (txt, x, z) => { const sp = textSprite(txt || " ", { dir: document.dir }); sp.position.set(x, 4.6, z); sp.visible = false; farm.add(sp); labels.push(sp); return sp; };
    const lblBasin = tag((opts.text && opts.text.m_basin) || "Basin", 22.5, -17), lblFlood = tag((opts.text && opts.text.m_flood) || "Flood", 4.5, -57.2), lblDrip = tag((opts.text && opts.text.m_drip) || "Drip", FARM_X + 2.2, -0.9);
    const vig = (v) => MathUtils.clamp((v - 0.4) / 0.24, 0, 1);
    let wet = 0, running = false;
    // ---- free roam: the person walks the farm (camera-relative controls, a chase camera, nothing to walk through) ----
    const walk = { on: false, x: HOME[0], z: HOME[1], mx: 0, my: 0, ph: 0, near: "", cb: null };
    const obs = obstacles.concat(palms.map(([x, z, s2]) => [x, z, 0.45 * s2 + 0.1]), [[pumpG.position.x + 0.3, pumpG.position.z, 1.35], [truck.position.x, truck.position.z, 3.0]]);
    camObs = obs;
    const fwd = new Vector3(), arms = am, legs = lg;
    const marker = new Mesh(new RingGeometry(2.5, 3.0, 40), new MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.85, side: DoubleSide, depthWrite: false }));
    marker.rotation.x = -Math.PI / 2; marker.position.set(pumpG.position.x + 0.3, 0.13, pumpG.position.z + 0.2); marker.visible = false; farm.add(marker);
    // ---- in-world cues: a ring on the ground at the pump (where to act) and a small phone floating over the farmer (when the phone is the thing) ----
    const cueRing = marker; let cueKind = "";
    const cuePhone = textSprite("\u{1F4F1}", { dir: "ltr" }); cuePhone.visible = false; farm.add(cuePhone);
    // ---- acted out (the reading step): the farmer dips the meter (left hand) in a water drum by the pump and reads it, then takes the
    // phone out of a pocket (right hand) and holds it up. Each is its own act, started by its own button; between acts the farmer keeps the pose.
    // Arms are posed by a two-bone reach: a target in the world becomes a shoulder swing and an elbow bend (+ a sideways lean),
    // so the hand really is on the meter, the drum's water and the phone, whatever the lean of the body.
    const kit = buildKit(), handL = farmer.handL;
    const drum = buildBucket(); drum.g.position.set(HOME[0] + 0.31, 0, HOME[1] - 0.4); farm.add(drum.g); // on the farmer's left, under the left shoulder
    obstacles.push([drum.g.position.x, drum.g.position.z, 0.32]);
    const phone3 = buildPhone3d(); farm.add(phone3.g); phone3.g.visible = false;
    kit.meter.position.set(0, -0.14, 0.03); handL.add(kit.meter); kit.meter.visible = false;
    let meterText = "6.2";
    const act = { k: "", t: 0, cb: null };
    const lerp = MathUtils.lerp, sm = (a) => a * a * (3 - 2 * a), clamp01 = (x) => MathUtils.clamp(x, 0, 1);
    const L1 = 0.34, L2 = 0.36, tmpV = new Vector3();
    // point a hand (0 = left, 1 = right) at a world position; returns the forearm's overall forward angle (to keep a held tool vertical)
    function armTo(i, wx, wy, wz) {
      person.updateMatrixWorld(true);
      const l = person.worldToLocal(tmpV.set(wx, wy, wz)), sx = i === 0 ? -0.31 : 0.31;
      const dz = l.z, dy = l.y - 1.5, dx = l.x - sx, dd = Math.min(Math.hypot(dz, dy), L1 + L2 - 0.01);
      const bend = Math.PI - Math.acos(MathUtils.clamp((L1 * L1 + L2 * L2 - dd * dd) / (2 * L1 * L2), -1, 1));
      const phi = Math.atan2(dz, -dy), al = Math.acos(MathUtils.clamp((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd), -1, 1));
      arms[i].rotation.set(-(phi - al), 0, MathUtils.clamp(Math.atan2(dx, Math.hypot(dz, dy)), -0.9, 0.9));
      el2[i].rotation.set(-bend, 0, 0);
      return phi - al + bend;
    }
    const armRest = (i) => { arms[i].rotation.set(0, 0, 0); el2[i].rotation.set(0, 0, 0); };
    const armEase = (i, k) => { arms[i].rotation.x *= k; arms[i].rotation.z *= k; el2[i].rotation.x *= k; }; // k: 1 = keep the pose, 0 = at rest
    const world = (lx, ly, lz) => { person.updateMatrixWorld(true); return person.localToWorld(new Vector3(lx, ly, lz)); };
    const barrelTop = () => ({ x: drum.g.position.x, y: drum.surface, z: drum.g.position.z });
    // where things are when held: the meter up at chest height (left), the phone in front of the face (right), the eyes behind it
    const METER_UP = [-0.2, 1.3, 0.34], PHONE_AT = [0.12, 1.36, 0.3], EYE = [0.12, 1.58, 0.05];
    const POCKET_R = [0.2, 0.98, 0.12], POCKET_L = [-0.2, 1.2, 0.12];
    const meterTurn = Math.PI * 0.75; // the meter's display faces back and to the farmer's left, where the camera stands for this act
    function holdMeter() { const p = world(...METER_UP); const fa = armTo(0, p.x, p.y, p.z); kit.meter.rotation.set(fa, -meterTurn, 0); }
    function placePhone() { phone3.g.position.copy(world(...PHONE_AT)); phone3.g.lookAt(world(...EYE)); }
    function holdPhone() { placePhone(); const p = world(PHONE_AT[0] + 0.05, PHONE_AT[1] - 0.085, PHONE_AT[2] - 0.03); armTo(1, p.x, p.y, p.z); armRest(0); head.rotation.x = 0.35; }
    // camera views for the acts: the farmer's left side with the drum, the phone in front of the eyes, and the farmer's own look at the pump's timer
    MCAM.bucket = [world(-1.9, 1.8, -1.9), world(-0.3, 0.98, 0.3)];
    MCAM.phone = [world(...EYE), world(PHONE_AT[0], PHONE_AT[1], PHONE_AT[2])];
    MCAM.pumppov = [world(0.05, 1.66, 0.12), new Vector3(pumpG.position.x + 1.55, 1.3, pumpG.position.z + 0.3)];
    let fpvWant = false, fpOn = false;
    const ph = { pose: "rest" };
    function applyPose(name) {
      ph.pose = name; act.k = ""; person.rotation.x = 0; head.rotation.x = 0; armRest(0); armRest(1);
      kit.meter.visible = name === "meter"; phone3.g.visible = name === "phone"; kit.meter.rotation.set(0, 0, 0);
      if (name === "meter") { kit.setReading(meterText); holdMeter(); }
      if (name === "phone") holdPhone();
      requestFrame();
    }
    function actStep(dt) {
      act.t += dt; const t = act.t;
      if (act.k === "dip") {
        // 0-0.8 s: the left hand brings the meter down over the drum (the body leans a little); 0.8-1.6: the probe goes under;
        // 1.6-2.9: it sits in the water, the display counting; 2.9-3.9: it comes up to chest height showing the number. Done at 4.3.
        kit.meter.visible = true;
        const lean = sm(clamp01(t / 0.8)) * (1 - sm(clamp01((t - 2.9) / 0.8)));
        person.rotation.x = 0.16 * lean;
        const s = barrelTop(), up = world(...METER_UP);
        const down = sm(clamp01((t - 0.1) / 0.8)) * (1 - sm(clamp01((t - 2.9) / 0.8)));
        const submerge = sm(clamp01((t - 0.8) / 0.8)) * (1 - sm(clamp01((t - 2.9) / 0.5)));
        // the hand's height puts the probe tip (0.27 below the grip) 3 cm under the surface while submerged
        const hy = s.y + 0.27 - 0.03 * submerge;
        const fa = armTo(0, lerp(up.x, s.x, down), lerp(up.y, hy, down), lerp(up.z, s.z, down));
        kit.meter.rotation.set(fa, lerp(-meterTurn, -0.6, down) , 0);
        head.rotation.x = 0.22 * down;
        drum.ripple.material.opacity = submerge > 0.5 && t < 2.9 ? 0.55 * (0.5 + 0.5 * Math.sin(t * 9)) : 0; drum.ripple.scale.setScalar(1 + ((t * 1.6) % 1) * 1.6);
        kit.setReading(t > 2.2 ? meterText : null);
        if (t > 4.3) { drum.ripple.material.opacity = 0; ph.pose = "meter"; act.k = ""; person.rotation.x = 0; head.rotation.x = 0; holdMeter(); const f = act.cb; act.cb = null; f && f(); }
      } else if (act.k === "pickup") {
        // 0-0.7 s: the left hand puts the meter away in the shirt pocket (it disappears into it), then drops to rest; 0.5-1.4: the right hand dips to the
        // trouser pocket and comes back with the phone; 1.4-2.6: the phone is raised in front of the face and the head tips down to it. Done at 2.9.
        const mu = world(...METER_UP), sp = world(...POCKET_L), pk = world(...POCKET_R);
        if (t < 0.7) { const k = sm(t / 0.7); const fa = armTo(0, lerp(mu.x, sp.x, k), lerp(mu.y, sp.y, k), lerp(mu.z, sp.z, k)); kit.meter.rotation.set(fa, -meterTurn, 0); kit.meter.visible = t < 0.6; }
        else { kit.meter.visible = false; armTo(0, sp.x, sp.y, sp.z); armEase(0, 1 - sm(clamp01((t - 0.7) / 0.6))); }
        if (t > 0.5 && t < 1.4) { const k = sm((t - 0.5) / 0.9); const r0 = world(0.31, 0.2, 0.0); armTo(1, lerp(r0.x, pk.x, k), lerp(r0.y + 0.55, pk.y, k), lerp(r0.z + 0.1, pk.z, k)); phone3.g.visible = k > 0.8; phone3.g.position.copy(world(POCKET_R[0], POCKET_R[1] + 0.07, POCKET_R[2] + 0.03)); phone3.g.rotation.set(0, HOME_ROT, 0); }
        else if (t >= 1.4) {
          const k = sm(clamp01((t - 1.4) / 1.2)); phone3.g.visible = true;
          const a = world(POCKET_R[0], POCKET_R[1] + 0.07, POCKET_R[2] + 0.03), b = world(...PHONE_AT);
          phone3.g.position.set(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k)); phone3.g.lookAt(world(...EYE));
          armTo(1, phone3.g.position.x + 0.05 * k, phone3.g.position.y - 0.085 * k, phone3.g.position.z - 0.03 * k); head.rotation.x = 0.35 * k;
        }
        if (t > 2.9) { ph.pose = "phone"; act.k = ""; holdPhone(); const f = act.cb; act.cb = null; f && f(); }
      } else if (act.k === "lower") {
        // 0-1.0 s: the phone goes back into the pocket and the arm comes down
        const k = sm(clamp01(t / 0.9)), pk = world(POCKET_R[0], POCKET_R[1] + 0.07, POCKET_R[2] + 0.03), b = world(...PHONE_AT);
        phone3.g.position.set(lerp(b.x, pk.x, k), lerp(b.y, pk.y, k), lerp(b.z, pk.z, k)); phone3.g.lookAt(world(...EYE)); head.rotation.x = 0.35 * (1 - k);
        armTo(1, phone3.g.position.x + 0.05 * (1 - k), phone3.g.position.y - 0.085 * (1 - k), phone3.g.position.z - 0.03 * (1 - k));
        if (t > 1.0) { applyPose("rest"); const f = act.cb; act.cb = null; f && f(); }
      }
      requestFrame();
    }
    function endActK() { act.k = ""; }
    function endAct() { act.k = ""; }
    const nearWhat = () => {
      const dp = Math.hypot(walk.x - pumpG.position.x, walk.z - pumpG.position.z);
      if (dp < 4.2) return "pump";
      if (Math.hypot(walk.x - (FARM_X + 7), walk.z + 6) < 6.5) return "house";
      if (walk.x > -43 - 3 && walk.x < 43 && walk.z < -9 && walk.z > -48 && inCrops(walk.x, walk.z)) return "crops";
      if (walk.x > 15 && walk.x < FARM_X + 3 && walk.z > -48) return "neighbour";
      if (Math.abs(walk.x) <= 14 && walk.z > -36) return "yours";
      return "";
    };
    function walkStep(dt) {
      const sp = Math.hypot(walk.mx, walk.my);
      if (sp > 0.06) {
        camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
        let dx = fwd.x * walk.my - fwd.z * walk.mx, dz = fwd.z * walk.my + fwd.x * walk.mx;
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const v = 5.4 * Math.min(1, sp) * dt;
        let nx = MathUtils.clamp(walk.x + dx * v, -FARM_X - 9, FARM_X + 26), nz = MathUtils.clamp(walk.z + dz * v, FARM_Z1 - 4, 16);
        for (let k = 0; k < obs.length; k++) { // push out of anything solid (one pass is enough at this speed)
          const ex = nx - obs[k][0], ez = nz - obs[k][1], d = Math.hypot(ex, ez), m = obs[k][2] + 0.35;
          if (d < m && d > 1e-4) {
            // push out, and slide round it: walking straight at a trunk's centre must not pin the walker there
            const side = Math.sign(dx * ez - dz * ex) || 1;
            nx = obs[k][0] + (ex / d) * m - (ez / d) * side * v * 0.6; nz = obs[k][1] + (ez / d) * m + (ex / d) * side * v * 0.6;
          }
        }
        const F = fence.lines; // the frond fence is solid except at the east gate: cancel the part of the step that crosses it
        if (F) {
          const inX = (x) => x > F.X0 - 0.3 && x < F.X1 + 0.3, inZ = (z) => z > F.ZB - 0.3 && z < F.ZF + 0.3;
          const crosses = (a, b, line) => (a - line) * (b - line) <= 0 && a !== b;
          if (inX(nx) && (crosses(walk.z, nz, F.ZF) || crosses(walk.z, nz, F.ZB))) nz = walk.z;
          if (inZ(nz) && crosses(walk.x, nx, F.X0)) nx = walk.x;
          if (nz < F.ZG && nz > F.ZB && crosses(walk.x, nx, F.X1)) nx = walk.x;
        }
        walk.x = nx; walk.z = nz;
        let da = Math.atan2(dx, dz) - person.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da));
        person.rotation.y += da * Math.min(1, dt * 10);
        walk.ph += dt * 9 * Math.min(1, sp);
      }
      const amp = sp > 0.06 ? 0.7 : 0, sw = Math.sin(walk.ph) * amp;
      legs[0].rotation.x = sw; legs[1].rotation.x = -sw; arms[0].rotation.x = -sw * 0.7; arms[1].rotation.x = sw * 0.7;
      // knees bend as a leg swings forward (positive x on a hanging limb carries the foot back), elbows give a little with each arm swing
      kn[0].rotation.x = amp ? Math.max(0, -Math.sin(walk.ph)) * 1.0 : 0; kn[1].rotation.x = amp ? Math.max(0, Math.sin(walk.ph)) * 1.0 : 0;
      el2[0].rotation.x = amp ? -0.25 - 0.2 * Math.max(0, -sw) : 0; el2[1].rotation.x = amp ? -0.25 - 0.2 * Math.max(0, sw) : 0;
      person.position.set(walk.x, sp > 0.06 ? Math.abs(Math.sin(walk.ph)) * 0.06 : 0, walk.z);
      mc.tT.set(walk.x, 1.5, walk.z); mc.pT.set(walk.x, 5.4, walk.z + 11);
      marker.scale.setScalar(1 + 0.08 * Math.sin(time * 4));
      const n = nearWhat();
      if (n !== walk.near) { walk.near = n; if (walk.cb) walk.cb(n); }
    }
    mission = {
      setVigour(yv, tv) {
        const paint = (idx, v) => idx.forEach((i) => { tmp.copy(DRYC).lerp(palmBase[i], vig(v)); crowns.setColorAt(i, tmp); });
        paint(yoursIdx, yv); paint(theirsIdx, tv); crowns.instanceColor.needsUpdate = true; requestFrame();
      },
      setRunning(on) {
        running = on; drops.visible = on; flow.visible = on; led.material.color.set(on ? 0x62e26b : 0x6b6b6b);
        mainM.emissive.set(on ? 0x14476a : 0x000000); // the main shows blue while water is in it
        if (!on) { pumpP.needle.rotation.z = 0.8; pumpG.position.y = 0; }
        requestFrame();
      },
      setRole(r) { farmer.setRole(r); requestFrame(); },
      labels, setLabels(on) { labels.forEach((l) => (l.visible = on)); requestFrame(); },
      setWalk(on) {
        walk.on = on; mc.fast = on; marker.visible = on;
        if (on) { paused = false; walk.x = person.position.x; walk.z = person.position.z; walk.near = ""; }
        else { walk.mx = walk.my = 0; walk.x = HOME[0]; walk.z = HOME[1]; person.position.set(HOME[0], 0, HOME[1]); person.rotation.y = HOME_ROT; legs.forEach((l) => (l.rotation.x = 0)); arms.forEach((a) => (a.rotation.x = 0)); kn.forEach((k) => (k.rotation.x = 0)); el2.forEach((e) => (e.rotation.x = 0)); paused = !!opts.paused; }
        requestFrame();
      },
      setMove(x, y) { walk.mx = x; walk.my = y; requestFrame(); },
      onNear(fn) { walk.cb = fn; },
      cuePhone, setCue(kind) { cueKind = kind || ""; requestFrame(); },
      /** Act out taking a sample: "sample" plays the cup-and-meter sequence once, then calls done(). "" stops it. */
      /** Play one act once, then call done(): "dip" (the meter into the drum, then its number), "pickup" (meter away, phone out and up), "lower" (phone away). "" stops it. */
      act(kind, done) { if (!kind || walk.on) { endAct(); return; } act.k = kind; act.t = 0; act.cb = () => { done && done(); }; person.rotation.y = HOME_ROT; requestFrame(); },
      /** Put the farmer straight into a pose, no animation: "rest", "meter" (meter up showing its number) or "phone" (phone held up). */
      pose(name) { if (!walk.on) applyPose(name); },
      /** The number the meter will show after a dip. */
      setMeter(text) { meterText = String(text); if (ph.pose === "meter") kit.setReading(meterText); },
      /** Redraw the held phone's screen: { mode: "off" | "home" | "chat", msgs: [{ me, text }], typing, draft }. */
      setPhone(o) { phone3.setScreen(o); requestFrame(); },
      /** The irrigation timer on the pump's control box: minutes, and "set" | "run" | "done". */
      setTimer(min, mode) { pumpP.setTimer(min, mode || "set"); requestFrame(); },
      /** Camera presets that sit at the farmer's eyes hide the farmer's own head. */
      /** Test hook: the pose, the phone's place and whether it is shown. */
      state() { return { pose: ph.pose, act: act.k, phone: phone3.g.visible, at: phone3.g.position.toArray(), eye: camera.position.toArray() }; },
      onCam(name) { fpvWant = name === "phone" || name === "pumppov"; requestFrame(); },
      goHome() { walk.x = HOME[0]; walk.z = HOME[1]; person.position.set(HOME[0], 0, HOME[1]); requestFrame(); },
      step(dt) {
        if (walk.on) walkStep(dt);
        { // first-person views: once the camera has arrived at the eyes, the farmer's head steps out of the way; any other view shows it again
          const want = fpvWant && !walk.on && camera.position.distanceTo(mc.pT) < 0.45;
          if (want !== fpOn) { fpOn = want; farmer.setFirstPerson(want); }
        }
        cat.update(time);
        flagPivot.rotation.y = Math.sin(time * 0.7) * 0.06; waveFlag(time);
        // the basin farmer tips water from a bucket (both arms rise and fall together); the flood farmer works a hoe (arms in step, elbows bending)
        const pour = Math.sin(time * 1.3) * 0.5, hoe = Math.sin(time * 1.1 + 1) * 0.5;
        basinFolk.a2[0].rotation.x = pour - 0.5; basinFolk.a2[1].rotation.x = pour - 0.5; basinFolk.e2[0].rotation.x = basinFolk.e2[1].rotation.x = -0.6 - pour * 0.4;
        floodFolk.a2[0].rotation.x = hoe - 0.4; floodFolk.a2[1].rotation.x = hoe - 0.4; floodFolk.e2[0].rotation.x = floodFolk.e2[1].rotation.x = -0.5 + hoe * 0.5;
        strip.material.opacity = 0.7 + 0.08 * Math.sin(time * 1.7);
        wet += ((running ? 0.5 : 0) - wet) * Math.min(1, dt * 1.2); wetMat.opacity = wet;
        if (running) {
          for (let i = 0; i < NF; i++) { flowT[i] = (flowT[i] + dt * 0.35) % 1; flowPos[i * 3] = FARM_X + 3 - flowT[i] * (2 * FARM_X + 6); }
          flowG.attributes.position.needsUpdate = true;
          pumpP.needle.rotation.z = -0.9 + Math.sin(time * 23) * 0.03; // the gauge swings to working pressure and trembles there
          pumpG.position.y = Math.sin(time * 61) * 0.004; // motor hum: a hair of vibration
        }
        if (running) {
          for (let i = 0; i < ND; i++) { dropT[i] = (dropT[i] + dt * 0.18) % 1; dropPos[i * 3 + 2] = -1 - dropT[i] * 33; }
          dropG.attributes.position.needsUpdate = true;
        }
        if (heroPalm) heroPalm.userData.sway(time);
        cueRing.visible = cueKind === "pump" || walk.on; cuePhone.visible = cueKind === "phone";
        if (cueRing.visible) cueRing.scale.setScalar(1 + 0.08 * Math.sin(time * 4));
        if (cuePhone.visible) { cuePhone.position.y = 3.15 + Math.sin(time * 2.2) * 0.12; cuePhone.position.x = person.position.x; cuePhone.position.z = person.position.z; }
        if (act.k) actStep(dt);
        if (!walk.on && !act.k) { person.position.y = Math.sin(time * 1.6) * 0.012; head.rotation.y = Math.sin(time * 0.7) * 0.25; }
      },
    };
  }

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
  // ---------------- root zone: water drops and salt crystals, one set per side of the fork ----------------
  const MAXC = lite ? 400 : 1000, N = lite ? 160 : 480;
  const WATER = new Color(0x2f8fc4), DRAIN = new Color(0xe9eef2);
  const saltGeo = new OctahedronGeometry(0.045, 0);
  const saltMat = new MeshStandardMaterial({ color: 0xfffdf6, roughness: 0.3, emissive: 0x3a3226, emissiveIntensity: 0.15 });
  sides.forEach((sd) => {
    sd.salt = new InstancedMesh(saltGeo, saltMat, MAXC); sd.salt.count = 0; cutG.add(sd.salt);
    sd.slots = [];
    for (let q = 0; q < 4; q++) {
      const list = [];
      for (let k = 0; k < MAXC; k++) list.push([sd.xc + (R() * 2 - 1) * (W / 2 - 0.3), -Q * q - R() * Q, 0.02 + R() * 0.08, R() * 6.28, 0.6 + R() * 0.8]);
      sd.slots.push(list);
    }
    sd.drops = new Float32Array(N * 3); sd.dcol = new Float32Array(N * 3); sd.fate = new Float32Array(N); sd.speed = new Float32Array(N);
    sd.dg = new BufferGeometry();
    sd.dg.setAttribute("position", new BufferAttribute(sd.drops, 3)); sd.dg.setAttribute("color", new BufferAttribute(sd.dcol, 3));
    cutG.add(new Points(sd.dg, new PointsMaterial({ size: lite ? 0.09 : 0.07, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false })));
    sd.shown = [0, 0, 0, 0];
  });
  function newFate(sd) {
    const r = Math.random(); let acc = sd.state.lf;
    if (r < acc) return BOTTOM - 0.4;
    for (let i = 0; i < 4; i++) { acc += (1 - sd.state.lf) * UPTAKE[i]; if (r < acc) return -Q * i - Math.random() * Q; }
    return -Q * 4;
  }
  function colour(sd, i) { const cc = sd.drops[i * 3 + 1] < -RZ ? DRAIN : WATER; sd.dcol[i * 3] = cc.r; sd.dcol[i * 3 + 1] = cc.g; sd.dcol[i * 3 + 2] = cc.b; }
  function seedDrop(sd, i, top) {
    sd.drops[i * 3] = sd.xc + (Math.random() * 2 - 1) * (W / 2 - 0.4);
    sd.drops[i * 3 + 1] = top ? Math.random() * 0.3 : -Math.random() * (RZ + BELOW);
    sd.drops[i * 3 + 2] = 0.06 + Math.random() * 0.06;
    sd.fate[i] = newFate(sd); sd.speed[i] = 0.55 + Math.random() * 0.4; colour(sd, i);
  }
  const targets = (sd) => sd.state.layers.map((e) => Math.round(Math.min(1, e / 32) * (MAXC / 4)));
  function drawCrystals(sd) {
    let n = 0;
    for (let q = 0; q < 4; q++) for (let k = 0; k < sd.shown[q]; k++) {
      const [x, y, z, r, sc] = sd.slots[q][k];
      o.position.set(x, y, z); o.rotation.set(r, r * 0.7, 0); o.scale.setScalar(sc); o.updateMatrix();
      sd.salt.setMatrixAt(n++, o.matrix);
    }
    sd.salt.count = n; sd.salt.instanceMatrix.needsUpdate = true;
  }
  // labels over the two halves (page strings; the card under the picture says the same in text)
  const TXT = opts.text || {};
  const lblUsual = textSprite(TXT.usual || "Usual watering", { dir: document.dir });
  const lblAdv = textSprite(TXT.advisor || "With the advisor", { bg: "rgba(31,77,42,.9)", dir: document.dir });
  const lblRefer = textSprite(TXT.refer || "Advisor: get expert help", { bg: "rgba(122,32,22,.9)", dir: document.dir });
  lblUsual.position.set(XC[0], 0.55, 0.6); lblAdv.position.set(XC[1], 0.55, 0.6); lblRefer.position.copy(lblAdv.position);
  farm.add(lblUsual, lblAdv, lblRefer);
  let adv = advisorWater(opts.ecw ?? 6.2);
  function setRZ(ecw, row) {
    adv = advisorWater(ecw);
    [model(ecw, row), model(ecw, adv.row)].forEach((m, k) => {
      const sd = sides[k]; sd.state = m;
      sd.soil.paintSalt(m.layers); sd.tex.needsUpdate = true;
      sd.palm.userData.setHealth(m.yieldPct / 100);
      if (paused) { sd.shown = targets(sd); drawCrystals(sd); }
    });
    lblAdv.visible = !adv.refer; lblRefer.visible = adv.refer;
    requestFrame();
  }
  [model(opts.ecw ?? 6.2, opts.row ?? 1), model(opts.ecw ?? 6.2, adv.row)].forEach((m, k) => {
    const sd = sides[k]; sd.state = m;
    sd.soil.paintSalt(m.layers); sd.palm.userData.setHealth(m.yieldPct / 100);
    for (let i = 0; i < N; i++) seedDrop(sd, i, false);
    sd.shown = targets(sd); drawCrystals(sd);
  });
  lblAdv.visible = !adv.refer; lblRefer.visible = adv.refer;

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
    farmDay: skyTex([[0, "#8fb6cf"], [0.42, "#eccb9c"], [0.75, "#f3d5a8"], [1, "#f4dcb4"]]),
    farmNight: skyTex([[0, "#0a0e1c"], [0.5, "#1a2032"], [0.85, "#3e3440"], [1, "#5a4444"]]),
  };
  function applyTheme() {
    const inSpace = space.visible;
    scene.background = inSpace ? (night ? SKY.spaceNight : SKY.spaceDay) : (night ? SKY.farmNight : SKY.farmDay);
    // space: linear haze only far away, so the satellite picture stays clear; farm: thicker warm air with
    // distance (exponential), the same colour as the sky near the horizon
    scene.fog = inSpace ? new Fog(night ? 0x241f3d : 0xe9d3b0, 90, 330) : new FogExp2(night ? 0x2e2a33 : 0xf1d3a6, lite ? 0.0065 : 0.0058);
    // space: neutral light, so the satellite colours stay true; farm: low golden sun by day, cool moonlight
    // with warm ground bounce at night (moonlit sand stays warm, it does not turn blue)
    hemi.color.set(night ? 0xa8aed0 : inSpace ? 0xffffff : 0xffe4bd); hemi.groundColor.set(night ? 0x4a3a34 : inSpace ? 0x777777 : 0x9a6434);
    hemi.intensity = night ? 1.05 : inSpace ? 1.3 : 1.0;
    sun.color.set(night ? 0xc2cbf2 : inSpace ? 0xffffff : 0xffb873); sun.intensity = night ? 1.4 : inSpace ? 1.6 : 3.1;
    sun.position.copy(night ? SUN_NIGHT : SUN_DAY);
    lamp.intensity = night && !inSpace ? 40 : 0;
    stars.visible = night; moon.visible = moonCut.visible = night && !inSpace; carpet.visible = night && !inSpace;
    renderer.toneMappingExposure = night ? 1.3 : inSpace ? 0.95 : 1.0;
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
    [2.45, v3(6.5, 2.6, 7), v3(2, 1.2, -3)],
    [2.75, v3(3, 1.2, 14), v3(0, 0, -1)],
    [3.0, v3(0, 0.7, 17), v3(0, 0.5, 0)], // the fork: both halves, both palms; distance set in fitFork()
  ];
  let farmPos, farmTgt;
  const buildCurves = () => {
    farmPos = new CatmullRomCurve3(farmKeys.map((k) => k[1]), false, "centripetal");
    farmTgt = new CatmullRomCurve3(farmKeys.map((k) => k[2]), false, "centripetal");
  };
  buildCurves();
  // Fit the fork in the free part of the screen: the cards cover the left third on wide screens and the
  // bottom half on phones (see the view offset in resize()).
  function fitFork(aspect, fov) {
    const tv = Math.tan(MathUtils.degToRad(fov / 2)), th = tv * aspect;
    const wide = aspect >= 1.1;
    const halfW = W + GAP / 2 + 0.6, halfH = 5.2; // windows plus number labels; palm tops to the bottom of the cut
    // shares of the half-screen left free by the card at the fork (see viewShift)
    const d = Math.max(halfH / (tv * (wide ? 0.92 : 0.5)), halfW / (th * (wide ? 0.5 : 0.96)));
    farmKeys[farmKeys.length - 1][1].set(0, 0.7, d);
    farmKeys[farmKeys.length - 2][1].set(3, 1.2, Math.max(14, d * 0.8));
    buildCurves();
  }
  function farmT(u) { // u -> curve parameter, so each key lands on its own u
    for (let i = 1; i < farmKeys.length; i++) if (u <= farmKeys[i][0]) {
      const a = farmKeys[i - 1][0], b = farmKeys[i][0];
      return (i - 1 + (u - a) / (b - a)) / (farmKeys.length - 1);
    }
    return 1;
  }
  const ease = (x) => x * x * (3 - 2 * x);
  // Targets (set by scroll, buttons, drag, keys) and the smoothed values the camera actually uses. One
  // smoothing for everything: each value closes the same share of the gap every frame (critically damped).
  let uT = 0, yawT = 0, pitchT = 0, zoomT = 1;
  let u = 0, yaw = 0, pitch = 0, zoom = 1;
  const SMOOTH = 7; // per second
  let fade = null; // map layer cross-fade in chapter 1
  function stepFade(dt) {
    if (!fade) return false;
    fade.t = Math.min(1, fade.t + dt / 0.45);
    fade.m.material.opacity = fade.t * fade.t * (3 - 2 * fade.t);
    if (fade.t >= 1) { terrMat.map = fade.tx; terrMat.needsUpdate = true; space.remove(fade.m); fade.m.material.dispose(); fade = null; return true; }
    return true;
  }
  function settle(dt) {
    if (opts.stills) { u = uT; yaw = yawT; pitch = pitchT; zoom = zoomT; return false; }
    let gliding = false;
    if (opts.mission) {
      const km = 1 - Math.exp(-(mc.fast ? 8 : 3.4) * dt);
      mc.p.lerp(mc.pT, km); mc.t.lerp(mc.tT, km);
      gliding = mc.p.distanceTo(mc.pT) > 0.02 || mc.t.distanceTo(mc.tT) > 0.02;
    }
    const k = 1 - Math.exp(-SMOOTH * dt);
    u += (uT - u) * k; yaw += (yawT - yaw) * k; pitch += (pitchT - pitch) * k; zoom += (zoomT - zoom) * k;
    const moving = Math.abs(uT - u) > 1e-4 || Math.abs(yawT - yaw) > 1e-4 || Math.abs(pitchT - pitch) > 1e-4 || Math.abs(zoomT - zoom) > 1e-4;
    if (!moving) { u = uT; yaw = yawT; pitch = pitchT; zoom = zoomT; }
    return moving || gliding;
  }
  // Move the centre of the view away from the text cards: to the right on wide screens (left in Arabic and
  // Urdu, where the cards sit on the right), and up on phones, where the cards sit at the bottom. At the fork
  // (chapter 4, the biggest card) the view moves a little further, so both halves are fully in the clear.
  const view = { w: 0, h: 0, rtl: false, shift: -1 };
  function applyShift() {
    if (!view.w) return;
    if (opts.mission) { camera.clearViewOffset(); camera.updateProjectionMatrix(); return; } // the mission's cards sit beside the picture, not over it
    if (opts.stills) { camera.clearViewOffset(); camera.updateProjectionMatrix(); return; }
    const k = MathUtils.smoothstep(u, 2.55, 3);
    const wide = view.w / view.h >= 1.1;
    const sh = wide ? 0.15 + 0.08 * k : 0.2 + 0.04 * k;
    if (Math.abs(sh - view.shift) < 1e-4) return;
    view.shift = sh;
    if (wide) camera.setViewOffset(view.w, view.h, (view.rtl ? 1 : -1) * view.w * sh, 0, view.w, view.h);
    else camera.setViewOffset(view.w, view.h, 0, view.h * sh, view.w, view.h);
    camera.updateProjectionMatrix();
  }
  const P = new Vector3(), T = new Vector3();
  // CAMERA GUARD (PHYSICS.md rule: the camera is never allowed below the ground or inside something solid).
  // Pitching the free-look view down-and-round used to swing the camera under the sand: the ground is one-sided,
  // so from below it vanished and left a boulder's underside against the bare sky. Every frame, after the orbit is
  // applied, the camera is (1) kept inside the ground's footprint, (2) pushed out of trees, buildings and the pump,
  // and (3) lifted to a clear height above the highest sand within 1.5 m. The view still looks at the same target.
  const CAM_CLEAR = opts.mission ? 1.1 : 0.8;
  function keepCameraAboveGround(p) {
    if (space.visible || mc.fpv) return; // in first person the camera is the farmer's eyes: where it is, it is
    if (opts.mission) {
      p.x = MathUtils.clamp(p.x, -170, 170); p.z = MathUtils.clamp(p.z, -250, 110);
      if (camObs) for (let k = 0; k < camObs.length; k++) {
        const o = camObs[k], ex = p.x - o[0], ez = p.z - o[1], m = o[2] + 0.5, dd = Math.hypot(ex, ez);
        if (dd < m) { if (dd < 1e-4) p.x += m; else { p.x = o[0] + ex / dd * m; p.z = o[1] + ez / dd * m; } }
      }
    } else if (p.z > -2) return; // the journey's cut: in front of the soil wall the camera may be below ground level on purpose
    const g = Math.max(duneY(p.x, p.z), duneY(p.x + 1.5, p.z), duneY(p.x - 1.5, p.z), duneY(p.x, p.z + 1.5), duneY(p.x, p.z - 1.5));
    if (p.y < g + CAM_CLEAR) p.y = g + CAM_CLEAR;
  }
  // mission: named views, and a camera that glides between them (the reader can still turn it by dragging)
  MCAM.all = [v3(24, 50, 36), v3(6, 0, -32)];
  MCAM.neighbour = [v3(38, 8.5, 12), v3(30, 1.2, -16)];
  MCAM.yours = [v3(3, 6.8, 16), v3(0, 2.2, -14)];
  MCAM.truck = [v3(FARM_X + 22, 3.2, -4), v3(FARM_X + 14, 1.3, -13)]; // (not used by the mission's steps: a look at the old pickup)
  MCAM.basin = [v3(30, 8.5, -5), v3(22.5, 1.2, -17)];
  MCAM.flood = [v3(16, 8, -44), v3(-4, 0.8, -58)];
  MCAM.pump = [v3(FARM_X + 8.2, 2.0, 3.4), v3(FARM_X + 3.3, 1.05, -2.2)];
  const mc = { p: MCAM.all[0].clone(), t: MCAM.all[1].clone(), pT: MCAM.all[0].clone(), tT: MCAM.all[1].clone() };
  function placeCamera() {
    applyShift();
    const inSpace = u < SPLIT;
    if (space.visible !== inSpace) { space.visible = inSpace; farm.visible = !inSpace; applyTheme(); }
    if (inSpace) { const s = ease(MathUtils.clamp(u / SPLIT, 0, 1)); spacePos.getPoint(s, P); spaceTgt.getPoint(s, T); }
    else if (opts.mission) { P.copy(mc.p); T.copy(mc.t); }
    else { const s = farmT(MathUtils.clamp(u, SPLIT, 3)); farmPos.getPoint(s, P); farmTgt.getPoint(s, T); }
    // the reader's turn (drag, arrow keys, buttons): orbit around the target
    const d = P.clone().sub(T).multiplyScalar(zoom);
    d.applyAxisAngle(new Vector3(0, 1, 0), yaw);
    const side = new Vector3(0, 1, 0).cross(d).normalize();
    if (side.lengthSq() > 0) d.applyAxisAngle(side, pitch);
    camera.position.copy(T).add(d);
    keepCameraAboveGround(camera.position);
    camera.lookAt(T);
    const showFork = !inSpace && u > 2.55;
    lblUsual.visible = showFork; lblAdv.visible = showFork && !adv.refer; lblRefer.visible = showFork && adv.refer;
    // keep the sun's shadow box on what the camera sees in the farm
    if (!inSpace) { sun.target.position.set(T.x, 0, Math.min(T.z, -6)); sun.position.copy(sun.target.position).add(night ? SUN_NIGHT : SUN_DAY); }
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
      m.userData.legs.forEach((l, j) => {
        const q = ph + (j % 2 ? Math.PI : 0);
        l.rotation.z = Math.sin(q) * 0.4; // swing (pacing: same side together)
        l.userData.knee.rotation.z = -Math.max(0, Math.cos(q)) * 0.7; // the knee folds as the foot comes forward
      });
      m.userData.rig.position.y = Math.abs(Math.sin(ph)) * 0.09 - 0.04; m.userData.rig.rotation.x = Math.sin(ph) * 0.025;
      m.userData.neckG.rotation.z = Math.sin(ph * 2 - 0.6) * 0.07;
    });
    // houbaras: a loose flock crossing the sky in a long loop
    flock.forEach((b) => {
      const k = b.userData.k, a = time * 0.09 + k * 0.05;
      b.position.set(Math.cos(a) * 70 + k * 2.2, 18 + Math.sin(a * 2) * 3 + (k % 2) * 1.5, -40 + Math.sin(a) * 45 - k * 1.6);
      b.rotation.y = -a - Math.PI / 2;
      const f = Math.sin(time * 7 + k) * 0.6; b.userData.wl.rotation.x = f; b.userData.wr.rotation.x = -f;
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
    if (mission) mission.step(dt);
    // beacon at the close-up point
    ring.scale.setScalar(1 + 0.25 * Math.sin(time * 3)); beam.material.opacity = 0.25 + 0.12 * Math.sin(time * 3);
    // palm sway, water drops, salt crystals
    sides.forEach((sd, k) => {
      sd.palm.userData.sway(time + k * 1.7);
      for (let i = 0; i < N; i++) {
        const y = sd.drops[i * 3 + 1] - sd.speed[i] * dt;
        if (y <= sd.fate[i]) { seedDrop(sd, i, true); continue; }
        sd.drops[i * 3 + 1] = y; if (y < -RZ) colour(sd, i);
      }
      sd.dg.attributes.position.needsUpdate = true; sd.dg.attributes.color.needsUpdate = true;
      const tg2 = targets(sd); let ch = false;
      for (let q = 0; q < 4; q++) if (sd.shown[q] !== tg2[q]) { sd.shown[q] += Math.sign(tg2[q] - sd.shown[q]) * Math.max(1, Math.round(Math.abs(tg2[q] - sd.shown[q]) * 0.08)); ch = true; }
      if (ch) drawCrystals(sd);
    });
  }
  function frame() {
    raf = 0;
    timer.update();
    const dt = Math.min(0.05, timer.getDelta());
    acc += dt;
    if (acc < 1 / FPS - 0.002) { schedule(); return; }
    const step = acc; acc = 0;
    if (!paused) animate(step);
    const moving = settle(step) | stepFade(step);
    placeCamera();
    renderer.render(scene, camera);
    dirty = moving;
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
    fitFork(camera.aspect, camera.fov);
    // fork labels: about 5 % of the picture's height whatever the screen (sprites ignore distance)
    const lh = (camera.aspect < 1 ? 0.075 : 0.1) * Math.tan(MathUtils.degToRad(camera.fov / 2));
    [lblUsual, lblAdv, lblRefer].forEach((l) => l.scale.set(lh * l.userData.aspect, lh, 1));
    if (mission) mission.labels.forEach((l) => l.scale.set(lh * l.userData.aspect * 1.25, lh * 1.25, 1));
    if (mission) mission.cuePhone.scale.set(lh * 1.9 * mission.cuePhone.userData.aspect, lh * 1.9, 1);
    // Move the centre of the view away from the text cards: to the right on wide screens (left in Arabic and
    // Urdu, where the cards sit on the right), and up on phones, where the cards sit at the bottom.
    const rtl = document.dir === "rtl";
    view.w = r.width; view.h = r.height; view.rtl = rtl; view.shift = -1;
    applyShift();
    camera.updateProjectionMatrix();
    requestFrame();
  }
  new ResizeObserver(resize).observe(stage);
  document.addEventListener("visibilitychange", schedule);

  applyTheme();
  animate(0.001);
  if (opts.mission) uT = 1.5; // the farm, never the map
  u = uT;
  placeCamera();
  // Compile every shader before the first frame, without blocking the page where the browser allows it.
  farm.visible = true;
  if (renderer.extensions.has("KHR_parallel_shader_compile")) { try { await renderer.compileAsync(scene, camera); } catch (_) { /* compiled on first frame instead */ } }
  farm.visible = uT >= SPLIT; space.visible = !farm.visible;

  return {
    setProgress(v) { uT = MathUtils.clamp(v, 0, 3); requestFrame(); },
    // the journey keeps the view near its route; the mission lets you go right round the pump and look from above (yaw +-2.4, pitch -0.3..0.42; the camera guard keeps it above the ground)
    orbitBy(dy, dp = 0) { if (mc.fpv) return; const Y = mission ? 2.4 : 1.0; yawT = MathUtils.clamp(yawT + dy, -Y, Y); pitchT = MathUtils.clamp(pitchT + dp, mission ? -0.3 : -0.25, mission ? 0.42 : 0.3); requestFrame(); },
    zoomBy(f) { zoomT = MathUtils.clamp(zoomT * f, 0.6, 1.5); requestFrame(); },
    resetOrbit() { yawT = 0; pitchT = 0; zoomT = 1; requestFrame(); },
    setLayer: async (name) => {
      if (!info) return;
      const tx = await loadTex(name);
      if (!tx || tx === terrMat.map) return;
      // cross-fade: the new picture fades in over the old one, then replaces it
      if (fade) { space.remove(fade.m); fade.m.material.dispose(); }
      const m = new Mesh(tg, new MeshStandardMaterial({ map: tx, roughness: 1, metalness: 0, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
      space.add(m); fade = { m, tx, t: 0 };
      if (opts.stills) fade.t = 1;
      requestFrame();
    },
    setRZ,
    mission: mission && {
      setVigour: mission.setVigour, setRunning: mission.setRunning, setRole: mission.setRole,
      setLabels: mission.setLabels, setWalk: mission.setWalk, setMove: mission.setMove, onNear: mission.onNear, goHome: mission.goHome, setCue: mission.setCue, act: mission.act,
      pose: mission.pose, state: mission.state, setMeter: mission.setMeter, setPhone: mission.setPhone, setTimer: mission.setTimer,
      /** Test hook: put the camera at p looking at t (arrays of x, y, z). */
      setView(p, t, instant) { mc.pT.set(...p); mc.tT.set(...t); if (instant) { mc.p.copy(mc.pT); mc.t.copy(mc.tT); } requestFrame(); },
      setCam(name, instant) { const v = MCAM[name]; if (!v) return; mission.onCam(name); mc.fpv = name === "phone" || name === "pumppov"; if (mc.fpv) { yawT = pitchT = 0; zoomT = 1; } mc.pT.copy(v[0]); mc.tT.copy(v[1]); if (instant) { mc.p.copy(v[0]); mc.t.copy(v[1]); } requestFrame(); },
    },
    setTheme(n) { night = n; applyTheme(); },
    setVisible(v) { visible = v; schedule(); },
    pause(p) { paused = p; if (!p) timer.update(); requestFrame(); },
    get paused() { return paused; },
    start() { running = true; resize(); schedule(); },
    renderNow() { placeCamera(); renderer.render(scene, camera); },
    /** Test hook: where the camera is, and the sand height under it. */
    camState() { return { x: camera.position.x, y: camera.position.y, z: camera.position.z, ground: duneY(camera.position.x, camera.position.z) }; },
    hasData: !!info,
    canvas: renderer.domElement,
  };
}
