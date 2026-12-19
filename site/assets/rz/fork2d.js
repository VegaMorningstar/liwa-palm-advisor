/* The fork in the root zone, drawn in 2D: the light tier of chapter 4 (no WebGL needed).
   Same story as the 3D fork: two soil columns side by side, the usual watering on one side and
   what the advisor would send on the other. Each column shows, from the FAO-29 model (model.js):
   - the water put on (bar height = applied water as % of crop water use);
   - salt in the four root-zone quarters (paler, more crystals = saltier soil, ECe);
   - the water that drains below the roots (arrow width = leaching fraction).
   Drops fall while it is on screen; under reduced motion or Lite mode it is a still drawing.
   It is decoration for the numbers beside it, which carry the same facts for screen readers
   (the canvas is aria-hidden). Self-contained: copy this file and model.js to reuse it. */
export function fork2d(canvas, labels) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const html = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const still = () => reduce.matches || html.classList.contains("lite");
  const W = 600, H = 300, PAD = 14, GAP = 24, CW = (W - 2 * PAD - GAP) / 2;
  const TOP = 64, SOIL = 150, BOT = TOP + SOIL;
  let sides = null, raf = 0, onScreen = false, t0 = performance.now();

  function size() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const css = (n, f) => getComputedStyle(html).getPropertyValue(n).trim() || f;
  // soil colour: warm sand when fresh, paler and greyer as salt (ECe, dS/m) builds up
  function soilCol(ece, night) {
    const k = Math.min(1, ece / 20);
    const a = night ? [92, 74, 60] : [196, 140, 88], b = night ? [168, 160, 150] : [236, 228, 214];
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;
  }
  function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

  function frame(now) {
    if (!sides) return;
    const night = html.dataset.theme === "night", rtl = document.dir === "rtl";
    const ink = css("--ink", "#2A1D14"), water = css("--water", "#3F93B5"), soft = css("--ink-soft", "#5B4636");
    ctx.clearRect(0, 0, W, H);
    const t = (now - t0) / 1000;
    sides.forEach((s, i) => {
      const x = PAD + (rtl ? 1 - i : i) * (CW + GAP);
      // heading
      ctx.fillStyle = ink; ctx.font = "600 15px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.fillText(s.label, x + CW / 2, 18);
      // water put on: a bar above the soil, full width = 145% of crop use
      const wpx = (CW - 20) * Math.min(1, s.m.applied / 145);
      ctx.fillStyle = water; ctx.globalAlpha = 0.85;
      ctx.fillRect(x + 10, 30, wpx, 10);
      ctx.globalAlpha = 0.35; ctx.fillRect(x + 10 + (CW - 20) * (100 / 145), 26, 2, 18); ctx.globalAlpha = 1;
      // soil quarters
      s.m.layers.forEach((ece, q) => {
        const y = TOP + q * SOIL / 4;
        ctx.fillStyle = soilCol(ece, night); ctx.fillRect(x, y, CW, SOIL / 4);
        const r = rnd(97 + q * 13 + i * 7), n = Math.round(Math.min(60, ece * 2.2));
        ctx.fillStyle = night ? "rgba(255,250,240,.75)" : "rgba(255,255,255,.9)";
        for (let k = 0; k < n; k++) ctx.fillRect(x + 4 + r() * (CW - 8), y + 3 + r() * (SOIL / 4 - 6), 2.2, 2.2);
      });
      ctx.strokeStyle = night ? "rgba(255,255,255,.18)" : "rgba(60,35,15,.25)"; ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, TOP + 0.5, CW - 1, SOIL - 1);
      // a palm and its roots in the middle of the column
      const cx = x + CW / 2;
      ctx.strokeStyle = night ? "#7a5a40" : "#6E4E33"; ctx.lineWidth = 5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(cx, TOP); ctx.lineTo(cx, TOP - 16); ctx.stroke();
      // the crown: green and full, or yellow-brown and hanging, by the model's harvest (50..90 % over the whole range, as in the 3D scene)
      const v = Math.max(0, Math.min(1, (s.m.yieldPct / 100 - 0.5) / 0.4)), hue = v > 0.5 ? 42 + (v - 0.5) * 130 : 28 + v * 28;
      ctx.lineWidth = 3.4; ctx.strokeStyle = `hsl(${hue} 55% ${night ? 50 : 38}%)`;
      for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(cx, TOP - 16); ctx.quadraticCurveTo(cx + k * 7, TOP - 27 + (1 - v) * 5, cx + k * 11, TOP - 17 + Math.abs(k) * 2.4 + (1 - v) * 5); ctx.stroke(); }
      ctx.lineWidth = 1.6; ctx.strokeStyle = night ? "rgba(230,210,180,.6)" : "rgba(90,60,30,.55)";
      for (let k = -3; k <= 3; k++) {
        ctx.beginPath(); ctx.moveTo(cx, TOP + 2);
        ctx.quadraticCurveTo(cx + k * 12, TOP + 40, cx + k * 22, TOP + SOIL * (0.55 + 0.08 * (3 - Math.abs(k))));
        ctx.stroke();
      }
      // falling drops: more water, more drops; they slow and fade with depth as roots take it up
      ctx.fillStyle = water;
      const nd = Math.round(6 + (s.m.applied - 100) * 0.5);
      for (let k = 0; k < nd; k++) {
        const ph = still() ? (k * 0.37) % 1 : ((t * 0.35 + k * 0.137) % 1);
        const y = TOP + ph * (SOIL + 30), dx = x + 12 + ((k * 53) % (CW - 24));
        ctx.globalAlpha = Math.max(0, 1 - ph * (1 - s.m.lf) * 1.4);
        ctx.beginPath(); ctx.arc(dx, y, 2.6, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
      // water below the roots
      const aw = 4 + s.m.lf * 60;
      ctx.fillStyle = water; ctx.globalAlpha = 0.8;
      ctx.beginPath(); ctx.moveTo(cx - aw / 2, BOT + 6); ctx.lineTo(cx + aw / 2, BOT + 6); ctx.lineTo(cx + aw / 2, BOT + 26);
      ctx.lineTo(cx + aw / 2 + 6, BOT + 26); ctx.lineTo(cx, BOT + 40); ctx.lineTo(cx - aw / 2 - 6, BOT + 26); ctx.lineTo(cx - aw / 2, BOT + 26);
      ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = soft; ctx.font = "13px system-ui, sans-serif";
      ctx.fillText(s.foot, cx, H - 12);
    });
    if (!still() && onScreen) raf = requestAnimationFrame(frame);
  }
  function kick() { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); }
  new IntersectionObserver((es) => { onScreen = es[0].isIntersecting; if (onScreen) kick(); }).observe(canvas);
  addEventListener("themechange", kick); addEventListener("litechange", kick); reduce.addEventListener("change", kick);
  size();
  return {
    // m, a: model() results for the usual and the advisor side; foot: short captions under each column
    update(m, a, foot) {
      sides = [{ m, label: labels.usual, foot: foot[0] }, { m: a, label: labels.adv, foot: foot[1] }];
      kick();
    },
  };
}
