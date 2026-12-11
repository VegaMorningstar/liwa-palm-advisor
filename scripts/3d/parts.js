/* Parts shared by the 3D journey: the detailed date palm, roots on the cut, the soil texture
   with salt haze per quarter of the root zone, and number labels. Moved here from the first
   root-zone explorer (scene.js), unchanged in what they show. Scene units; not to scale. */
import {
  Mesh, Group, PlaneGeometry, CylinderGeometry, SphereGeometry, TubeGeometry, CatmullRomCurve3, Vector3,
  MeshStandardMaterial, CanvasTexture, SRGBColorSpace, InstancedMesh, Object3D, Color, MathUtils, DoubleSide,
  Sprite, SpriteMaterial,
} from "three";

export const W = 7, RZ = 3.2, BELOW = 1.1, Q = RZ / 4; // root zone 0..-3.2, drainage to -4.3
export const BOTTOM = -(RZ + BELOW);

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
