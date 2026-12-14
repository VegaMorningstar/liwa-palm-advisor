/* The farmer mission's props: the farmer, the pump, the pickup and a cat. Source file; bundled into scene.js.
   Everything is built from plain shapes (no model files), sized in metres, so it costs no download.
   What they are modelled on, and what they are not:
   - The pump is an electric centrifugal pump with a finned motor on a concrete plinth, a gauge, a gate valve, a control
     box and a steel shade roof: the ordinary kit at a drip-irrigated farm. No brand marks anywhere.
   - The pickup is a plain, faded, boxy farm truck of the old kind. No badge, no make.
   - The farmer is either a farm worker (work shirt, trousers, cap) or the owner (kandura and ghutra), chosen on the
     first screen of the mission. A drawing of a person at work: nobody in particular.
   Walking animation: buildFarmer() returns the legs and arms as pivots at the hip and shoulder. */
import {
  Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, CapsuleGeometry, TorusGeometry, ConeGeometry,
  MeshStandardMaterial, MeshBasicMaterial, DoubleSide, CatmullRomCurve3, Vector3, TubeGeometry,
} from "three";

const mat = (color, rough = 0.8, metal = 0) => new MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const shadow = (g, on) => g.traverse((m) => { if (m.isMesh) { m.castShadow = on; m.receiveShadow = true; } });

