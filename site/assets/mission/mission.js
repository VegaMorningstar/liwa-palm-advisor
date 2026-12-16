/* The farmer mission (proof page): six short steps, one decision.
   0 the stakes · 1 at the pump · 2 take the reading · 3 the advice · 4 set the pump · 5 six weeks later.
   - The scene is 3D by default on a device that can carry it: it is the journey's own scene.js (same terrain, palms,
     well house and camera system) in its "mission" mode, loaded when the mission comes near the screen. The drawn
     scene (SVG) shows first, stays for Lite mode / reduced motion / no WebGL / a failed load, and is one tap away
     ("Use the drawing" / "Play in 3D"). The choice is the journey's own (`jr-mode`, kept 30 days): one switch for both.
   - Free roam (3D only, optional): "Walk around" lets the reader walk the farm: arrow keys / W A S D (Q and E turn the view),
     an on-screen pad, or tilting a phone. Every step still works with the buttons alone; walking is never required.
     "Full screen" makes the stage fill the screen with the step card floating on it.
   - Both stages answer to the same four calls: setCam, setCrowns, setRunning, setRole. Instant under reduced motion / Lite mode.
   - The advice is advise.js, which tests/test_mission_parity.py proves equal to the Python engine. This file never
     writes advice of its own: it shows what advise() returns, in the same words as the real bot.
   - The six weeks are SIMULATED and labelled so. They use the same record shape as the dashboard time series
     ({d, ndvi}), so the real data can replace them later without changing the chart.
   - Everything is real HTML controls (the drawing is decoration with one text description), so the mission can be
     played with a keyboard or a screen reader. Strings: ST.ms. Feature is self-contained in site/assets/mission/. */
import { advise, doseMinutes } from "./advise.js";

const ST = JSON.parse(document.getElementById("strings").textContent);
const S = ST.ms, J = ST.js;
const app = document.getElementById("ms-app");
if (app && S) init();

