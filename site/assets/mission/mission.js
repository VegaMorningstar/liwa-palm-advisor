/* The farmer mission (proof page): a short game that shows what the bot is like to use, in six moves.
   1 an alert arrives · 2 test the water · 3 send the number · 4 set the pump · 5 six weeks go by · 6 a heat warning.
   - The farm fills the screen. The story runs along the top, one short instruction under it, small view buttons at the bottom.
   - The phone is closed while the player looks at the farm: the bot's messages show as a notice. Its button is in the top panel and glows
     when the reading has to be sent. It opens on a home screen: WhatsApp, the chat, Hi, the number, Yes, and the minutes come back.
   - There is one phone: the live demo phone of the Use the bot page (app.js, LiwaPhone), with the real bot's texts, buttons and
     stickers. Nothing the bot says is written here, and the pump minutes come from the bot's own answer.
   - 3D is the way to play: it is the journey's own scene.js (same terrain, palms, well house and camera) in its "mission" mode.
     "Illustrated" is one tap away, and takes over by itself in Lite mode, without WebGL, or when 3D is too slow or fails.
   - Walking the farm (arrow keys / W A S D, or the pad) is optional; every move works with the buttons alone.
   - The six weeks are SIMULATED and labelled so. The teaching is on the Impact and How it works pages, not here.
   - Everything is real HTML controls over a picture with one text description, so it works with a keyboard or a screen reader. Strings: ST.ms. */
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
  const st = { step: 0, far: 0, advice: null, advMin: 0, minutes: 0, sound: localStorage.getItem("ms-sound") === "1", timer: 0 };
  root.dataset.role = "worker";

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
    <pattern id="ms-shemagh" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#F2ECE0"/><path d="M0 0H5M0 0V5" stroke="var(--ms-shemagh-red)" stroke-width="1.6"/></pattern>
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
  <!-- the farmer at the water drum: a long work tunic, a checked shemagh, arms that bend (reach() below), the salt meter and a phone -->
  <g class="ms-worker" transform="translate(984 420) scale(.85)">
    <ellipse cx="32" cy="100" rx="44" ry="4" fill="#000" opacity=".16"/>
    <rect x="12" y="88" width="7" height="12" rx="2.5" fill="var(--ms-skin)"/><rect x="21" y="88" width="7" height="12" rx="2.5" fill="var(--ms-skin)"/>
    <ellipse cx="54" cy="70" rx="14" ry="4.4" fill="#1D4F73"/><ellipse cx="54" cy="70.8" rx="12.4" ry="3.4" fill="var(--ms-wet)"/>
    <path d="M9 31 C9 27 13 25 20 25 C27 25 31 27 31 31 L35 92 L5 92Z" fill="var(--ms-shirt)"/><path d="M20 27V52M15 60L13 91M26 62L28 91" stroke="var(--ms-tunic-seam)" stroke-width="1.1" fill="none"/>
    <g class="wk-l"><rect x="-3.7" y="-3" width="7.4" height="23" rx="3.7" fill="var(--ms-shirt)" stroke="var(--ms-tunic-seam)" stroke-width=".7"/><g class="wk-l2"><rect x="-3.2" y="-3" width="6.4" height="17" rx="3" fill="var(--ms-shirt)" stroke="var(--ms-tunic-seam)" stroke-width=".7"/><circle cy="17" r="3.3" fill="var(--ms-skin)"/>
      <g class="wk-hand wk-phone"><rect x="-4" y="-10" width="8" height="14" rx="1.6" fill="#16130f"/><rect x="-3.2" y="-9" width="6.4" height="11.6" rx=".8" fill="#E7F6E4"/><rect x="-2.4" y="-7.6" width="4" height="2" rx=".7" fill="#fff"/><rect x="-1.4" y="-4.6" width="3.8" height="2" rx=".7" fill="#6FCF7C"/><circle cx="2.6" cy="2.6" r="1.7" fill="var(--ms-skin)"/></g></g></g>
    <g class="wk-head">
      <path d="M9 16 C8 25 8 31 12 34 L28 34 C32 31 32 25 31 16Z" fill="url(#ms-shemagh)"/>
      <ellipse cx="20" cy="17" rx="8.6" ry="10" fill="var(--ms-skin)"/>
      <path d="M11.6 19 C12 27 16 29.6 20 29.6 C24 29.6 28 27 28.4 19 C26.5 22.5 24 22.4 20 22.4 C16 22.4 13.5 22.5 11.6 19Z" fill="#2C1E16"/>
      <path d="M17.6 24.7 Q20 26.6 22.4 24.7" stroke="#F3D9C4" stroke-width="1.1" fill="none" stroke-linecap="round"/>
      <path d="M20 17.5 L19 20.6 L21 20.6" stroke="#7d4f30" stroke-width=".8" fill="none" stroke-linejoin="round"/>
      <ellipse cx="16.4" cy="16.4" rx="1.9" ry="1.5" fill="#fff"/><ellipse cx="23.6" cy="16.4" rx="1.9" ry="1.5" fill="#fff"/>
      <g class="wk-eyes"><circle cx="16.4" cy="16.5" r="1" fill="#1b120c"/><circle cx="23.6" cy="16.5" r="1" fill="#1b120c"/></g>
      <path d="M14 13.7 Q16.4 12.5 18.4 13.6M21.6 13.6 Q23.6 12.5 26 13.7" stroke="#2C1E16" stroke-width="1.1" fill="none" stroke-linecap="round"/>
      <path d="M9 17 C7.5 3 32.5 3 31 17 C29 11.5 25 10.4 20 10.4 C15 10.4 11 11.5 9 17Z" fill="url(#ms-shemagh)"/>
      <path d="M10 10.8 C14 7.4 26 7.4 30 10.8" stroke="#1d1714" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    </g>
    <g class="wk-r"><rect x="-3.7" y="-3" width="7.4" height="23" rx="3.7" fill="var(--ms-shirt)" stroke="var(--ms-tunic-seam)" stroke-width=".7"/><g class="wk-r2"><rect x="-3.2" y="-3" width="6.4" height="17" rx="3" fill="var(--ms-shirt)" stroke="var(--ms-tunic-seam)" stroke-width=".7"/><circle cy="17" r="3.3" fill="var(--ms-skin)"/>
      <g class="wk-hand wk-meter"><rect x="-1.4" y="8" width="2.8" height="10" rx="1" fill="#8A949C"/><rect x="-3.2" y="-9" width="6.4" height="18" rx="2" fill="#F2B632" stroke="#8a5f0c" stroke-width=".6"/><rect x="-2.5" y="-7.6" width="5" height="4.6" rx=".7" fill="#DCE9C2"/><text class="wk-lcd" y="-4.2" text-anchor="middle" font-size="3.2" font-weight="700" font-family="ui-monospace,Consolas,monospace" fill="#17240f">0.0</text><circle cx="2.8" cy="2.4" r="1.9" fill="var(--ms-skin)"/></g></g></g>
    <path d="M40 70 C40 75.9 68 75.9 68 70 L66.5 98 C66.5 102.4 41.5 102.4 41.5 98Z" fill="#2F7DB1"/><path d="M40.6 80 C42 85 66 85 67.4 80M41.1 90 C43 95 65 95 66.9 90" stroke="#1D4F73" stroke-width="1.5" fill="none"/><path d="M44.5 77 L45.5 97" stroke="#8CC4E8" stroke-width="1.6" opacity=".6"/>
    <g class="wk-rip" fill="none" stroke="#fff" stroke-width=".8"><ellipse cx="54" cy="71" rx="4" ry="1.1"/><ellipse cx="54" cy="71" rx="8" ry="2.2"/></g>
  </g>`;
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 1200 600", preserveAspectRatio: "xMidYMax slice", class: "ms-svg", "aria-hidden": "true", focusable: "false" })) svg.setAttribute(k, v);
  svg.innerHTML = svgHtml;
  // The person stands at the pump, in front of the well house.
  const PRESETS = { all: [0, 0, 1200, 600], neighbour: [20, 270, 560, 280], yours: [500, 270, 500, 250], pump: matchMedia("(max-width: 640px)").matches ? [820, 340, 320, 160] : [880, 340, 320, 160] };
  PRESETS.bucket = PRESETS.phone = [882, 372, 260, 143];  // close to the farmer and the drum
  PRESETS.pumppov = PRESETS.pump;                          // the 3D scene has its own close views of the drum, the phone and the timer

  /* The drawn farmer. reach() bends one arm so its hand is at (x, y), in the farmer's own units (40 wide, 100 tall); what the hand holds stays upright. */
  const wk = (q) => svg.querySelector(".ms-worker " + q), DEG = 180 / Math.PI;
  function reach(side, x, y) {
    const sx = side === "r" ? 30 : 10, sy = 33, A = 19, B = 17, dx = x - sx, dy = y - sy, d = Math.max(4, Math.min(A + B - 0.2, Math.hypot(dx, dy))), to = Math.atan2(dx, dy);
    const up = to - Math.acos((A * A + d * d - B * B) / (2 * A * d)), low = Math.atan2(Math.sin(to) * d - A * Math.sin(up), Math.cos(to) * d - A * Math.cos(up));
    wk(".wk-" + side).setAttribute("transform", `translate(${sx} ${sy}) rotate(${(-up * DEG).toFixed(2)})`);
    wk(`.wk-${side}2`).setAttribute("transform", `translate(0 ${A}) rotate(${((up - low) * DEG).toFixed(2)})`);
    wk(`.wk-${side}2 .wk-hand`).setAttribute("transform", `translate(0 ${B}) rotate(${(low * DEG).toFixed(2)})`);
  }
  let dipRaf = 0;
  function farmer(pose, value) {                           // "rest" | "ready" (meter in hand) | "show" (reading it) | "phone"
    cancelAnimationFrame(dipRaf); const hold = pose === "ready" || pose === "show";
    wk(".wk-rip").classList.remove("on"); wk(".wk-meter").style.display = hold ? "" : "none"; wk(".wk-phone").style.display = pose === "phone" ? "" : "none";
    reach("l", ...(pose === "phone" ? [15, 49] : [6, 68])); reach("r", ...({ ready: [42, 52], show: [43, 45] }[pose] || [34, 68]));
    wk(".wk-eyes").setAttribute("transform", hold ? "translate(.7 .4)" : pose === "phone" ? "translate(-.4 .6)" : ""); wk(".wk-head").setAttribute("transform", hold ? "rotate(4 20 30)" : pose === "phone" ? "rotate(-4 20 30)" : "");
    if (value) wk(".wk-lcd").textContent = value;
  }
  // Take the meter over the drum, lower it into the water, hold it there, lift it and read it.
  function dip2d(value, end) {
    const way = [[0, 42, 52], [600, 54, 43], [1300, 54, 60], [2900, 54, 60], [3500, 53, 44], [4000, 43, 45]], t0 = performance.now();
    farmer("ready", "0.0"); let shown = false;
    const tick = (t) => {
      const ms = Math.max(0, t - t0), i = Math.min(way.length - 2, Math.max(0, way.findIndex((w) => w[0] > ms) - 1 + (ms >= 4000 ? way.length : 0))), a = way[i], b = way[i + 1], k = Math.min(1, (ms - a[0]) / (b[0] - a[0])), e = k * k * (3 - 2 * k);
      reach("r", a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e);
      wk(".wk-rip").classList.toggle("on", ms > 1100 && ms < 3100);
      if (!shown && ms > 2300) { shown = true; wk(".wk-lcd").textContent = value; sfx.tick(); }
      if (ms < 4000) dipRaf = requestAnimationFrame(tick); else { farmer("show", value); end(); }
    };
    dipRaf = requestAnimationFrame(tick);
  }
  const CAMS = ["neighbour", "yours", "pump", "all"];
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

  /* ---------- the 3D stage: the journey's scene.js, in mission mode ---------- */
  const G = S.g, conn = navigator.connection || {}, coarse = matchMedia("(pointer: coarse)");
  const gpu = () => (window.__gpu ? window.__gpu() : "ok"), canGL = gpu() !== "none";
  // 3D is the way to play. Only a device that cannot draw it, Lite mode or a very slow line starts with the illustration;
  // scene.js lowers its own quality on small devices and reports back if even that is too slow.
  const lightTier = () => html.classList.contains("lite") || gpu() === "soft" || !!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "");
  const choice = () => { try { return localStorage.getItem("ms-view"); } catch (_) { return null; } };
  let saved = choice(), want3d = canGL && (saved ? saved === "3d" : !lightTier());
  let gl = null, glLoading = false, near = false, seen = false, walking = false;

  function applyMode() {
    const on = !!gl && want3d;
    fig.classList.toggle("is-3d", on); glBox.hidden = !on;
    walkBtn.hidden = !on;
    if (!on && walking) stopWalk(true);
    modeBtns.forEach((b) => { b.setAttribute("aria-pressed", String((b.dataset.v === "3d") === want3d)); b.disabled = b.dataset.v === "3d" && !canGL; });
    if (gl) gl.setVisible(on && near);
  }
  function maybeLoad() {
    if (!want3d || !near || gl || glLoading) return;
    glLoading = true; fig.classList.add("is-loading"); fig.dataset.load = S.loading3d;
    const v = new URL(import.meta.url).search;
    import(new URL("../journey/scene.js" + v, import.meta.url).href)
      .then((m) => m.mount(glBox, {
        mission: true, onTrouble: trouble, dataBase: ST.base + "maps/liwa/journey/", night: html.dataset.theme === "night",
        paused: reduced(), text: { usual: "", advisor: "", refer: "", m_basin: S.m_basin, m_flood: S.m_flood, m_drip: S.m_drip },
      }))
      .then((scene) => {
        fig.classList.remove("is-loading"); glLoading = false;
        if (!scene || !scene.mission) { want3d = false; applyMode(); return; }
        gl = scene; window.__ms = scene;
        gl.mission.setRole("worker"); gl.mission.setVigour(...lastV); gl.mission.setCam(camName, true); gl.mission.setPhone({ mode: "off", msgs: [], typing: false, draft: "" });
        gl.mission.setRunning(root.classList.contains("is-running"));
        gl.start(); applyMode();
      })
      .catch((e) => { console.warn("3D mission scene did not start; the illustration stays.", e); glLoading = false; fig.classList.remove("is-loading"); want3d = false; applyMode(); });
  }
  // 3D is too slow here, or the graphics stopped: the illustration takes over where the story is.
  function trouble(why) {
    if (!want3d || (why === "slow" && saved === "3d")) return;
    if (why === "lost" && gl) { gl.canvas.remove(); gl = null; }
    want3d = false; applyMode(); say(S.mode_2d);
  }
  const setMode = (on) => {
    want3d = on && canGL; saved = want3d ? "3d" : "img";
    try { localStorage.setItem("ms-view", saved); } catch (_) { /* private mode: fine */ }
    if (want3d) maybeLoad();
    applyMode(); say(want3d ? S.mode_3d : S.mode_2d);
  };
  window.addEventListener("themechange", (e) => gl && gl.setTheme(e.detail.night));
  new IntersectionObserver((es) => { near = es[0].isIntersecting; maybeLoad(); if (gl) gl.setVisible(want3d && near); }, { rootMargin: "100% 0px" }).observe(root);

  /* ---------- free roam (3D only, never needed) ---------- */
  let loop = 0;
  const keys = new Set(), padK = new Set();
  const KEYMAP = { ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down", ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", q: "q", Q: "q", e: "e", E: "e" };
  function inputLoop() {
    if (!walking || !gl) return;
    const k = (n) => (keys.has(n) || padK.has(n) ? 1 : 0);
    let x = k("right") - k("left"), y = k("up") - k("down");
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    gl.mission.setMove(x, y);
    const turn = (keys.has("e") ? 1 : 0) - (keys.has("q") ? 1 : 0);
    if (turn) gl.orbitBy(turn * 0.035);
    loop = requestAnimationFrame(inputLoop);
  }
  function onKey(e) {
    if (e.key === "Escape") { if (walking) { e.preventDefault(); stopWalk(); } return; }
    if (!walking || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    const k = KEYMAP[e.key]; if (!k) return;
    e.preventDefault();
    if (e.type === "keydown") keys.add(k); else keys.delete(k);
  }
  function startWalk() {
    if (!gl || walking) return;
    walking = true; walkBtn.setAttribute("aria-pressed", "true"); root.classList.add("is-walking");
    pad.hidden = false; gl.mission.act(""); gl.mission.setWalk(true); gl.resetOrbit();
    document.addEventListener("keydown", onKey); document.addEventListener("keyup", onKey);
    cancelAnimationFrame(loop); loop = requestAnimationFrame(inputLoop);
    camBtns.forEach((b) => b.setAttribute("aria-pressed", "false"));
    tip.textContent = coarse.matches ? S.walk_help_touch : S.walk_help; tip.hidden = false;
    setTimeout(() => { tip.hidden = true; }, 6000);
  }
  function stopWalk(quiet) {
    if (!walking) return;
    walking = false; keys.clear(); padK.clear(); cancelAnimationFrame(loop); root.classList.remove("is-walking");
    walkBtn.setAttribute("aria-pressed", "false"); pad.hidden = true; tip.hidden = true;
    document.removeEventListener("keydown", onKey); document.removeEventListener("keyup", onKey);
    if (gl) { gl.mission.setMove(0, 0); gl.mission.setWalk(false); gl.resetOrbit(); setCam(camName, true); }
    if (!quiet) say(S.walk_stopped);
  }

  /* ---------- full screen ---------- */
  function setFull(on) {
    root.classList.toggle("ms-full", on); html.classList.toggle("ms-lock", on);
    fsBtn.setAttribute("aria-pressed", String(on)); fsBtn.setAttribute("aria-label", on ? S.full_off : S.full_on); fsBtn.title = on ? S.full_off : S.full_on;
    fsBtn.innerHTML = on ? IC.close : IC.full;
    if (on && root.requestFullscreen) root.requestFullscreen().catch(() => {}); // the class is the fallback (iPhone has no element full screen)
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (gl) setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  }
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && root.classList.contains("ms-full")) setFull(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !walking && root.classList.contains("ms-full") && !document.fullscreenElement) setFull(false); });

  /* ---------- the screen: story on top, one instruction under it, the farm, and small view buttons at the bottom ---------- */
  const ic = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const IC = {
    neighbour: ic("M7 21V11M7 11c-2-3-5-2-5-2s2-3 5-1c1-4 4-4 4-4s-1 3-3 5c4-1 5 2 5 2s-3-1-6 0M16 20h6M17 17h4"), yours: ic("M12 21V10M12 10C9 5 4 7 4 7s4-4 8-1c2-4 7-3 7-3s-3 2-5 5c4-1 7 2 7 2s-5-1-9 0"),
    pump: ic("M5 20V9a3 3 0 0 1 6 0v11M3 20h12M11 11h5a3 3 0 0 1 3 3v1M19 18v2"), all: ic("M3 20 9 9l4 6 3-4 5 9ZM16 5h.01"), walk: ic("M13 4h.01M10 21l2-6-3-3 2-5 4 3 3 1M9 12l-3 2M15 21l-1-5"),
    sound: ic("M4 9v6h4l5 4V5L8 9ZM17 9a4 4 0 0 1 0 6"), mute: ic("M4 9v6h4l5 4V5L8 9ZM17 9l5 6M22 9l-5 6"), full: ic("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"), close: ic("M6 6l12 12M18 6 6 18"), phone: ic("M8 3h8a1.5 1.5 0 0 1 1.5 1.500v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.500-1.500v-15A1.5 1.5 0 0 1 8 3ZM11 18h2"),
  };
  const iconBtn = (cls, icon, label, fn, extra = {}) => el("button", { type: "button", class: cls, "aria-label": label, title: label, html: icon, onclick: fn, ...extra });
  const story = el("ol", { class: "ms-story", "aria-label": G.story });
  const storyBtns = G.steps.map((n, i) => { const b = el("button", { type: "button", html: `<i>${i + 1}</i><span>${n}</span>`, onclick: () => go(i + 1) }); story.append(el("li", {}, b)); return b; });
  const goal = el("p", { class: "ms-do", "aria-live": "polite" });
  const acts = el("div", { class: "ms-acts" });
  const soundBtn = iconBtn("ms-ic", "", "", () => { st.sound = !st.sound; try { localStorage.setItem("ms-sound", st.sound ? "1" : "0"); } catch (_) { /* fine */ } soundLabel(); sfx.tick(); ambSync(); });
  const soundLabel = () => { const t = st.sound ? S.sound_on : S.sound_off; soundBtn.innerHTML = st.sound ? IC.sound : IC.mute; soundBtn.setAttribute("aria-label", t); soundBtn.title = t; soundBtn.setAttribute("aria-pressed", String(st.sound)); };
  soundLabel();
  const fsBtn = iconBtn("ms-ic", IC.full, S.full_on, () => setFull(!root.classList.contains("ms-full")), { "aria-pressed": "false" });
  const phBtn = el("button", { type: "button", class: "ms-ph", hidden: true, onclick: () => (phoneBox.hidden ? openPhone() : hidePhone()) });
  const view = (k, label) => el("button", { type: "button", class: "ms-v", "data-cam": k, "aria-pressed": "false", html: `${IC[k]}<span>${label}</span>`, onclick: () => { if (walking) stopWalk(true); setCam(k); } });
  const camBtns = CAMS.map((c, i) => view(c, G.views[i]));
  const walkBtn = el("button", { type: "button", class: "ms-v", hidden: true, "aria-pressed": "false", html: `${IC.walk}<span>${G.views[4]}</span>`, onclick: () => (walking ? stopWalk() : startWalk()) });
  const views = el("div", { class: "ms-views", role: "group", "aria-label": S.cam_label }, ...camBtns, walkBtn);
  const tip = el("p", { class: "ms-tip", hidden: true, role: "status" });
  const padBtn = (cls, label, glyph, k) => el("button", { type: "button", class: "ms-pad-" + cls, "aria-label": label, text: glyph, "data-k": k });
  const pad = el("div", { class: "ms-pad", role: "group", "aria-label": S.pad_label, hidden: true },
    padBtn("u", S.pad_up, "▲", "up"), padBtn("l", S.pad_left, "◀", "left"), padBtn("r", S.pad_right, "▶", "right"), padBtn("d", S.pad_down, "▼", "down"));
  pad.addEventListener("pointerdown", (e) => { const b = e.target.closest("button"); if (!b) return; e.preventDefault(); b.setPointerCapture(e.pointerId); padK.add(b.dataset.k); b.classList.add("on"); });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((k) => pad.addEventListener(k, (e) => { const b = e.target.closest && e.target.closest("button"); if (b) { padK.delete(b.dataset.k); b.classList.remove("on"); } }));
  const modeBtns = [["3d", G.look3d], ["img", G.lookdraw]].map(([v, t]) => el("button", { type: "button", "data-v": v, "aria-pressed": "false", text: t, onclick: () => setMode(v === "3d") }));
  const glBox = el("div", { class: "ms-gl", hidden: true });
  const fig = el("figure", { class: "ms-stage", role: "img", "aria-label": S.scene_alt }, svg, glBox);
  const meter = el("output", { class: "ms-meter", dir: "ltr", hidden: true });
  const dial = el("div", { class: "ms-dial", hidden: true, role: "group", "aria-label": S.mins });
  const score = el("div", { class: "ms-score", hidden: true });
  const phoneBox = el("div", { class: "ms-phone", hidden: true });
  const note = el("div", { class: "ms-note", hidden: true, role: "status" });   // a message from the bot, as a phone shows it while it stays in the pocket
  const hud = el("div", { class: "ms-hud" },
    el("div", { class: "ms-top" }, story, el("div", { class: "ms-tools" }, phBtn, soundBtn, fsBtn)),
    el("div", { class: "ms-mid" }, goal, acts, note), meter, dial, score, phoneBox, pad, tip, views);
  const screen = el("div", { class: "ms-screen", tabindex: "-1" }, fig, hud);
  const live = el("p", { class: "sr-only", role: "status", "aria-live": "polite" });
  app.append(el("div", { class: "ms-look", role: "group", "aria-label": G.look }, el("span", { text: G.look }), ...modeBtns), screen, live);

  // Turn the view by dragging the picture; the view buttons are the keyboard way to look around.
  let drag = null;
  glBox.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY }; glBox.setPointerCapture(e.pointerId); });
  glBox.addEventListener("pointermove", (e) => { if (!drag || !gl) return; gl.orbitBy(-(e.clientX - drag.x) * 0.006, (e.clientY - drag.y) * 0.004); drag = { x: e.clientX, y: e.clientY }; });
  ["pointerup", "pointercancel"].forEach((k) => glBox.addEventListener(k, () => { drag = null; }));
  const say = (t) => { live.textContent = ""; setTimeout(() => { live.textContent = t; }, 30); };

  /* ---------- the phone: the very same phone, bot, texts and stickers as on the Use the bot page (app.js, LiwaPhone) ---------- */
  let chatApi = null, chatWait = null, onBot = null, chips = () => [];
  function phone() {
    if (chatWait) return chatWait;
    phoneBox.innerHTML = `<div class="phone" role="region" aria-label="${S.ph_aria}"><div class="ph-screen">
      <div class="ph-status" dir="ltr" aria-hidden="true"><span class="ph-time">${new Date().toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" })}</span><i class="ph-island"></i><span class="ph-sys"></span></div>
      <div class="phone-top"><svg class="ph-back" viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8"/></svg><div class="avatar" aria-hidden="true"><svg><use href="#palm"/></svg></div><div class="ph-who"><b>${S.ph_name}</b><small>${S.ph_status}</small></div></div>
      <div class="chat" role="log" aria-live="polite"></div><div class="quick"></div>
      <form class="composer" autocomplete="off"><input type="text" aria-label="${S.meter}" disabled><button type="submit" aria-label="${S.send}" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20 L21 12 L3 4 L3 10 L15 12 L3 14 Z"/></svg></button></form>
      <i class="ph-home" aria-hidden="true"></i></div></div>`;
    phoneBox.append(iconBtn("ms-ic ms-ph-x", IC.close, S.ph_close, () => { hidePhone(); phBtn.focus(); }));
    const q = (s) => phoneBox.querySelector(s);
    chatWait = window.LiwaPhone.load().then(() => (chatApi = window.LiwaPhone.mount({
      chat: q(".chat"), quick: q(".quick"), form: q("form"), input: q("input"), joined: { lang: ST.lang, unit: "ds_m" }, chips: (bot) => chips(bot), onReply: (bot, out, msg) => onBot && onBot(bot, out, msg),
    })));
    chatWait.catch(() => { chatWait = null; });
    return chatWait;
  }
  // The phone opens only when the player taps its button in the top panel. st.app is the screen it is on: home, list (WhatsApp's chats) or chat.
  const LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="11" fill="#25B865"/><path d="M24 11a13 13 0 0 0-11 19.6L11 38l7.6-2A13 13 0 1 0 24 11Z" fill="none" stroke="#fff" stroke-width="3"/><path d="M19 18c0 6 5 11 11 11l2-3-4-2-2 1.5a9 9 0 0 1-3.5-3.5L24 20l-2-4Z" fill="#fff"/></svg>';
  const APPS = [["#3aa657", "M7 4h3l1.5 4-2 1.5a11 11 0 0 0 5 5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15 15 0 0 1 5 6a2 2 0 0 1 2-2Z"], ["#4a86c8", "M4 6h16v12H4ZM4 7l8 6 8-6"], ["#6b7078", "M4 8h4l1.5-2.5h5L16 8h4v11H4ZM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"], ["#d97b4a", "M4 5h16v14H4ZM4 16l5-5 4 4 2-2 5 4M15.5 9h.01"],
    ["#3f9fc0", "M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7Z"], ["#e2574c", "M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"], ["#33302c", "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4l3 2"]];
  const os = el("div", { class: "ms-os" });
  function showApp(app) {
    st.app = app; os.hidden = app === "chat"; os.dataset.app = app;
    if (app === "home") os.replaceChildren(el("p", { class: "ms-clock", "aria-hidden": "true", text: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) }),
      el("div", { class: "ms-apps" }, ...APPS.map(([c, d]) => el("i", { "aria-hidden": "true", style: `background:${c}`, html: ic(d) })), el("button", { type: "button", class: "ms-wa ms-glow", "aria-label": "WhatsApp", html: `${LOGO}<em aria-hidden="true">1</em><span lang="en">WhatsApp</span>`, onclick: () => { sfx.tick(); showApp("list"); } })));
    else if (app === "list") os.replaceChildren(el("h4", { text: S.chats }), el("button", { type: "button", class: "ms-chatrow ms-glow", onclick: () => { sfx.tick(); showApp("chat"); } }, el("span", { class: "ms-note-i", "aria-hidden": "true", html: '<svg><use href="#palm"/></svg>' }), el("span", {}, el("b", { text: S.ph_name }), el("small", { text: S.g.o_alert })), el("em", { "aria-hidden": "true", text: "1" })), ...[0, 1, 2, 3].map(() => el("div", { class: "ms-ghost", "aria-hidden": "true" })));
    if (app === "chat" && chatApi) { chatApi.suggest(); chatApi.scroll(); } else { const h = os.querySelector(".ms-glow"); if (h && !phoneBox.hidden) h.focus({ preventScroll: true }); }
    guide();
  }
  function syncPhone() {
    const open = !phoneBox.hidden, t = open ? S.ph_close : S.ph_open;
    phBtn.hidden = st.step < 1; phBtn.innerHTML = `${IC.phone}<span>${t}</span>`; phBtn.setAttribute("aria-label", t); phBtn.title = t; phBtn.setAttribute("aria-expanded", String(open)); root.classList.toggle("has-phone", open);
  }
  async function openPhone() {
    phoneBox.hidden = false; note.hidden = true; phBtn.classList.remove("new"); syncPhone();
    await phone(); phoneBox.querySelector(".ph-screen").append(os); showApp(st.app || "home");
  }
  function hidePhone() { phoneBox.hidden = true; syncPhone(); guide(); }
  function notify(text) {
    if (!phoneBox.hidden) return;                          // the phone is open: the message is already in the chat
    note.replaceChildren(el("span", { class: "ms-note-i", "aria-hidden": "true", html: '<svg><use href="#palm"/></svg>' }), el("div", {}, el("b", { text: S.ph_name }), el("p", { text: text.replace(/\*/g, "") })));
    note.hidden = false;
  }

  /* ---------- the story ---------- */
  const READ = "6.2";
  const tell = (text, ...buttons) => { goal.textContent = text; acts.replaceChildren(...buttons); };
  const big = (text, fn) => el("button", { type: "button", class: "ms-go", text, onclick: () => { sfx.tick(); fn(); } });
  function go(n) {
    clearInterval(st.timer); clearInterval(st.tick); clearTimeout(st.wait);
    if (walking) stopWalk(true);
    const run = st.run = (st.run || 0) + 1;
    st.step = n; root.dataset.step = n; st.far = Math.max(st.far || 0, n);
    if (gl) { gl.mission.act(""); gl.mission.pose("rest"); gl.mission.setCue(""); }
    setRunning(false); meter.hidden = dial.hidden = score.hidden = true; note.hidden = true; phBtn.classList.remove("new"); chips = () => (n > 3 ? ["5.2", "14", "HELP"] : []); onBot = () => sfx.reply(); st.answer = null; if (n < 5) hidePhone(); else syncPhone();
    farmer({ 2: "ready", 3: "phone" }[n] || "rest", "0.0");
    storyBtns.forEach((b, i) => { b.classList.toggle("done", i + 1 < n); b.disabled = i + 1 > st.far; if (i + 1 === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
    [title, alertStep, test, send, water, result, heat, done][n](run);
  }
  const same = (run) => st.run === run;

  function title() { setCrowns(0.62, 0.45); setCam("all", true); tell(G.start_t, big((document.dir === "rtl" ? "◀  " : "▶  ") + G.start_b, () => { screen.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); go(1); })); }

  async function alertStep(run) {
    setCrowns(0.62, 0.45); setCam("yours"); tell(G.o_alert, big(G.b_alert, () => go(2)));
    const p = await phone(); if (!same(run)) return;
    if (!st.alerted) { p.start(); st.alerted = true; sfx.reply(); buzz([60, 40, 60]); p.push(p.bot.alert()[0]); }
    notify(p.bot.alert()[0].body);
  }

  function test(run) {
    setCam("bucket"); tell(G.o_test, big(G.b_test, () => {
      acts.replaceChildren();
      let told = false;                          // the animation calls this when it ends; on a very slow device the clock does
      const after = () => { if (told || !same(run)) return; told = true; clearTimeout(st.wait); meter.hidden = false; meter.innerHTML = `${READ}<small>dS/m</small>`; sfx.good(); if (gl) gl.mission.pose("meter"); tell(fill(G.o_read, { ec: READ }), big(G.b_read, () => go(3))); };
      if (reduced()) { farmer("show", READ); after(); return; }
      if (!gl || !want3d) { dip2d(READ, after); st.wait = setTimeout(after, 7000); return; }
      gl.mission.setMeter(READ); gl.mission.act("dip", after); st.wait = setTimeout(after, 7000);
    }));
  }

  // The player does it as on a real phone. guide() keeps the line at the top one tap ahead; the bot's own answer gives the minutes.
  function guide() {
    if (st.step !== 3) return;
    const bot = chatApi && chatApi.bot, a = st.answer;
    if (a) {
      if (a.minutes) tell(fill(G.o_answer, { min: a.minutes, usual: a.usual }), big(G.b_answer, () => go(4)));
      else if (a.code === "STEADY") tell(fill(G.o_steady, { usual: a.usual }), big(G.b_answer, () => go(4)));
      else tell(fill(G.o_refer, { ec: READ }));
    } else if (phoneBox.hidden) tell(G.o_open);
    else if (st.app !== "chat") tell(st.app === "list" ? G.o_chat : G.o_wa);
    else if (bot && bot.st.state === "confirm") tell(G.o_confirm);
    else tell(st.hi ? fill(G.o_send, { ec: READ }) : G.o_hi);
    phBtn.classList.toggle("new", !a && phoneBox.hidden);
  }
  async function send(run) {
    const drawn = !gl || !want3d; setCam(drawn ? "phone" : "pump"); if (!drawn && !reduced()) gl.mission.act("pickup");
    st.hi = false; st.app = "home"; guide();
    const p = await phone(); if (!same(run)) return;
    let before = p.bot.st.lastAdvice;
    chips = (bot) => (bot.st.state === "confirm" || (st.answer && st.answer.code !== "REFER") ? [] : [st.hi ? READ : "Hi"]);
    onBot = (bot) => {
      if (!same(run)) return;
      sfx.reply(); st.hi = true;
      const a = bot.st.lastAdvice;
      if (a && a !== before) { before = a; st.answer = st.advice = a; st.advMin = a.minutes || a.usual || st.advMin; }
      p.suggest(); guide();
    };
  }

  function water(run) {
    const usual = (st.advice && st.advice.usual) || 40, want = st.advMin = (st.advice && (st.advice.minutes || usual)) || usual;
    st.minutes = usual; setCam("pumppov");
    const show = (m, mode) => { if (gl) gl.mission.setTimer(Math.round(m), mode); };
    const out = el("output", { dir: "ltr", text: String(st.minutes) });
    const step = (d) => { st.minutes = Math.min(120, Math.max(10, st.minutes + d)); out.textContent = st.minutes; show(st.minutes, "set"); sfx.tick(); dial.classList.toggle("hit", st.minutes === want); };
    dial.replaceChildren(el("button", { type: "button", "aria-label": S.mins_less, text: "−", onclick: () => step(-1) }), el("div", {}, out, el("small", { text: G.min })), el("button", { type: "button", "aria-label": S.mins_more, text: "+", onclick: () => step(1) }));
    dial.classList.toggle("hit", st.minutes === want); dial.hidden = false; show(st.minutes, "set");
    tell(fill(G.o_water, { min: want }), big(G.b_water, () => {
      sfx.pump(); dial.hidden = true; setRunning(true);  tell(G.running);
      const T = reduced() ? 600 : 3600, t0 = performance.now(), m = st.minutes;
      st.tick = setInterval(() => show(m * Math.max(0, 1 - (performance.now() - t0) / T), "run"), 120);
      st.wait = setTimeout(() => { clearInterval(st.tick); if (same(run)) go(5); }, T);
    }));
  }

  // Six weeks in six seconds. Made up for the story and labelled so: the palms, the two bars and the sentence say the same thing.
  function result(run) {
    const want = st.advMin || 44, m = st.minutes || want, off = (m - want) / want, kind = off < -0.04 ? "low" : off > 0.12 ? "high" : "good";
    const rise = { good: 0.008, high: 0.006, low: -0.02 }[kind];
    setCam("all"); tell(G.o_grow); score.hidden = false; setRunning(true);
    const bar = (cls, name) => { const i = el("i"), b = el("div", { class: "ms-bar " + cls }, el("span", { text: name }), el("b", {}, i)); b.set = (v) => { i.style.inlineSize = Math.round(Math.max(0.05, Math.min(1, (v - 0.25) / 0.45)) * 100) + "%"; }; return b; };
    const you = bar("you", G.you), nb = bar("nb", G.nb), wk = el("p", { class: "ms-week" });
    score.replaceChildren(wk, you, nb, el("small", { text: S.sim_tag }));
    const draw = (w) => { const a = 0.58 + rise * w, b = 0.56 - 0.027 * w; wk.textContent = fill(S.week, { n: w }); you.set(a); nb.set(b); setCrowns(a + 0.04, b + 0.04); };
    const end = () => { if (!same(run)) return; setRunning(false); const t = G["r_" + kind]; tell(t, ...(kind === "good" ? [] : [el("button", { type: "button", class: "ms-go alt", text: G.retry, onclick: () => go(4) })]), big(G.b_result, () => go(6))); say(t); if (kind === "good") sfx.good(); };
    draw(0);
    if (reduced()) { draw(6); end(); return; }
    let w = 0;
    st.timer = setInterval(() => { w++; draw(w); if (w >= 6) { clearInterval(st.timer); st.wait = setTimeout(end, 600); } }, 850);
  }

  async function heat(run) {
    setCam("all"); tell(G.o_heat, big(G.b_heat, () => go(7)));
    const p = await phone(); if (!same(run)) return;
    if (!st.heated) { st.heated = true; sfx.reply(); buzz([60, 40, 60]); p.push(p.bot.alert()[1]); }
    notify(p.bot.alert()[1].body);
  }

  function done() {
    setCam("yours"); sfx.good(); storyBtns.forEach((b) => b.classList.add("done"));
    tell(G.done_t, big(S.ph_open, openPhone), el("a", { class: "ms-go alt", href: ST.root + "use/#try", text: G.done_b }), el("button", { type: "button", class: "ms-go alt", text: G.again, onclick: restart }));
  }
  function restart() { st.advice = null; st.alerted = st.heated = false; st.far = 0; st.app = "home"; if (chatApi) { chatApi.start(); } go(1); }

  new IntersectionObserver((es) => { seen = es[0].isIntersecting; ambSync(); }, { threshold: 0.4 }).observe(fig);
  go(0); applyMode(); // maybeLoad() fires when the mission comes near the screen
}