/** The farmer. Faces +z. Returns { g, legs: [l, r], knees: [l, r], arms: [l, r], elbows: [l, r], hand, head, setRole("worker" | "owner") }. */
export function buildFarmer(lite) {
  const g = new Group();
  const skin = mat(0xa8714a, 0.75), shirt = mat(0x2f6b8f, 0.85), trouser = mat(0x7b6a4f, 0.9), boot = mat(0x2a2420, 0.7);
  const white = mat(0xf3efe6, 0.9), black = mat(0x16130f, 0.8), hair = mat(0x1d1712, 0.9);
  // legs: a pivot at the hip, a thigh, and a shin that bends at the knee (so the walk is a step, not a swing of two poles)
  const knees = [];
  const legs = [-0.11, 0.11].map((x) => {
    const p = new Group(); p.position.set(x, 0.93, 0);
    const th = new Mesh(new CapsuleGeometry(0.095, 0.3, 3, 8), trouser); th.position.y = -0.23;
    const k = new Group(); k.position.y = -0.45;
    const sh = new Mesh(new CapsuleGeometry(0.085, 0.24, 3, 8), trouser); sh.position.y = -0.23;
    const b = new Mesh(new BoxGeometry(0.17, 0.11, 0.3), boot); b.position.set(0, -0.38, 0.05);
    k.add(sh, b); p.add(th, k); g.add(p); knees.push(k); return p;
  });
  // torso
  const torso = new Mesh(new CapsuleGeometry(0.19, 0.4, 4, 10), shirt); torso.scale.set(1.15, 1, 0.78); torso.position.y = 1.3; g.add(torso);
  // arms: a pivot at the shoulder, an upper arm, and a forearm that bends at the elbow and ends in a hand (the cup and meter go in the hand)
  const elbows = [];
  const arms = [-0.31, 0.31].map((x) => {
    const p = new Group(); p.position.set(x, 1.5, 0);
    const a = new Mesh(new CapsuleGeometry(0.065, 0.22, 3, 8), shirt); a.position.y = -0.18;
    const e = new Group(); e.position.y = -0.34;
    const f = new Mesh(new CapsuleGeometry(0.058, 0.2, 3, 8), shirt); f.position.y = -0.17;
    const h = new Mesh(new SphereGeometry(0.06, 8, 6), skin); h.position.y = -0.33;
    e.add(f, h); p.add(a, e); g.add(p); elbows.push(e); return p;
  });
  const hand = new Group(); hand.position.set(0, -0.36, 0.02); elbows[1].add(hand); // the right hand holds what the farmer carries
  // head
  const neck = new Mesh(new CylinderGeometry(0.06, 0.07, 0.1, 8), skin); neck.position.y = 1.62; g.add(neck);
  const head = new Group(); head.position.y = 1.78; g.add(head);
  const skull = new Mesh(new SphereGeometry(0.15, 14, 12), skin); skull.scale.set(0.92, 1.1, 1); head.add(skull);
  [-0.055, 0.055].forEach((x) => { const e = new Mesh(new SphereGeometry(0.014, 6, 5), black); e.position.set(x, 0.02, 0.14); head.add(e); });
  const nose = new Mesh(new SphereGeometry(0.025, 6, 5), skin); nose.position.set(0, -0.015, 0.155); head.add(nose);
  [-0.14, 0.14].forEach((x) => { const e = new Mesh(new SphereGeometry(0.03, 6, 5), skin); e.position.set(x, 0, 0); head.add(e); });
  // worker: cap with a brim, a scarf round the neck, work trousers
  const workerG = new Group();
  const dome = new Mesh(new SphereGeometry(0.165, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x24506b, 0.9)); dome.position.y = 0.03; dome.scale.set(0.95, 1, 1.02);
  const brim = new Mesh(new BoxGeometry(0.22, 0.02, 0.15), mat(0x24506b, 0.9)); brim.position.set(0, 0.035, 0.17); brim.rotation.x = 0.12;
  const scarf = new Mesh(new TorusGeometry(0.085, 0.032, 6, 12), mat(0xe9e2d0, 0.95)); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.58;
  const hairBack = new Mesh(new SphereGeometry(0.155, 10, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.4), hair); hairBack.position.set(0, 0.0, -0.01);
  head.add(dome, brim, hairBack); workerG.add(scarf); g.add(workerG);
  // owner: kandura (a long white robe) with a ghutra (white head cloth) held by a black agal (ring)
  const ownerG = new Group();
  const robe = new Mesh(new CylinderGeometry(0.2, 0.31, 1.18, 14, 1, true), white); robe.material.side = DoubleSide; robe.position.y = 0.72;
  const robeTop = new Mesh(new CapsuleGeometry(0.19, 0.3, 4, 10), white); robeTop.scale.set(1.18, 1, 0.8); robeTop.position.y = 1.31;
  const cloth = new Mesh(new SphereGeometry(0.185, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), white); cloth.position.set(0, 1.79, -0.012); cloth.scale.set(0.97, 1.08, 1.06);
  const drape = new Mesh(new BoxGeometry(0.34, 0.26, 0.05), white); drape.position.set(0, 1.62, -0.15);
  const agal = new Mesh(new TorusGeometry(0.155, 0.014, 6, 18), black); agal.rotation.x = Math.PI / 2; agal.position.set(0, 1.86, -0.005);
  const stache = new Mesh(new BoxGeometry(0.07, 0.014, 0.02), hair); stache.position.set(0, -0.045, 0.148);
  ownerG.add(robe, robeTop); head.add(stache);
  const ownerHead = new Group(); ownerHead.add(cloth, drape, agal); ownerHead.position.y = 0; g.add(ownerG, ownerHead);
  ownerHead.position.y = 0;
  function setRole(r) {
    const owner = r === "owner";
    ownerG.visible = ownerHead.visible = owner; workerG.visible = dome.visible = brim.visible = hairBack.visible = !owner;
    stache.visible = owner;
    torso.visible = !owner; trouser.color.set(owner ? 0xf3efe6 : 0x7b6a4f); shirt.color.set(owner ? 0xf3efe6 : 0x2f6b8f);
    boot.color.set(owner ? 0x6b4a2c : 0x2a2420);
  }
  setRole("worker");
  shadow(g, !lite);
  return { g, legs, knees, arms, elbows, hand, head, setRole, mats: { shirt, trouser, skin } };
}