function init() {
  const html = document.documentElement;
  const root = app.closest(".ms");
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || html.classList.contains("lite");
  const fill = (t, o) => t.replace(/\{(\w+)\}/g, (_, k) => (o[k] == null ? "" : o[k]));
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "text") n.textContent = v; else if (k === "html") n.innerHTML = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach((c) => c != null && n.append(c));
    return n;
  };
  const NS = "http://www.w3.org/2000/svg";
  const TOTAL = 6, USUAL = 60;       // minutes per valve the farm usually runs
  const st = { step: 0, beat: 0, role: "worker", ec: 6.2, method: "drip", advice: null, advMin: USUAL, minutes: USUAL, sound: localStorage.getItem("ms-sound") === "1", timer: 0 };
  root.dataset.role = st.role;

  /* ---------- sound and vibration (off unless the reader turns it on) ---------- */
  let ac = null;
  function tone(f, ms, type = "sine", vol = 0.05) {
    if (!st.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.value = f; g.gain.value = vol;
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + ms / 1000);
      o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + ms / 1000);
    } catch (_) { /* no audio: fine */ }
  }
  /* Ambient wind: soft filtered noise with a slow swell. Plays only while sound is on,
     the mission is on screen and the tab is visible; it fades out otherwise. */
  /* Background music: soft and slow, made in the browser (no audio file to download). A warm pad of two chords that
     change every 8 s, and now and then a gentle plucked note from a five-note scale (D F G A C), with a soft echo.
     It follows the wind: only while sound is on, the mission is on screen and the tab is visible. */
  const mus = { timer: 0, out: null, chord: 0 };
  const SCALE = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23, 392.0];
  const CHORDS = [[146.83, 220.0, 293.66], [130.81, 196.0, 261.63], [174.61, 220.0, 293.66], [130.81, 174.61, 261.63]];
  function musicStart() {
    const now = ac.currentTime;
    const out = ac.createGain(); out.gain.value = 0.0001; out.gain.exponentialRampToValueAtTime(0.9, now + 3);
    const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1400;
    const echo = ac.createDelay(1.5), fb = ac.createGain(), wet = ac.createGain();
    echo.delayTime.value = 0.42; fb.gain.value = 0.32; wet.gain.value = 0.28;
    out.connect(lp).connect(ac.destination); out.connect(echo); echo.connect(fb).connect(echo); echo.connect(wet).connect(lp);
    mus.out = out;
    const pad = (freqs, t) => freqs.forEach((f) => [0, 1.2].forEach((det) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = "sine"; o.frequency.value = f; o.detune.value = det ? 6 : -6;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.012, t + 2.5); g.gain.setValueAtTime(0.012, t + 6); g.gain.exponentialRampToValueAtTime(0.0001, t + 9.5);
      o.connect(g).connect(out); o.start(t); o.stop(t + 9.6);
    }));
    const pluck = (f, t) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.022, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      o.connect(g).connect(out); o.start(t); o.stop(t + 2.3);
    };
    let next = now + 0.5, nextPad = now;
    const tick = () => {
      if (!mus.out) return;
      const t = ac.currentTime;
      if (t + 1 >= nextPad) { pad(CHORDS[mus.chord++ % CHORDS.length], nextPad); nextPad += 8; }
      while (next < t + 1) { if (Math.random() < 0.7) pluck(SCALE[Math.floor(Math.random() * SCALE.length)], next); next += 1.1 + Math.random() * 1.8; }
      mus.timer = setTimeout(tick, 400);
    };
    tick();
  }
  function musicStop() {
    clearTimeout(mus.timer);
    const out = mus.out; mus.out = null;
    if (!out) return;
    const now = ac.currentTime;
    out.gain.cancelScheduledValues(now); out.gain.setValueAtTime(Math.max(out.gain.value, 0.0001), now); out.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    setTimeout(() => { try { out.disconnect(); } catch (_) {} }, 12000);
  }
  const amb = { on: false, g: null, src: null };
  function ambSync() {
    const want = st.sound && seen && !document.hidden;
    if (want === amb.on) return;
    amb.on = want;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const now = ac.currentTime;
      if (want) {
        if (ac.state === "suspended") ac.resume();
        const len = ac.sampleRate * 4, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } // brown noise
        const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
        const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 420; bp.Q.value = 0.5;
        const g = ac.createGain(); g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.03, now + 1.5);
        const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.08; lg.gain.value = 0.025;
        lfo.connect(lg).connect(g.gain); lfo.start();
        src.connect(bp).connect(g).connect(ac.destination); src.start();
        amb.src = src; amb.g = g; amb.lfo = lfo;
        musicStart();
      } else if (amb.src) {
        musicStop();
        const { src, g, lfo } = amb; amb.src = null;
        g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(Math.max(g.gain.value, 0.0001), now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
        setTimeout(() => { try { src.stop(); lfo.stop(); } catch (_) {} }, 900);
      }
    } catch (_) { /* no audio: fine */ }
  }
  document.addEventListener("visibilitychange", () => ambSync());
  const buzz = (n) => { if (st.sound && navigator.vibrate) navigator.vibrate(n); };
  const sfx = {
    tick: () => { tone(660, 60, "triangle"); buzz(8); },
    send: () => { tone(520, 90); setTimeout(() => tone(780, 120), 90); buzz(15); },
    reply: () => { tone(880, 100); setTimeout(() => tone(1175, 140), 100); },
    pump: () => { tone(110, 700, "sawtooth", 0.035); buzz([30, 40, 30]); },
    good: () => { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 200), i * 130)); buzz(25); },
  };

  /* ---------- the drawing ---------- */
  const mixHex = (a, b, t) => {
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const A = p(a), B = p(b);
    return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
  };
  const GREEN = "#4F8A3A", DRY = "#C4AE55";
  let lastV = [0.62, 0.45];
  const crown = (t) => mixHex(DRY, GREEN, Math.max(0, Math.min(1, t)));
  const vigourT = (v) => (v - 0.4) / 0.24;             // vigour 0.40 → dry, 0.64 → green

  function palms(rows, x0, dx, n, jitter) {
    let out = "";
    rows.forEach(([yb, w], r) => {
      for (let i = 0; i < n; i++) {
        const x = x0 + i * dx + (r % 2 ? dx / 2 : 0) + ((i * 37 + r * 11) % 9 - 4) * jitter;
        out += `<use href="#ms-palm" x="${x.toFixed(1)}" y="${(yb - w * 1.5).toFixed(1)}" width="${w}" height="${w * 1.5}"/>`;
      }
    });
    return out;
  }
  const salt = [[60, 520, 38, 9], [140, 548, 30, 7], [215, 505, 44, 10], [290, 552, 34, 8], [350, 515, 40, 9], [420, 545, 36, 8], [110, 478, 28, 6], [260, 470, 34, 7], [395, 480, 26, 6]]
    .map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="var(--ms-salt)" opacity=".85"/>`).join("");
  const wets = [570, 650, 730, 810].map((x) => `<ellipse class="wet" cx="${x + 28}" cy="436" rx="34" ry="7"/><ellipse class="wet" cx="${x + 70}" cy="528" rx="38" ry="8"/>`).join("");
  const svgHtml = `
  <defs>
    <linearGradient id="ms-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--ms-sky1)"/><stop offset="1" stop-color="var(--ms-sky2)"/></linearGradient>
    <symbol id="ms-palm" viewBox="0 0 100 150" overflow="visible">
      <path d="M45 150 C47 112 48 82 46 50 L54 50 C52 82 53 112 55 150Z" fill="var(--ms-trunk)"/>
      <g class="ms-palm-crown">
        <path d="M50 50 C34 28 10 34 0 58 C16 44 34 44 50 50Z"/><path d="M50 50 C66 28 90 34 100 58 C84 44 66 44 50 50Z"/>
        <path d="M50 50 C36 42 14 54 10 82 C24 64 38 56 50 50Z"/><path d="M50 50 C64 42 86 54 90 82 C76 64 62 56 50 50Z"/>
        <path d="M50 50 C40 26 36 10 46 0 C54 12 55 30 50 50Z"/><path d="M50 50 C58 26 70 14 66 2 C56 12 48 30 50 50Z"/>
      </g>
      <g fill="var(--ms-dates)"><circle cx="47" cy="58" r="3.4"/><circle cx="54" cy="60" r="3.4"/><circle cx="50" cy="65" r="3.4"/></g>
    </symbol>
    <symbol id="ms-person" viewBox="0 0 40 100" overflow="visible">
      <!-- a farm worker in a long work tunic (kandura-style) and a red-and-white checked shemagh wrapped round the head -->
      <rect x="13" y="88" width="6" height="12" rx="2" fill="var(--ms-skin)"/><rect x="21" y="88" width="6" height="12" rx="2" fill="var(--ms-skin)"/>
      <path d="M9 30 C9 26 13 24 20 24 C27 24 31 26 31 30 L35 92 L5 92Z" fill="var(--ms-shirt)"/>
      <path d="M20 26 L20 46" stroke="var(--ms-tunic-seam)" stroke-width="1.2"/>
      <rect x="2" y="30" width="7" height="30" rx="3.5" fill="var(--ms-shirt)"/><rect x="31" y="30" width="7" height="30" rx="3.5" fill="var(--ms-shirt)"/>
      <circle cx="20" cy="15" r="10.5" fill="var(--ms-skin)"/>
      <path d="M8 15 C8 3 32 3 32 15 L32 13 C33 21 31 27 27 30 L25 22 L15 22 L13 30 C9 27 7 21 8 13Z" fill="url(#ms-shemagh)"/>
      <path d="M8.5 11 C13 7 27 7 31.5 11" stroke="var(--ms-shemagh-red)" stroke-width="3" fill="none" stroke-linecap="round"/>
    </symbol>
    <pattern id="ms-shemagh" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#F2ECE0"/><path d="M0 0H5M0 0V5" stroke="var(--ms-shemagh-red)" stroke-width="1.6"/></pattern>
    </symbol>
  </defs>
  <rect width="1200" height="400" fill="url(#ms-sky)"/>
  <circle cx="1010" cy="92" r="34" fill="var(--ms-sun)"/>
  <path d="M0 345 L0 205 C90 172 150 92 232 60 C300 40 332 112 420 162 C520 216 600 132 700 92 C780 62 832 122 902 172 C990 226 1100 150 1200 112 L1200 345Z" fill="var(--ms-dune-far)"/>
  <path d="M232 60 C300 40 332 112 420 162 L420 345 L300 345 C304 222 262 122 232 60Z" fill="var(--ms-dune-shade)" opacity=".55"/>
  <path d="M700 92 C780 62 832 122 902 172 L902 345 L800 345 C800 230 750 130 700 92Z" fill="var(--ms-dune-shade)" opacity=".55"/>
  <path d="M0 372 L0 292 C120 252 220 304 330 288 C450 270 520 232 640 252 C760 272 860 302 980 272 C1080 247 1150 262 1200 282 L1200 372Z" fill="var(--ms-dune-lit)"/>
  <path d="M0 392 L0 330 C150 318 300 346 480 332 C700 316 900 344 1200 322 L1200 392Z" fill="var(--ms-dune-near)"/>
  <rect y="380" width="1200" height="220" fill="var(--ms-ground)"/>
  <!-- the neighbour's block: weak palms, white salt on the ground, a dead drip line -->
  <g class="ms-theirs">
    <rect x="30" y="392" width="480" height="180" rx="14" fill="var(--ms-ground-theirs)"/>${salt}
    <line class="drip" x1="40" y1="436" x2="500" y2="436" opacity=".35"/><line class="drip" x1="40" y1="530" x2="500" y2="530" opacity=".35"/>
    <g class="ms-g-theirs" style="--crown:#C4AE55">${palms([[436, 74], [532, 92]], 52, 78, 5, 1)}</g>
  </g>
  <!-- your block: green palms, wet ground under a working drip line -->
  <g class="ms-yours">
    <rect x="540" y="392" width="360" height="180" rx="14" fill="var(--ms-ground-yours)"/>${wets}
    <line class="drip" x1="550" y1="436" x2="890" y2="436"/><line class="drip" x1="550" y1="530" x2="890" y2="530"/>
    <line class="flow" x1="550" y1="436" x2="890" y2="436"/><line class="flow" x1="550" y1="530" x2="890" y2="530"/>
    <g class="ms-g-yours" style="--crown:#4F8A3A">${palms([[436, 74], [532, 92]], 556, 82, 4, 1)}</g>
  </g>
  <!-- well house, tank, pump, pipe, pickup, person (plain, working clothes) -->
  <path d="M900 470 L926 470" stroke="var(--ms-pipe)" stroke-width="6"/><path d="M900 436 L900 470" stroke="var(--ms-pipe)" stroke-width="4"/>
  <rect x="1136" y="396" width="28" height="70" fill="#6E5A48"/><rect x="1108" y="352" width="84" height="46" fill="var(--ms-tank)"/><ellipse cx="1150" cy="398" rx="42" ry="12" fill="var(--ms-tank)"/><ellipse cx="1150" cy="352" rx="42" ry="12" fill="var(--ms-tank)"/>
  <rect x="1030" y="400" width="86" height="66" fill="var(--ms-wall)"/><rect x="1024" y="392" width="98" height="12" fill="var(--ms-roof)"/><rect x="1046" y="422" width="22" height="44" fill="var(--ms-door)"/>
  <path d="M972 482 L1030 482" stroke="var(--ms-pipe)" stroke-width="5"/>
  <g class="ms-pump"><rect x="926" y="470" width="46" height="34" rx="4" fill="#4A5560"/><circle cx="942" cy="486" r="8" fill="#E8E2D4"/><circle class="led" cx="962" cy="480" r="4"/><rect x="950" y="496" width="16" height="5" rx="2" fill="#8E2A1E"/></g>
  <g><rect x="1090" y="500" width="104" height="34" rx="6" fill="var(--ms-truck)"/><rect x="1128" y="480" width="46" height="26" rx="6" fill="var(--ms-truck)"/><rect x="1134" y="485" width="30" height="16" fill="var(--ms-sky1)" opacity=".8"/><circle cx="1114" cy="536" r="11" fill="#2A2A2A"/><circle cx="1172" cy="536" r="11" fill="#2A2A2A"/></g>
  <use href="#ms-person" x="984" y="420" width="34" height="85"/>`;
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 1200 600", preserveAspectRatio: "xMidYMid meet", class: "ms-svg", "aria-hidden": "true", focusable: "false" })) svg.setAttribute(k, v);
  svg.innerHTML = svgHtml;
  // The person stands at the pump, in front of the well house.
  const PRESETS = { all: [0, 0, 1200, 600], neighbour: [20, 270, 560, 280], yours: [500, 270, 500, 250], pump: [880, 340, 320, 160] };
  PRESETS.bucket = PRESETS.phone = PRESETS.pumppov = PRESETS.pump; // the drawing has one close view of the pump; the 3D scene has three (the drum, the phone, the timer)
  const CAMS = ["neighbour", "yours", "pump", "all"];
  // step 2 (the reading) moves its own camera: the drum while the meter is dipped, then the phone; step 3 stays on the phone, step 4 pulls back to the farmer's own look at the pump's timer
  const STEP_CAM = ["neighbour", "pump", "bucket", "phone", "pumppov", "all"];
  let cam = [...PRESETS.all], raf = 0, camName = "all";
  const apply = () => svg.setAttribute("viewBox", cam.map((v) => v.toFixed(1)).join(" "));
  function setCam(name, instant) {
    camName = name; cancelAnimationFrame(raf);
    const to = PRESETS[name];
    camBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cam === name)));
    if (gl && !walking) gl.mission.setCam(name, !!instant || reduced());
    if (instant || reduced()) { cam = [...to]; apply(); return; }
    const from = [...cam], t0 = performance.now(), D = 1200;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
      cam = from.map((v, i) => v + (to[i] - v) * e); apply();
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  const setCrowns = (yours, theirs) => {
    lastV = [yours, theirs];
    if (gl) gl.mission.setVigour(yours, theirs);
    svg.querySelector(".ms-g-yours").style.setProperty("--crown", crown(vigourT(yours)));
    svg.querySelector(".ms-g-theirs").style.setProperty("--crown", crown(vigourT(theirs)));
  };

  const setRunning = (on) => { root.classList.toggle("is-running", on); if (gl) gl.mission.setRunning(on); };
  const setRole = (r) => { st.role = r; root.dataset.role = r; if (gl) gl.mission.setRole(r); };

  /* ---------- the 3D stage: the journey's scene.js, in mission mode ---------- */
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), conn = navigator.connection || {};
  const canGL = (() => { try { const c = document.createElement("canvas"); return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"))); } catch (_) { return false; } })();
  // The same tiers as the journey (journey.js), so one device gets one answer on both.
  const lightTier = () => html.classList.contains("lite") || reduce.matches || !!conn.saveData
    || /(^|-)(2g|3g)$/.test(conn.effectiveType || "") || (navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) < 4;
  function readChoice() {
    try {
      const o = JSON.parse(localStorage.getItem("jr-mode") || "null");
      if (o && (o.m === "3d" || o.m === "img") && Date.now() - o.t < 30 * 864e5) return o.m;
    } catch (_) { /* no saved choice, or an old-format one: the journey page tidies those */ }
    return null;
  }
  let saved = readChoice(), want3d = canGL && (saved ? saved === "3d" : !lightTier());
  let gl = null, glLoading = false, near = false;
  root.dataset.tier = canGL && !lightTier() ? "high" : "light";

  function applyMode() {
    const on = !!gl && want3d;
    fig.classList.toggle("is-3d", on);
    glBox.hidden = !on;
    camHint.hidden = !on || walking;
    walkBtn.hidden = !on; homeBtn.hidden = !on; fsBtn.hidden = !on; moreBtn.hidden = !on;
    if (!on) setMore(false);
    tiltBtn.hidden = !on || !("DeviceOrientationEvent" in window) || !coarse.matches;
    if (!on && walking) stopWalk(true);
    modeBtn.hidden = !canGL;
    modeBtn.textContent = want3d ? S.to_2d : S.to_3d;
    // On a device that can carry 3D, the way back into it is a clear invitation, not a small setting.
    modeBtn.className = !want3d && root.dataset.tier === "high" ? "btn btn-primary ms-mode" : "btn-small btn-ghost ms-mode";
    // The row keeps what you use all the time (the four views, Walk around). Rare controls live under "More"; the way into 3D stays in the row.
    (on ? moreMenu : camsRow).append(modeBtn);
    if (gl) gl.setVisible(on && near);
  }
  function maybeLoad() {
    if (!want3d || !near || gl || glLoading) return;
    glLoading = true; fig.classList.add("is-loading"); fig.dataset.load = S.loading3d;
    // announced after this tick: say() is declared further down, so never call it synchronously here
    setTimeout(() => { if (glLoading) say(S.loading3d); }, 0);
    const v = new URL(import.meta.url).search;
    import(new URL("../journey/scene.js" + v, import.meta.url).href)
      .then((m) => m.mount(glBox, {
        mission: true, dataBase: ST.base + "maps/liwa/journey/", night: html.dataset.theme === "night",
        paused: reduced(), text: { usual: "", advisor: "", refer: "", m_basin: S.m_basin, m_flood: S.m_flood, m_drip: S.m_drip },
      }))
      .then((scene) => {
        fig.classList.remove("is-loading"); glLoading = false;
        if (!scene || !scene.mission) { console.warn("3D mission scene did not start (no WebGL context); the drawing stays."); want3d = false; modeBtn.hidden = true; applyMode(); return; }
        gl = scene; window.__ms = scene;
        gl.mission.setRole(st.role); gl.mission.setVigour(...lastV); gl.mission.setCam(camName, true); applyCue(false);
        gl.mission.setRunning(root.classList.contains("is-running"));
        gl.start(); applyMode();
        if (seen && st.step === 0 && !reduced()) coldOpen();
      })
      .catch((e) => { console.warn("3D mission scene did not start; the drawing stays.", e); glLoading = false; fig.classList.remove("is-loading"); want3d = false; modeBtn.hidden = true; applyMode(); });
  }
  const setMode = (on) => {
    want3d = on && canGL; saved = want3d ? "3d" : "img";
    try { localStorage.setItem("jr-mode", JSON.stringify({ m: saved, t: Date.now() })); } catch (_) { /* private mode: fine */ }
    if (want3d) maybeLoad();
    applyMode();
    say(want3d ? S.mode_3d : S.mode_2d);
  };
  window.addEventListener("themechange", (e) => gl && gl.setTheme(e.detail.night));
  new IntersectionObserver((es) => { near = es[0].isIntersecting; maybeLoad(); if (gl) gl.setVisible(want3d && near); }, { rootMargin: "100% 0px" }).observe(root);
  /* ---------- the cold open (3D only, once): three farmers, three ways to water, then your farmer's farm ---------- */
  let introDone = false, introStarted = false, seen = false, introTimers = [];
  const introTxt = el("p", { class: "ms-intro", hidden: true, role: "status", "aria-live": "polite" });
  const skipBtn = el("button", { type: "button", class: "btn-small ms-skip", hidden: true, text: S.intro_skip, onclick: () => endIntro() });
  // In-world cue: a ring at the pump where the pump is the thing (steps 2 and 5 of six). The reading (step 3) is acted by the farmer himself:
  // each beat has its own button, and the act it starts plays once. None of it during the cold open, or while you walk the farm yourself.
  function applyCue(fresh) {
    if (!gl) return;
    const n = st.step, calm = introDone && !walking;
    gl.mission.setCue(!calm ? "" : n === 1 || n === 4 ? "pump" : "");
    if (fresh) actTxt.hidden = true;
  }
  // the farmer's pose for where the reader is: meter up after the dip, phone up from the pick-up to the advice, hands down otherwise
  function poseName() { return st.step === 2 ? (st.beat === 1 ? "meter" : st.beat >= 2 ? "phone" : "rest") : st.step === 3 ? "phone" : "rest"; }
  function syncPose() { if (gl && !walking) { gl.mission.setMeter(st.ec.toFixed(1)); gl.mission.pose(poseName()); syncScreen(); } }
  function endIntro() {
    introTimers.forEach(clearTimeout); introTimers = []; introDone = true;
    introTxt.hidden = true; skipBtn.hidden = true;
    if (gl) { gl.mission.setLabels(false); }
    setCam(STEP_CAM[st.step] || "neighbour", false);
    if (gl) applyCue(true);
  }
  function coldOpen() {
    if (!gl || introDone || introStarted) return;
    introStarted = true;
    const beats = [["all", S.intro_all, 3200], ["basin", S.intro_basin, 3000], ["flood", S.intro_flood, 3000], ["pump", S.intro_you, 3200]];
    introDone = false; gl.mission.setLabels(true); skipBtn.hidden = false; introTxt.hidden = false;
    let t = 0;
    beats.forEach(([cam, txt, ms], i) => {
      introTimers.push(setTimeout(() => { if (!gl) return; gl.mission.setCam(cam, i === 0); introTxt.textContent = txt; }, t));
      t += ms;
    });
    introTimers.push(setTimeout(endIntro, t));
  }

  // it plays when the reader is actually looking at the picture, not while it loads below the fold

  /* ---------- free roam (3D only) ---------- */
  let walking = false, loop = 0, tiltOn = false;
  const keys = new Set(), padK = new Set(), tilt = { x: 0, y: 0 };
  const KEYMAP = { ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down", ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", q: "q", Q: "q", e: "e", E: "e" };
  const coarse = matchMedia("(pointer: coarse)");
  const NEAR = { pump: "near_pump", yours: "near_yours", neighbour: "near_neighbour", crops: "near_crops", house: "near_house" };
  let nearNow = "";
  function updateHint() {
    camHint.hidden = walking || !fig.classList.contains("is-3d"); // the two hints share one spot on the picture
    if (!walking) { walkHint.hidden = true; return; }
    const parts = [nearNow ? S[NEAR[nearNow]] : ""];
    if (st.step === 4) parts.push(nearNow === "pump" ? S.at_pump_set : S.walk_to_pump);
    walkHint.textContent = parts.filter(Boolean).join(" ");
    walkHint.hidden = !walkHint.textContent;
  }
  function inputLoop() {
    if (!walking || !gl) return;
    const k = (n) => (keys.has(n) || padK.has(n) ? 1 : 0);
    let x = k("right") - k("left") + (tiltOn ? tilt.x : 0), y = k("up") - k("down") + (tiltOn ? tilt.y : 0);
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    gl.mission.setMove(x, y);
    const turn = (keys.has("e") ? 1 : 0) - (keys.has("q") ? 1 : 0);
    if (turn) gl.orbitBy(turn * 0.035);
    loop = requestAnimationFrame(inputLoop);
  }
  function onKey(e) {
    if (e.key === "Escape") { if (walking) { e.preventDefault(); stopWalk(); } else if (root.classList.contains("ms-full") && !document.fullscreenElement) setFull(false); return; }
    if (!walking || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    const k = KEYMAP[e.key]; if (!k) return;
    e.preventDefault();
    if (e.type === "keydown") keys.add(k); else keys.delete(k);
  }
  function startWalk() {
    if (!gl || walking) return;
    if (!introDone) endIntro();
    walking = true; walkBtn.setAttribute("aria-pressed", "true"); walkBtn.textContent = S.walk_off;
    pad.hidden = false; gl.mission.act(""); actTxt.hidden = true; gl.mission.setWalk(true); gl.mission.onNear((n) => { nearNow = n; updateHint(); });
    gl.resetOrbit();
    document.addEventListener("keydown", onKey); document.addEventListener("keyup", onKey);
    cancelAnimationFrame(loop); loop = requestAnimationFrame(inputLoop);
    updateHint(); say(coarse.matches ? S.walk_help_touch : S.walk_help);
    walkHint.hidden = false; if (!walkHint.textContent) walkHint.textContent = coarse.matches ? S.walk_help_touch : S.walk_help;
    camBtns.forEach((b) => b.setAttribute("aria-pressed", "false"));
  }
  function stopWalk(quiet) {
    if (!walking) return;
    walking = false; keys.clear(); padK.clear(); cancelAnimationFrame(loop);
    walkBtn.setAttribute("aria-pressed", "false"); walkBtn.textContent = S.walk_on; pad.hidden = true;
    document.removeEventListener("keydown", onKey); document.removeEventListener("keyup", onKey);
    if (gl) { gl.mission.setMove(0, 0); gl.mission.setWalk(false); gl.resetOrbit(); setCam(camName, true); }
    nearNow = ""; updateHint(); applyCue(false); syncPose(); if (!quiet) say(S.walk_stopped);
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !walking && root.classList.contains("ms-full") && !document.fullscreenElement) setFull(false); });
  // tilt to steer (phones). iOS asks for permission on a tap.
  function onTilt(e) {
    if (e.gamma == null || e.beta == null) return;
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : v);
    tilt.x = dz(Math.max(-1, Math.min(1, e.gamma / 28)));
    tilt.y = dz(Math.max(-1, Math.min(1, (52 - e.beta) / 28)));
  }
  async function toggleTilt() {
    if (tiltOn) { tiltOn = false; window.removeEventListener("deviceorientation", onTilt); tilt.x = tilt.y = 0; }
    else {
      try {
        if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function" && (await DeviceOrientationEvent.requestPermission()) !== "granted") return;
      } catch (_) { return; }
      tiltOn = true; window.addEventListener("deviceorientation", onTilt);
      if (!walking) startWalk();
    }
    tiltBtn.setAttribute("aria-pressed", String(tiltOn)); tiltBtn.textContent = tiltOn ? S.tilt_on : S.tilt_off;
  }
  // full screen: the whole mission (stage plus step card) fills the screen; the card floats over the picture
  function setFull(on) {
    root.classList.toggle("ms-full", on); html.classList.toggle("ms-lock", on);
    fsBtn.setAttribute("aria-pressed", String(on)); fsBtn.textContent = on ? "\u2715" : "\u26F6";
    fsBtn.setAttribute("aria-label", on ? S.full_off : S.full_on); fsBtn.title = on ? S.full_off : S.full_on;
    if (!on) root.classList.remove("ms-card-min");
    if (on && root.requestFullscreen) root.requestFullscreen().catch(() => {}); // the class is the fallback (iPhone has no element full screen)
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (gl) setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  }
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && root.classList.contains("ms-full")) setFull(false); });

  /* ---------- layout ---------- */
  const goalT = el("span"), stepsOl = el("ol", { class: "ms-steps", "aria-label": S.steps.join(", ") });
  S.steps.forEach((n, i) => stepsOl.append(el("li", { text: String(i + 1), title: n })));
  const soundBtn = el("button", { type: "button", class: "btn-small btn-ghost ms-sound", "aria-pressed": String(st.sound) });
  const setSoundLabel = () => { soundBtn.textContent = st.sound ? S.sound_on : S.sound_off; soundBtn.setAttribute("aria-pressed", String(st.sound)); };
  soundBtn.addEventListener("click", () => { st.sound = !st.sound; localStorage.setItem("ms-sound", st.sound ? "1" : "0"); setSoundLabel(); sfx.tick(); ambSync(); });
  setSoundLabel();
  const camBtns = CAMS.map((c) => el("button", { type: "button", class: "btn-small btn-ghost", "data-cam": c, "aria-pressed": "false", text: S["cam_" + c], onclick: () => { if (!introDone) endIntro(); if (walking) stopWalk(true); setCam(c); } }));
  const glBox = el("div", { class: "ms-gl", hidden: true });
  const modeBtn = el("button", { type: "button", class: "btn-small btn-ghost ms-mode", hidden: true, onclick: () => setMode(!want3d) });
  const camHint = el("small", { class: "ms-hint", hidden: true, text: S.drag_hint });
  const walkBtn = el("button", { type: "button", class: "btn-small btn-ghost ms-walk", hidden: true, "aria-pressed": "false", text: S.walk_on, onclick: () => (walking ? stopWalk() : startWalk()) });
  const homeBtn = el("button", { type: "button", class: "btn-small btn-ghost ms-home", hidden: true, text: S.go_pump, onclick: () => { gl && gl.mission.goHome(); setCam("pump", true); } });
  const tiltBtn = el("button", { type: "button", class: "btn-small btn-ghost ms-tilt", hidden: true, "aria-pressed": "false", text: S.tilt_off, onclick: () => toggleTilt() });
  // Full screen is a small icon button on the picture itself (its name is the aria-label), not another word in the row.
  const fsBtn = el("button", { type: "button", class: "ms-fs", hidden: true, "aria-pressed": "false", "aria-label": S.full_on, title: S.full_on, text: "\u26F6", onclick: () => setFull(!root.classList.contains("ms-full")) });
  const moreMenu = el("div", { class: "ms-more", id: "ms-more", hidden: true, role: "group", "aria-label": S.more });
  const moreBtn = el("button", { type: "button", class: "btn-small btn-ghost ms-morebtn", hidden: true, "aria-expanded": "false", "aria-controls": "ms-more", text: S.more, onclick: () => setMore(moreMenu.hidden) });
  const setMore = (on) => { moreMenu.hidden = !on; moreBtn.setAttribute("aria-expanded", String(on)); };
  const actTxt = el("p", { class: "ms-intro ms-act", hidden: true, role: "status", "aria-live": "polite" });
  const cardToggle = el("button", { type: "button", class: "btn-small btn-ghost ms-cardtoggle", "aria-expanded": "true", text: S.card_hide, onclick: () => {
    const min = root.classList.toggle("ms-card-min"); cardToggle.setAttribute("aria-expanded", String(!min)); cardToggle.textContent = min ? S.card_show : S.card_hide; } });
  const walkHint = el("p", { class: "ms-walkhint", hidden: true, role: "status", "aria-live": "polite" });
  const padBtn = (cls, label, glyph, k) => el("button", { type: "button", class: "ms-pad-" + cls, "aria-label": label, text: glyph, "data-k": k });
  const pad = el("div", { class: "ms-pad", role: "group", "aria-label": S.pad_label, hidden: true },
    padBtn("u", S.pad_up, "▲", "up"), padBtn("l", S.pad_left, "◀", "left"), padBtn("r", S.pad_right, "▶", "right"), padBtn("d", S.pad_down, "▼", "down"));
  glBox.append(pad, introTxt, actTxt, skipBtn, fsBtn, camHint, walkHint);
  for (const b of [fsBtn]) b.addEventListener("pointerdown", (e) => e.stopPropagation()); // a press on the button must not start a drag of the view
  // the on-screen pad (also works with a mouse)
  function wirePad() {
    pad.addEventListener("pointerdown", (e) => { const b = e.target.closest("button"); if (!b) return; e.preventDefault(); b.setPointerCapture(e.pointerId); padK.add(b.dataset.k); b.classList.add("on"); });
    const padUp = (e) => { const b = e.target.closest && e.target.closest("button"); if (b) { padK.delete(b.dataset.k); b.classList.remove("on"); } };
    pad.addEventListener("pointerup", padUp); pad.addEventListener("pointercancel", padUp); pad.addEventListener("lostpointercapture", padUp);
    pad.addEventListener("pointerdown", (e) => e.stopPropagation());
  }
  wirePad();
  const fig = el("figure", { class: "ms-stage", role: "img", "aria-label": S.scene_alt }, svg, glBox);
  const card = el("div", { class: "ms-card", tabindex: "-1" });
  const cardWrap = el("div", { class: "ms-cardwrap" }, cardToggle, card);
  moreMenu.append(homeBtn, tiltBtn);
  const camsRow = el("div", { class: "ms-cams", role: "group", "aria-label": S.cam_label }, el("span", { class: "lbl", "aria-hidden": "true", text: S.cam_label }), ...camBtns, walkBtn, moreBtn, moreMenu);
  const live = el("p", { class: "sr-only", role: "status", "aria-live": "polite" });
  app.append(
    el("div", { class: "ms-hud" }, el("p", { class: "ms-goal" }, el("b", { text: S.goal }), goalT), stepsOl, soundBtn),
    el("div", { class: "ms-grid" },
      el("div", { class: "ms-stage-wrap" }, fig, camsRow),
      cardWrap),
    live);

  // Turn the view by dragging (the four buttons below are the keyboard way to look around).
  let drag = null;
  glBox.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY }; glBox.setPointerCapture(e.pointerId); });
  glBox.addEventListener("pointermove", (e) => { if (!drag || !gl) return; gl.orbitBy(-(e.clientX - drag.x) * 0.006, (e.clientY - drag.y) * 0.004); drag = { x: e.clientX, y: e.clientY }; });
  const endDrag = () => { drag = null; };
  glBox.addEventListener("pointerup", endDrag); glBox.addEventListener("pointercancel", endDrag);

  const say = (t) => { live.textContent = ""; setTimeout(() => { live.textContent = t; }, 30); };
  const nf = (v, d = 2) => v.toFixed(d);
  const bandOf = (a) => J.bands[a.band];
  function actText(a) {
    let t = J.act[a.code];
    if (a.code === "LEACH") t = fill(t, { pct: a.pct }) + (a.capped ? " " + J.act.capped : "");
    return t;
  }

  /* ---------- steps ---------- */
  let phone = null;            // the phone persists across steps 2 and 3
  function go(n, opts = {}) {
    clearInterval(st.timer); clearInterval(st.tick);
    if (gl) gl.mission.act("");
    st.step = n; root.dataset.step = n;
    setRunning(false);
    [...stepsOl.children].forEach((li, i) => { li.classList.toggle("done", i < n); if (i === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
    goalT.textContent = S.goals[n];
    card.replaceChildren();
    if (n === 4 && gl && !walking && gl.mission.state().pose === "phone" && !reduced()) gl.mission.act("lower");   // the phone goes back in the pocket as the camera pulls back
    if (n !== 4) { st.beat = n === 3 ? 4 : 0; }
    [stakes, pump, reading, advice, setPump, outcome][n]();
    if (n !== 4) syncPose(); else if (gl && !walking && !gl.mission.state().act) gl.mission.pose("rest");
    updateHint();
    if (!introDone && n > 0 && gl) endIntro();
    applyCue(true);
    setCam(STEP_CAM[n], opts.instant);
    if (!opts.silent) {
      const h = card.querySelector("h3"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
      say(fill(S.step_n, { n: n + 1, t: TOTAL, name: S.steps[n] }));
    }
  }
  const nextBtn = (txt, fn, cls = "btn btn-primary") => el("button", { type: "button", class: cls, text: txt, onclick: fn });

  function stakes() {
    setCrowns(0.62, 0.45);
    card.append(
      el("h3", { text: S.hook_t }), el("p", { text: S.hook_p }), el("p", { class: "ms-src", text: S.hook_src }),
      el("fieldset", { class: "ms-role" }, el("legend", { class: "lbl", text: S.role_label }),
        ...["worker", "owner"].map((r) => el("label", {}, el("input", { type: "radio", name: "ms-role", value: r, checked: st.role === r, onchange: () => setRole(r) }), S["role_" + r]))),
      nextBtn(S.hook_go, () => { sfx.tick(); go(1); }));
  }
  function pump() {
    setCrowns(0.62, 0.45);
    card.append(el("h3", { text: S.pump_t }), el("p", { text: S["pump_" + st.role] }), nextBtn(S.pump_go, () => { sfx.tick(); go(2); }));
  }

  /* ---------- the phone: a phone-shaped screen that always fits (no scrolling inside it), the same four moments as the one the farmer holds ---------- */
  // msgs is what the chat shows; the 3D phone in the farmer's hand draws the same thing (syncScreen).
  let msgs = [], draft = "", typingNow = false;
  const phoneMode = () => (!phone ? "off" : st.beat >= 3 ? "chat" : st.beat === 2 ? "home" : "off");
  function syncScreen() {
    if (!gl) return;
    const mode = phoneMode();
    gl.mission.setPhone({ mode, msgs, typing: typingNow, draft });
  }
  function buildPhone() {
    msgs = [{ me: false, text: S.ph_ask }]; draft = ""; typingNow = false;
    const chat = el("div", { class: "ms-ph-chat", role: "log", "aria-live": "polite" });
    const paint = () => {
      chat.replaceChildren(...msgs.slice(-4).map((m) => el("div", { class: "msg " + (m.me ? "me" : "bot"), dir: m.me ? "ltr" : null, text: m.text })));
      if (typingNow) chat.append(el("div", { class: "msg bot", text: "…" }));
    };
    paint();
    const err = el("p", { class: "ms-ph-err", role: "alert", hidden: true, text: S.num_err });
    const num = el("input", { id: "ms-ec", class: "ms-ph-in", type: "text", inputmode: "decimal", autocomplete: "off", dir: "ltr", placeholder: S.num_ph, "aria-label": S.meter, maxlength: "5" });
    num.addEventListener("input", () => { draft = num.value; err.hidden = true; syncScreen(); });
    const sendBtn = el("button", { type: "submit", class: "ms-ph-send", "aria-label": S.send }, (() => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = '<path d="M3 20 L21 12 L3 4 L5 11 L14 12 L5 13Z" fill="currentColor"/>'; return s; })());
    const meth = el("fieldset", { class: "ms-ph-meth" }, el("legend", { text: S.method }),
      ...["drip", "bubbler", "basin", "flood"].map((m) => el("label", {}, el("input", { type: "radio", name: "ms-method", value: m, checked: st.method === m, onchange: () => { st.method = m; } }), el("span", { text: S["m_" + m] }))));
    const form = el("form", { class: "ms-ph-form", autocomplete: "off", novalidate: true }, meth, err, el("div", { class: "ms-ph-row" }, num, sendBtn));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = parseFloat(String(num.value).replace(",", "."));
      if (!isFinite(v) || v < 0.1 || v > 20) { err.hidden = false; num.focus(); sfx.tick(); return; }
      st.ec = Math.round(v * 10) / 10; send();
    });
    const wa = el("button", { type: "button", class: "ms-ph-wa", onclick: () => { if (st.step === 2 && st.beat === 2) openWa(); } },
      (() => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 48 48"); s.setAttribute("aria-hidden", "true"); s.innerHTML = '<rect width="48" height="48" rx="12" fill="#25B865"/><path d="M24 11a13 13 0 0 0-11 19.6L11 38l7.6-2A13 13 0 1 0 24 11Z" fill="none" stroke="#fff" stroke-width="3"/><path d="M19 18c0 6 5 11 11 11l2-3-4-2-2 1.5a9 9 0 0 1-3.5-3.5L24 20l-2-4Z" fill="#fff"/>'; return s; })(),
      el("span", { text: S.wa_name }));
    const dim = (n) => el("span", { class: "ms-ph-app", "aria-hidden": "true", style: `--c:${["#C0504D", "#E0A030", "#4A7FB5", "#8A63B5", "#5AA0A0", "#C07A4A", "#6A6F78"][n]}` });
    const home = el("div", { class: "ms-ph-home" }, el("div", { class: "ms-ph-time", "aria-hidden": "true", text: "9:41" }),
      el("div", { class: "ms-ph-apps" }, wa, ...[0, 1, 2, 3, 4, 5, 6].map(dim)));
    const head = el("div", { class: "ms-ph-head" }, el("div", { class: "avatar", "aria-hidden": "true" }, (() => { const s = document.createElementNS(NS, "svg"); s.innerHTML = '<use href="#palm"/>'; return s; })()),
      el("div", {}, el("b", { text: S.ph_name }), el("small", { text: S.ph_status })));
    const chatView = el("div", { class: "ms-ph-chatview" }, head, chat, form);
    const screen = el("div", { class: "ms-ph-s", "data-mode": "off" }, home, chatView);
    const box = el("div", { class: "ms-ph", role: "region", "aria-label": S.ph_aria, hidden: true }, el("span", { class: "ms-ph-notch", "aria-hidden": "true" }), screen);
    const api = {
      box, chat, form, num, wa, paint,
      show(mode) { box.hidden = mode === "off"; screen.dataset.mode = mode; home.hidden = mode !== "home"; chatView.hidden = mode !== "chat"; },
    };
    return api;
  }

  /* ---------- step 3: the reading, in four beats, each its own button ---------- */
  // 0 take the reading (the meter goes into the drum) - 1 pick up the phone - 2 open WhatsApp - 3 type the number and send it
  function openWa() {
    if (st.step !== 2 || st.beat !== 2) return;
    st.beat = 3; sfx.tick(); phone.show("chat"); syncScreen(); renderBeat();
    say(S.b4_p); setTimeout(() => phone.num.focus({ preventScroll: true }), 50);
  }
  function renderBeat() {
    const names = [S.b1_btn, S.b2_btn, S.b3_btn, S.b4_name];
    beatList.replaceChildren(...names.map((n, i) => { const li = el("li", { text: n }); li.classList.toggle("done", i < st.beat); if (i === st.beat) li.setAttribute("aria-current", "step"); return li; }));
    beatList.setAttribute("aria-label", fill(S.beat_n, { n: Math.min(st.beat + 1, 4), t: 4 }));
    const b = st.beat;
    const act = (txt, fn) => el("button", { type: "button", class: "btn btn-primary", text: txt, onclick: fn });
    const kids = [];
    if (b === 0) kids.push(el("p", { text: S.b1_p }), act(S.b1_btn, doDip));
    else if (b === 1) kids.push(el("p", { class: "ms-read" }, el("output", { class: "ms-lcd", dir: "ltr", html: `${st.ec.toFixed(1)}<small>mS/cm</small>` })), el("p", { text: fill(S.b1_done, { ec: st.ec.toFixed(1) }) }), act(S.b2_btn, doPick));
    else if (b === 2) kids.push(el("p", { text: S.b3_p }), act(S.b3_btn, openWa));
    else kids.push(el("p", { class: "ms-read" }, el("output", { class: "ms-lcd", dir: "ltr", html: `${st.ec.toFixed(1)}<small>mS/cm</small>` })), el("p", { text: fill(S.b4_p, { ec: st.ec.toFixed(1) }) }));
    beatBox.replaceChildren(...kids);
  }
  // an act in the scene, then the next beat; with no 3D (or reduced motion) the beat just moves on
  function playAct(kind, text, next) {
    const btn = beatBox.querySelector("button"); if (btn) { btn.disabled = true; btn.textContent = S.working; }
    const done = () => { if (st.step !== 2) return; actTxt.hidden = true; next(); };
    if (!gl || walking || reduced()) { next(); return; }
    actTxt.hidden = false; actTxt.textContent = text; say(text);
    gl.mission.setMeter(st.ec.toFixed(1));
    gl.mission.act(kind, done);
  }
  function doDip() { sfx.tick(); setCam("bucket", false); playAct("dip", S.act_dip, () => { st.beat = 1; renderBeat(); say(fill(S.b1_done, { ec: st.ec.toFixed(1) })); if (gl) gl.mission.pose("meter"); }); }
  function doPick() { sfx.tick(); playAct("pickup", S.act_pick, () => { st.beat = 2; phone.show("home"); renderBeat(); setCam("phone", false); syncPose(); say(S.b3_p); }); }
  let beatList, beatBox;
  function reading() {
    setCrowns(0.62, 0.45);
    phone = buildPhone();
    st.beat = 0;
    beatList = el("ol", { class: "ms-beats" }); beatBox = el("div", { class: "ms-beatbox", "aria-live": "polite" });
    card.append(el("h3", { text: S.read_t }), beatList, beatBox, phone.box);
    renderBeat(); phone.show("off");
  }

  function send() {
    const { form } = phone;
    const a = advise(st.ec, st.method, false);
    st.advice = a; st.advMin = doseMinutes(USUAL, a.pct);
    sfx.send();
    msgs.push({ me: true, text: fill(S.you_sent, { ec: st.ec.toFixed(1) }) }); typingNow = true; draft = "";
    form.hidden = true; phone.paint(); syncScreen();
    setTimeout(() => {
      typingNow = false;
      const b = bandOf(a);
      // One short answer in the chat: the band, and the number that matters. The fuller advice (the rule's own words) sits under "Why?".
      const dose = a.code === "LEACH" || a.code === "STEADY";
      const lines = dose ? [fill(S.band_line, { n: a.band, name: b.name, loss: b.loss }), fill(S.dose_short, { min: st.advMin, usual: USUAL })] : [fill(S.band_line, { n: a.band, name: b.name, loss: b.loss }), actText(a)];
      msgs.push({ me: false, text: lines.join("\n") });
      phone.paint(); syncScreen();
      sfx.reply();
      go(3, { keep: true });
      say(fill(S.live_sent, { ec: st.ec.toFixed(1) }) + " " + lines.join(" "));
    }, reduced() ? 0 : 900);
  }

  function advice() {
    setCrowns(0.62, 0.45);
    const a = st.advice;
    const kids = [el("h3", { text: S.advice_t }), phone.box];
    phone.form.hidden = true; phone.show("chat"); phone.paint(); syncScreen();
    if (a.code === "REFER") {
      kids.push(el("h4", { text: S.refer_t }), el("p", { text: S.refer_p }), nextBtn(S.again, restart, "btn btn-ghost"));
    } else {
      kids.push(el("details", { class: "xp" }, el("summary", { text: S.why }), el("p", { text: actText(a) })), el("p", { class: "ms-note", text: S.engine_note }), nextBtn(S.set_go, () => { sfx.tick(); st.minutes = USUAL; go(4); }));
    }
    card.append(...kids);
    phone.chat.scrollTop = phone.chat.scrollHeight;
  }

  function setPump() {
    setCrowns(0.62, 0.45);
    const out = el("output", { dir: "ltr", id: "ms-min", "aria-live": "off", text: String(st.minutes) });
    const showT = (m, mode) => { if (gl) gl.mission.setTimer(m, mode); };
    const adj = (d) => { st.minutes = Math.min(120, Math.max(20, st.minutes + d)); out.textContent = st.minutes; showT(st.minutes, "set"); sfx.tick(); };
    showT(st.minutes, "set");
    card.append(
      el("h3", { text: S.set_t }),
      el("p", { text: fill(S.set_p, { adv: st.advMin, usual: USUAL }) }),
      el("div", { class: "lbl", id: "ms-min-l", text: S.mins }),
      el("div", { class: "ms-pump", role: "group", "aria-labelledby": "ms-min-l" },
        el("button", { type: "button", "aria-label": S.mins_less, text: "−", onclick: () => adj(-5) }), out,
        el("button", { type: "button", "aria-label": S.mins_more, text: "+", onclick: () => adj(5) })),
      // Hold on the pump while it runs (the water-flow stream is already built) before the six weeks begin.
      nextBtn(S.start, (ev) => {
        sfx.pump();
        const b = ev.currentTarget; b.disabled = true; b.textContent = S.pump_running;
        setRunning(true); say(S.pump_running);
        // the timer on the pump counts the minutes down at demo speed while the pump runs, then the six weeks begin
        const T = reduced() ? 700 : 4200, t0 = performance.now(), mins = st.minutes;
        clearInterval(st.tick); showT(mins, "run");
        st.tick = setInterval(() => showT(mins * Math.max(0, 1 - (performance.now() - t0) / T), "run"), 120);
        st.timer = setTimeout(() => { clearInterval(st.tick); showT(0, "done"); go(5); }, T);
      }));
  }

  /* ---------- the six simulated weeks ---------- */
  function simulate() {
    const adv = st.advMin, m = st.minutes, a = st.advice;
    let slope, kind;
    if (Math.abs(m - adv) <= 5) { kind = a.code === "STEADY" ? "steady" : "good"; slope = a.code === "STEADY" ? 0.002 : 0.008; }
    else if (m < adv) { kind = "low"; slope = -(0.006 + 0.05 * ((adv - m) / adv)); }
    else { kind = "high"; slope = 0.008; }
    const start = 0.58, nStart = 0.56, nSlope = -0.027;
    const today = new Date();
    const rows = Array.from({ length: 7 }, (_, w) => {
      const d = new Date(today.getTime() + w * 7 * 864e5).toISOString().slice(0, 10);
      return { d, w, yours: +(start + slope * w).toFixed(3), theirs: +(nStart + nSlope * w).toFixed(3) };
    });
    return { rows, kind, extra: Math.round(((m - adv) / adv) * 100 / 5) * 5 };
  }
  const trend = (a, b) => (b - a > 0.012 ? S.dir_up : b - a < -0.012 ? S.dir_down : S.dir_hold);

  function chartSvg(rows, upTo) {
    const W = 420, H = 210, L = 38, R = 96, T = 14, B = 34, lo = 0.35, hi = 0.7;
    const x = (w) => L + ((W - L - R) * w) / 6, y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const line = (k, cls) => `<polyline class="${cls}" points="${rows.slice(0, upTo + 1).map((r) => x(r.w).toFixed(1) + "," + y(r[k]).toFixed(1)).join(" ")}"/>`;
    let g = "";
    [0.4, 0.5, 0.6, 0.7].forEach((v) => { g += `<line class="g" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" dir="ltr">${v.toFixed(1)}</text>`; });
    [0, 2, 4, 6].forEach((w) => { g += `<text x="${x(w)}" y="${H - 12}" text-anchor="middle">${fill(S.week, { n: w })}</text>`; });
    const last = rows[upTo], first = rows[0];
    const ends = `<circle cx="${x(last.w)}" cy="${y(last.yours)}" r="5" fill="var(--palm)"/><rect x="${x(last.w) - 5}" y="${y(last.theirs) - 5}" width="10" height="10" fill="var(--sadu-red)"/>
      <text class="yo-t" x="${x(last.w) + 10}" y="${y(last.yours) + 4}">${last.yours.toFixed(2)}</text><text class="th-t" x="${x(last.w) + 10}" y="${y(last.theirs) + 4}">${last.theirs.toFixed(2)}</text>`;
    return { first, last, inner: g + line("yours", "yo") + line("theirs", "th") + ends, W, H };
  }

  function outcome() {
    const sim = simulate();
    const { rows } = sim;
    const chartBox = el("div"), msg = el("p", { class: "ms-msg-out" });
    const table = el("table", { class: "ms-table" },
      el("thead", {}, el("tr", {}, el("th", { scope: "col", text: S.th_week }), el("th", { scope: "col", text: S.yours }), el("th", { scope: "col", text: S.theirs }))),
      el("tbody", {}, ...rows.map((r) => el("tr", {}, el("th", { scope: "row", text: String(r.w) }), el("td", { dir: "ltr", text: r.yours.toFixed(2) }), el("td", { dir: "ltr", text: r.theirs.toFixed(2) })))));
    const doneBox = el("div", { hidden: true });
    const text = { good: S.out_good, steady: S.out_steady, low: S.out_low, high: fill(S.out_high, { x: Math.max(5, sim.extra) }) }[sim.kind];
    // Result card: the reading, the advice, what you did, and the FAO number it all rests on.
    const verdict = { good: S.res_good, steady: S.res_good, low: S.res_low, high: S.res_high }[sim.kind];
    const resCard = el("section", { class: "ms-result ms-res-" + sim.kind, "aria-label": S.res_t },
      el("h4", { text: S.res_t }),
      el("dl", {},
        el("div", {}, el("dt", { text: S.res_read }), el("dd", { dir: "ltr", text: st.ec.toFixed(1) + " mS/cm" })),
        el("div", {}, el("dt", { text: S.res_adv }), el("dd", { text: fill(S.res_min, { n: st.advMin }) })),
        el("div", {}, el("dt", { text: S.res_you }), el("dd", { text: fill(S.res_min, { n: st.minutes }) })),
        el("div", { class: "ms-res-v" }, el("dt", { text: S.res_out }), el("dd", { text: verdict }))),
      el("p", { class: "ms-res-fao", text: S.res_fao }));
    doneBox.append(
      resCard,
      el("p", { text }),
      el("details", { class: "xp" }, el("summary", { text: S.table_sum }), table),
      el("p", { class: "ms-note" }, el("span", { class: "ms-sim", text: S.sim_tag }), " ", S.sim_note),
      el("p", { class: "ms-note", text: S.replay_note }),
      el("div", { class: "ms-links" },
        nextBtn(S.again, restart, "btn btn-ghost"),
        nextBtn(S.replay, () => go(5), "btn btn-ghost"),
        el("a", { class: "more-link", href: ST.root + "use/#check", text: S.link_tool }),
        el("a", { class: "more-link", href: ST.root + "dashboard/", text: S.link_dash })));
    card.append(el("h3", { text: S.run_t }), el("p", { text: S.run_p }), el("h4", { text: S.chart_t }), chartBox,
      el("ul", { class: "ms-legend" }, el("li", {}, el("i"), S.yours), el("li", { class: "t" }, el("i"), S.theirs)), msg, doneBox);
    function draw(upTo) {
      const c = chartSvg(rows, upTo);
      chartBox.innerHTML = `<svg class="ms-chart" viewBox="0 0 ${c.W} ${c.H}" role="img" aria-label="${fill(S.chart_alt, { a: rows[0].yours.toFixed(2), b: rows[6].yours.toFixed(2), c: rows[0].theirs.toFixed(2), d: rows[6].theirs.toFixed(2) })}">${c.inner}</svg>`;
      setCrowns(rows[upTo].yours + 0.04, rows[upTo].theirs + 0.04);
    }
    const finish = () => {
      draw(6); doneBox.hidden = false; setRunning(false);
      msg.textContent = fill(S.live_out, { a: `${rows[6].yours.toFixed(2)} (${trend(rows[0].yours, rows[6].yours)})`, b: `${rows[6].theirs.toFixed(2)} (${trend(rows[0].theirs, rows[6].theirs)})` });
      msg.className = "sr-only"; say(msg.textContent);
      if (sim.kind === "good" || sim.kind === "steady") sfx.good();
    };
    draw(0);
    if (reduced()) { finish(); return; }
    setRunning(true);
    let w = 0;
    st.timer = setInterval(() => { w++; draw(w); if (w >= 6) { clearInterval(st.timer); setTimeout(finish, 700); } }, 750);
  }

  function restart() { phone = null; st.advice = null; st.minutes = USUAL; go(2); }

  new IntersectionObserver((es) => { seen = es[0].isIntersecting; ambSync(); if (seen && gl && st.step === 0 && !reduced()) coldOpen(); }, { threshold: 0.6 }).observe(fig);

  // Phones held upright: when the mission comes into view, suggest turning the phone sideways (a bigger farm, and
  // "Tilt to steer" works best that way). Shown once per visit, never on a mouse/keyboard screen; it goes away by itself
  // as soon as the phone is turned, and turning it scrolls the picture into view.
  const portrait = matchMedia("(orientation: portrait)");
  const rot = el("div", { class: "ms-rotate", role: "status", hidden: true },
    el("span", { class: "ms-rotate-ic", "aria-hidden": "true" }),
    el("p", { text: S.rotate }),
    el("button", { type: "button", class: "btn-small", text: S.rotate_ok, onclick: () => { rotSeen = true; rot.hidden = true; } }));
  root.append(rot);
  let rotSeen = sessionStorage.getItem("ms-rotate") === "1", msInView = false;
  const rotSync = () => {
    const show = msInView && !rotSeen && coarse.matches && portrait.matches && !root.classList.contains("ms-full");
    if (show && rot.hidden) sessionStorage.setItem("ms-rotate", "1");
    rot.hidden = !show;
  };
  new IntersectionObserver((es) => { msInView = es[0].isIntersecting; rotSync(); }, { threshold: 0.25 }).observe(fig);
  portrait.addEventListener("change", () => {
    if (!portrait.matches) { rotSeen = true; if (msInView) setTimeout(() => fig.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }), 250); }
    rotSync();
  });
  go(0, { instant: true, silent: true });
  applyMode(); // shows the mode button; maybeLoad() fires when the mission comes near the screen
}