/** The pump station, centred on the concrete pad, discharge towards -x (where the farm is). Returns { g, led, button, needle }. */
export function buildPump(lite) {
  const g = new Group();
  const concrete = mat(0xb9b4a8, 0.95), steel = mat(0x8a949c, 0.45, 0.6), blue = mat(0x2d5f86, 0.5, 0.25), dark = mat(0x23292e, 0.6, 0.4), red = mat(0x9b2418, 0.5, 0.3);
  const pad = new Mesh(new BoxGeometry(2.6, 0.16, 1.5), concrete); pad.position.y = 0.08; g.add(pad);
  // motor: a finned cylinder along x, a fan cowl at the back and a terminal box on top
  const motor = new Mesh(new CylinderGeometry(0.3, 0.3, 0.85, 20), blue); motor.rotation.z = Math.PI / 2; motor.position.set(0.55, 0.62, 0);
  for (let i = 0; i < 9; i++) { const f = new Mesh(new CylinderGeometry(0.325, 0.325, 0.025, 20), blue); f.rotation.z = Math.PI / 2; f.position.set(0.18 + i * 0.09, 0.62, 0); g.add(f); }
  const cowl = new Mesh(new CylinderGeometry(0.31, 0.27, 0.22, 20), dark); cowl.rotation.z = Math.PI / 2; cowl.position.set(1.08, 0.62, 0);
  const tbox = new Mesh(new BoxGeometry(0.3, 0.16, 0.24), dark); tbox.position.set(0.55, 0.98, 0);
  [-0.4, 0.4].forEach((z) => { const foot = new Mesh(new BoxGeometry(0.7, 0.1, 0.1), dark); foot.position.set(0.55, 0.26, z * 0.65); g.add(foot); });
  // pump body (volute), suction pipe out to +z side, discharge up and round to the farm main
  const volute = new Mesh(new CylinderGeometry(0.34, 0.34, 0.3, 24), steel); volute.rotation.z = Math.PI / 2; volute.position.set(-0.12, 0.62, 0);
  const nose = new Mesh(new CylinderGeometry(0.14, 0.14, 0.2, 14), steel); nose.rotation.z = Math.PI / 2; nose.position.set(-0.34, 0.62, 0);
  const suction = new Mesh(new CylinderGeometry(0.1, 0.1, 0.9, 12), steel); suction.rotation.x = Math.PI / 2; suction.position.set(-0.4, 0.45, 0.7);
  const flange = (x, y, z, rot) => { const f = new Mesh(new CylinderGeometry(0.17, 0.17, 0.04, 14), steel); f.position.set(x, y, z); f.rotation.set(rot[0], rot[1], rot[2]); return f; };
  const up = new Mesh(new CylinderGeometry(0.085, 0.085, 0.75, 12), steel); up.position.set(-0.12, 1.12, 0);
  const elbow = new Mesh(new CylinderGeometry(0.085, 0.085, 0.65, 12), steel); elbow.rotation.z = Math.PI / 2; elbow.position.set(-0.45, 1.5, 0);
  const down = new Mesh(new CylinderGeometry(0.085, 0.085, 1.4, 12), steel); down.position.set(-0.77, 0.82, 0);
  const join = new Mesh(new SphereGeometry(0.1, 10, 8), steel); join.position.set(-0.12, 1.5, 0); const join2 = join.clone(); join2.position.set(-0.77, 1.5, 0);
  // gate valve with a red hand-wheel on the discharge, and a pressure gauge on a short stem
  const valve = new Mesh(new BoxGeometry(0.2, 0.26, 0.2), red); valve.position.set(-0.77, 1.05, 0);
  const wheel = new Mesh(new TorusGeometry(0.1, 0.014, 6, 16), red); wheel.rotation.x = Math.PI / 2; wheel.position.set(-0.77, 1.3, 0);
  const stem = new Mesh(new CylinderGeometry(0.01, 0.01, 0.2, 6), dark); stem.position.set(-0.77, 1.2, 0);
  const stalk = new Mesh(new CylinderGeometry(0.02, 0.02, 0.18, 6), dark); stalk.rotation.x = Math.PI / 2; stalk.position.set(-0.12, 1.38, 0.1);
  const gauge = new Group(); gauge.position.set(-0.12, 1.38, 0.2);
  const gb = new Mesh(new CylinderGeometry(0.075, 0.075, 0.05, 18), dark); gb.rotation.x = Math.PI / 2;
  const gf = new Mesh(new CylinderGeometry(0.062, 0.062, 0.012, 18), mat(0xf4f1e8, 0.6)); gf.rotation.x = Math.PI / 2; gf.position.z = 0.027;
  // the needle turns about its foot, so the box is lifted by half its length inside a pivot
  const needle = new Group(); needle.position.z = 0.036; needle.rotation.z = 0.8;
  const nb = new Mesh(new BoxGeometry(0.006, 0.05, 0.004), red); nb.position.y = 0.025; needle.add(nb);
  gauge.add(gb, gf, needle);
  // a short pipe run to the ground main (the main itself is drawn by the scene)
  const feed = new Mesh(new CylinderGeometry(0.085, 0.085, 0.75, 12), steel); feed.position.set(-0.77, 0.38, 0);
  // control box on a post: door, red stop, green start, and the lamp the mission lights while the pump runs
  const post = new Mesh(new BoxGeometry(0.07, 1.25, 0.07), dark); post.position.set(1.15, 0.7, 0.62);
  const box = new Mesh(new BoxGeometry(0.46, 0.62, 0.2), mat(0xaeb4ba, 0.55, 0.3)); box.position.set(1.15, 1.3, 0.62);
  const door = new Mesh(new BoxGeometry(0.4, 0.54, 0.012), mat(0xc2c8cd, 0.5, 0.3)); door.position.set(1.15, 1.3, 0.727);
  const button = new Mesh(new CylinderGeometry(0.03, 0.03, 0.03, 12), red); button.rotation.x = Math.PI / 2; button.position.set(1.06, 1.18, 0.74);
  const start = new Mesh(new CylinderGeometry(0.03, 0.03, 0.03, 12), mat(0x2e7d32, 0.5)); start.rotation.x = Math.PI / 2; start.position.set(1.24, 1.18, 0.74);
  const led = new Mesh(new SphereGeometry(0.035, 10, 8), new MeshBasicMaterial({ color: 0x6b6b6b })); led.position.set(1.15, 1.42, 0.74);
  // shade roof on four steel posts, the usual corrugated sheet
  const roof = new Mesh(new BoxGeometry(2.9, 0.06, 2.0), mat(0xa9aeb2, 0.6, 0.5)); roof.position.set(0.15, 2.45, 0.05); roof.rotation.z = 0.04;
  for (const [x, z] of [[-1.3, -0.85], [1.55, -0.85], [-1.3, 0.9], [1.55, 0.9]]) { const p = new Mesh(new BoxGeometry(0.07, 2.4, 0.07), dark); p.position.set(x, 1.25, z); g.add(p); }
  for (let i = 0; i < 14; i++) { const r = new Mesh(new BoxGeometry(0.03, 0.03, 2.0), mat(0x8e9498, 0.6, 0.5)); r.position.set(-1.25 + i * 0.22, 2.5, 0.05); g.add(r); }
  g.add(motor, cowl, tbox, volute, nose, suction, flange(-0.4, 0.45, 1.15, [Math.PI / 2, 0, 0]), up, elbow, down, join, join2, valve, wheel, stem, stalk, gauge, feed, post, box, door, button, start, led, roof);
  g.userData = { collider: [0.3, 0, 1.7] }; // x, z offset and radius for the walker
  shadow(g, !lite);
  return { g, led, button, needle };
}

/** A plain old boxy pickup (faded paint, round lamps, a chrome bumper, an open bed). Front at +x. */
export function buildTruck(lite) {
  const g = new Group();
  const paint = mat(0x4f8c86, 0.6, 0.2), cream = mat(0xe3d8bd, 0.65, 0.15), chrome = mat(0xc9ced1, 0.25, 0.9), tyre = mat(0x1d1d1d, 1), glass = mat(0x5a7585, 0.15, 0.5);
  const rust = mat(0x8a5a3a, 0.9), steel = mat(0x59606a, 0.7, 0.3);
  const chassis = new Mesh(new BoxGeometry(4.5, 0.18, 1.7), mat(0x2a2a2a, 0.9)); chassis.position.y = 0.55; g.add(chassis);
  // cab: lower body in paint, upper greenhouse in cream, a roof, glass
  const cabLow = new Mesh(new BoxGeometry(1.55, 0.75, 1.9), paint); cabLow.position.set(0.55, 1.05, 0);
  const cabTop = new Mesh(new BoxGeometry(1.3, 0.62, 1.7), cream); cabTop.position.set(0.5, 1.7, 0);
  const roofP = new Mesh(new BoxGeometry(1.4, 0.07, 1.8), cream); roofP.position.set(0.48, 2.04, 0);
  const wind = new Mesh(new BoxGeometry(0.04, 0.46, 1.5), glass); wind.position.set(1.17, 1.73, 0); wind.rotation.z = -0.18;
  const back = new Mesh(new BoxGeometry(0.04, 0.4, 1.2), glass); back.position.set(-0.17, 1.74, 0);
  const side1 = new Mesh(new BoxGeometry(0.85, 0.42, 0.03), glass), side2 = side1.clone(); side1.position.set(0.5, 1.74, 0.86); side2.position.set(0.5, 1.74, -0.86);
  // hood and grille, with round lamps and a chrome bumper
  const hood = new Mesh(new BoxGeometry(1.25, 0.34, 1.75), paint); hood.position.set(1.72, 1.0, 0);
  const grille = new Mesh(new BoxGeometry(0.06, 0.4, 1.4), chrome); grille.position.set(2.37, 0.9, 0);
  for (let i = 0; i < 4; i++) { const bar = new Mesh(new BoxGeometry(0.07, 0.025, 1.38), mat(0x3b4046, 0.6, 0.4)); bar.position.set(2.4, 0.78 + i * 0.1, 0); g.add(bar); }
  [-0.72, 0.72].forEach((z) => { const l = new Mesh(new SphereGeometry(0.15, 12, 8), mat(0xf6efd2, 0.3, 0.2)); l.scale.set(0.6, 1, 1); l.position.set(2.33, 1.08, z); g.add(l); const r = new Mesh(new TorusGeometry(0.15, 0.025, 6, 14), chrome); r.rotation.y = Math.PI / 2; r.position.set(2.36, 1.08, z); g.add(r); });
  const bumper = new Mesh(new BoxGeometry(0.14, 0.14, 1.95), chrome); bumper.position.set(2.45, 0.5, 0);
  const rbumper = new Mesh(new BoxGeometry(0.12, 0.12, 1.9), chrome); rbumper.position.set(-2.3, 0.5, 0);
  // front wings (half-cylinders over the front wheels) and the stepside bed with its own wings
  const wing = (x, z) => { const w = new Mesh(new CylinderGeometry(0.58, 0.58, 0.34, 14, 1, false, 0, Math.PI), paint); w.rotation.x = Math.PI / 2; w.rotation.z = 0; w.position.set(x, 0.62, z); return w; };
  const wings = [wing(1.62, 0.9), wing(1.62, -0.9), wing(-1.5, 0.95), wing(-1.5, -0.95)];
  const bedFloor = new Mesh(new BoxGeometry(2.3, 0.08, 1.5), mat(0x6b4f33, 0.95)); bedFloor.position.set(-1.35, 0.92, 0);
  const wallBack = new Mesh(new BoxGeometry(0.06, 0.45, 1.5), paint); wallBack.position.set(-2.5, 1.17, 0);
  const wallL = new Mesh(new BoxGeometry(2.3, 0.45, 0.06), paint), wallR = wallL.clone(); wallL.position.set(-1.35, 1.17, 0.75); wallR.position.set(-1.35, 1.17, -0.75);
  const wallF = new Mesh(new BoxGeometry(0.06, 0.6, 1.5), paint); wallF.position.set(-0.22, 1.2, 0);
  // a few real farm things in the bed: a water drum, a crate, a coil of drip tape
  const drum = new Mesh(new CylinderGeometry(0.3, 0.3, 0.7, 14), mat(0x2f5f9a, 0.6)); drum.position.set(-1.9, 1.33, 0.25);
  const crate = new Mesh(new BoxGeometry(0.6, 0.3, 0.45), mat(0x9a7b4a, 0.9)); crate.position.set(-1.1, 1.14, -0.3);
  const coil = new Mesh(new TorusGeometry(0.22, 0.1, 8, 16), mat(0x15151a, 0.8)); coil.rotation.x = Math.PI / 2; coil.position.set(-1.0, 1.1, 0.35);
  // a patch of rust and a dent of colour on the wing
  const patch = new Mesh(new BoxGeometry(0.4, 0.2, 0.01), rust); patch.position.set(0.9, 1.0, 0.96);
  // wheels: tyre, a pale hubcap, a thin whitewall ring
  const wheel = (x, z) => {
    const w = new Group(); const t = new Mesh(new CylinderGeometry(0.4, 0.4, 0.3, 18), tyre); t.rotation.x = Math.PI / 2;
    const c = new Mesh(new CylinderGeometry(0.2, 0.2, 0.32, 14), chrome); c.rotation.x = Math.PI / 2;
    const ww = new Mesh(new TorusGeometry(0.3, 0.025, 6, 20), mat(0xe8e4d8, 0.8)); ww.position.z = z > 0 ? 0.15 : -0.15;
    w.add(t, c, ww); w.position.set(x, 0.4, z); return w;
  };
  [wheel(1.62, 0.88), wheel(1.62, -0.88), wheel(-1.5, 0.88), wheel(-1.5, -0.88)].forEach((w) => g.add(w));
  g.add(cabLow, cabTop, roofP, wind, back, side1, side2, hood, grille, bumper, rbumper, ...wings, bedFloor, wallBack, wallL, wallR, wallF, drum, crate, coil, patch);
  // running board
  const step = new Mesh(new BoxGeometry(1.6, 0.05, 0.22), steel); const step2 = step.clone(); step.position.set(0.55, 0.62, 1.0); step2.position.set(0.55, 0.62, -1.0); g.add(step, step2);
  g.userData = { collider: [0, 0, 3.0] };
  shadow(g, !lite);
  return g;
}

/** A cat (a ginger tabby) sitting in the shade. Returns { g, update(t) } which sways the tail and turns the head now and then. */
export function buildCat(lite) {
  const g = new Group();
  const fur = mat(0xc98a4b, 0.95), stripe = mat(0x8c5a2c, 0.95), white = mat(0xf1e8d8, 0.95), dark = mat(0x16130f, 0.8), pink = mat(0xd89a94, 0.9);
  const body = new Mesh(new SphereGeometry(0.17, 12, 10), fur); body.scale.set(0.9, 1.05, 1.25); body.position.set(0, 0.2, -0.02); body.rotation.x = -0.35;
  const chest = new Mesh(new SphereGeometry(0.1, 10, 8), white); chest.position.set(0, 0.2, 0.12); chest.scale.set(0.9, 1.2, 0.7);
  const haunch = [-0.09, 0.09].map((x) => { const h = new Mesh(new SphereGeometry(0.085, 8, 6), fur); h.position.set(x, 0.1, -0.1); return h; });
  const paws = [-0.05, 0.05].map((x) => { const p = new Mesh(new CapsuleGeometry(0.03, 0.14, 2, 6), fur); p.position.set(x, 0.1, 0.17); return p; });
  const head = new Group(); head.position.set(0, 0.42, 0.1);
  const skull = new Mesh(new SphereGeometry(0.095, 12, 10), fur); skull.scale.set(1.05, 0.95, 0.95);
  const ears = [-0.06, 0.06].map((x) => { const e = new Mesh(new ConeGeometry(0.035, 0.07, 4), fur); e.position.set(x, 0.09, -0.01); e.rotation.z = x > 0 ? -0.2 : 0.2; return e; });
  const eyes = [-0.04, 0.04].map((x) => { const e = new Mesh(new SphereGeometry(0.014, 6, 5), dark); e.scale.set(0.8, 1.2, 0.5); e.position.set(x, 0.015, 0.085); return e; });
  const nose = new Mesh(new SphereGeometry(0.011, 6, 5), pink); nose.position.set(0, -0.02, 0.095);
  head.add(skull, ...ears, ...eyes, nose);
  // tail: a curve of small segments so it can sway
  const tailPts = [[0, 0.06, -0.2], [0.05, 0.05, -0.32], [0.14, 0.05, -0.36], [0.2, 0.09, -0.3]].map((p) => new Vector3(...p));
  const tail = new Mesh(new TubeGeometry(new CatmullRomCurve3(tailPts), 12, 0.025, 6), fur);
  const stripes = [0.2, 0.32].map((z) => { const s = new Mesh(new TorusGeometry(0.1, 0.01, 4, 10), stripe); s.rotation.x = Math.PI / 2 - 0.35; s.position.set(0, 0.2 + z * 0.1, -0.02 - z * 0.2); return s; });
  g.add(body, chest, ...haunch, ...paws, head, tail, ...stripes);
  shadow(g, false);
  let blink = 0;
  return {
    g,
    update(t) {
      tail.rotation.y = Math.sin(t * 1.4) * 0.35; tail.position.x = Math.sin(t * 1.4) * -0.02;
      head.rotation.y = Math.sin(t * 0.35) * 0.55 * (Math.sin(t * 0.17) > 0 ? 1 : 0.3);
      head.rotation.z = Math.sin(t * 0.23) * 0.06;
      blink = (t % 5.3) < 0.14 ? 0.1 : 1; eyes.forEach((e) => (e.scale.y = 1.2 * blink));
    },
  };
}

/** The sampling kit the farmer acts with in the reading step: a clear cup (with a water level that rises) and a pen-shaped
    conductivity meter with a small display. Returns { cup, water, meter, lcd } - the caller parents them and animates them. */
export function buildKit() {
  const cup = new Group(), meter = new Group();
  const glass = new Mesh(new CylinderGeometry(0.075, 0.055, 0.14, 14, 1, true), new MeshStandardMaterial({ color: 0xcfe6f2, roughness: 0.2, transparent: true, opacity: 0.55, side: DoubleSide }));
  const base = new Mesh(new CylinderGeometry(0.055, 0.055, 0.01, 14), mat(0xcfe6f2, 0.3)); base.position.y = -0.07;
  const water = new Mesh(new CylinderGeometry(0.068, 0.055, 0.12, 14), new MeshBasicMaterial({ color: 0x4aa3d8, transparent: true, opacity: 0.85 })); water.position.y = -0.005; water.scale.y = 0.01;
  cup.add(glass, base, water);
  const body = new Mesh(new CylinderGeometry(0.018, 0.018, 0.24, 10), mat(0xe9e2d0, 0.5)); body.position.y = 0.12;
  const probe = new Mesh(new CylinderGeometry(0.008, 0.008, 0.07, 8), mat(0x8a949c, 0.3, 0.7)); probe.position.y = -0.035;
  const lcd = new Mesh(new BoxGeometry(0.026, 0.04, 0.006), new MeshBasicMaterial({ color: 0x6b6b6b })); lcd.position.set(0, 0.18, 0.019);
  meter.add(body, probe, lcd);
  return { cup, water, meter, lcd };
}
