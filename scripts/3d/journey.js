/* The journey on the proof page: from space to the roots.
   Six chapters: Earth, the UAE (earth.js), Liwa, many farms (ground.js), the palms and the roots (a drawing, scene.js).
   Without 3D (no WebGL, Lite mode, reduced motion, slow data, or the reader's choice) the chapters are
   plain cards with still pictures, and the root-zone controls still work (rz/ui.js).
   With 3D, this file:
   - loads the three pictures one after the other, only when the journey comes near the screen;
   - turns scrolling into a progress value v (0 at chapter 1 .. 5 at chapter 6). The text has its own column (its own space below
     the picture on narrow screens) and never covers the picture. While a card is being read, v stands still;
   - chapter buttons 1-6, arrow keys (up/down: chapters, left/right: turn), drag to turn in the drawing, pause;
   - shows on the picture where it comes from, or "Drawing", and a haze where the real pictures end and the drawing begins;
   - passes the root-zone numbers to the scene.
   Source file; copied to site/assets/journey/journey.js by scripts/3d/build.sh. */
const S = JSON.parse(document.getElementById("strings").textContent);
const J = S.js.jr, $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const root = $("#journey");
if (root) init();

function gpu() { return window.__gpu ? window.__gpu() : "ok"; }   // "ok" | "soft" | "none", from the page head
function say(t) { const l = $("#rz-live"); if (l) { l.textContent = ""; setTimeout(() => { l.textContent = t; }, 30); } }

function init() {
  const html = document.documentElement;
  const stage = $(".jr-stage", root), haze = $(".jr-haze", root), tag = $("#jr-label"), ui = $(".jr-ui", root);
  const steps = $$(".jr-step", root), modeBtn = $("#jr-mode"), pauseBtn = $("#jr-pause");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const canGL = gpu() !== "none";
  let saved = null; // the reader's own choice (see readChoice), set once the tier rules below are defined
  // Two tiers, chosen by what the device and the connection can carry (not by screen size):
  // high = the WebGL journey; light = still pictures and the 2D fork (rz/fork2d.js), same story.
  // Light when: no real graphics chip, Lite mode, reduced motion, Save-Data, a 2G/3G connection, under 4 GB of memory
  // or under 4 processor cores. The reader can still switch with the 3D/pictures button.
  const conn = navigator.connection || {};
  const lightTier = () => html.classList.contains("lite") || gpu() === "soft" || reduce.matches || !!conn.saveData
    || /(^|-)(2g|3g)$/.test(conn.effectiveType || "")
    || (navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) < 4;
  // A saved choice is honoured for 30 days. A "still pictures" choice saved by an older version of this page (a bare
  // string with no date) is dropped once on a device that qualifies for 3D, so a single stray tap can never lock a
  // capable visitor out of the scene for good.
  function readChoice() {
    let v = null;
    try { v = localStorage.getItem("jr-mode"); } catch (_) { return null; }
    if (!v) return null;
    try {
      const o = JSON.parse(v);
      if (o && (o.m === "3d" || o.m === "img") && Date.now() - o.t < 30 * 864e5) return o.m;
      localStorage.removeItem("jr-mode"); return null;
    } catch (_) {
      if (v === "img" && canGL && !lightTier()) { localStorage.removeItem("jr-mode"); return null; }
      return v === "3d" || v === "img" ? v : null;
    }
  }
  saved = readChoice();
  root.dataset.tier = canGL && !lightTier() ? "high" : "light";
  let want3d = canGL && (saved ? saved === "3d" : !lightTier());
  const LAST = steps.length - 1, SWAP = 3.35, DRAWN = 4;   // SWAP: the real pictures end, inside the haze. DRAWN: first chapter that is a drawing
  let scene = null, loading = null, earth = null, ground = null, v = 0, u = 0, chapter = -1, near = false;

  // ---------- mode ----------
  function setMode(on, remember) {
    want3d = on && canGL;
    if (remember) { saved = want3d ? "3d" : "img"; try { localStorage.setItem("jr-mode", JSON.stringify({ m: saved, t: Date.now() })); } catch (_) {} }
    root.classList.toggle("jr-3d", want3d);
    ui.hidden = !want3d;
    if (modeBtn) {
      modeBtn.hidden = !canGL; modeBtn.textContent = want3d ? J.to_img : J.to_3d;
      // On a device that qualifies for 3D, the way back into the scene is a clear invitation, not a small settings link.
      const invite = !want3d && root.dataset.tier === "high";
      modeBtn.className = invite ? "btn btn-primary jr-mode jr-mode-cta" : "btn-small btn-ghost jr-mode";
    }
    if (want3d) { maybeLoad(); onScroll(); }
    seen();
  }
  // each picture only works while it can be seen
  function seen() {
    const on = want3d && near;
    if (earth) earth.setVisible(on && v < 1.7, !on || v > 2.2);
    if (ground) ground.setVisible(on && v > 0.8 && v < SWAP);
    if (scene) scene.setVisible(on && v > SWAP - 0.2);
  }
  modeBtn && modeBtn.addEventListener("click", () => {
    setMode(!want3d, true);
    if (want3d) root.scrollIntoView({ block: "start", behavior: "instant" });
  });
  window.addEventListener("litechange", (e) => { root.dataset.tier = canGL && !lightTier() ? "high" : "light"; if (e.detail.lite && want3d && !saved) setMode(false, false); });
  window.addEventListener("themechange", (e) => scene && scene.setTheme(e.detail.night));

  // 3D is too slow here, or the graphics stopped: show the pictures, and stay at the chapter the reader is in.
  function trouble(why) {
    if (!want3d || (why === "slow" && saved === "3d")) return;   // the reader asked for 3D: keep it, at the lower quality
    const ch = Math.max(0, chapter), was = near;
    if (scene && why === "lost") { scene.canvas.remove(); scene = null; loading = null; }
    root.dataset.tier = "light"; setMode(false, false);
    if (was && scrollY > root.offsetTop) steps[ch].scrollIntoView({ block: "start", behavior: "instant" });
    say(J.trouble);
  }

  // ---------- loading the scene when it comes near ----------
  function maybeLoad() {
    if (!want3d || !near || scene || loading) return;
    const ver = new URL(import.meta.url).search, stills = /[?&]stills\b/.test(location.search);
    root.classList.add("jr-loading");
    const load = (name) => import(new URL(`./${name}.js` + ver, import.meta.url).href), light = root.dataset.tier !== "high";
    const give = () => { root.classList.remove("jr-loading"); setMode(false, false); if (modeBtn) modeBtn.hidden = true; };
    const text = { uae: J.uae, dhafra: J.dhafra, liwa: J.liwa }, still = reduce.matches;
    const late = setTimeout(() => { if (!scene && want3d && !saved) trouble("slow"); }, 25000);   // a slow line: do not leave the reader waiting
    loading = load("earth").then((m) => earth || m.mountEarth(stage, { base: S.base + "assets/journey/", text, still, stills }))
      .then((e) => {
        if (e) { earth = e; window.__earth = e; root.classList.remove("jr-loading"); e.set(Math.min(2, v)); e.now(); seen(); }
        return load("ground").then((m) => ground || m.mountGround(stage, { base: S.base, text, still, stills, light }));
      })
      .then((g) => { ground = g; window.__ground = g; g.set(v); g.now(); seen(); return load("scene"); })
      .then((m) => m.mount(stage, {
        night: html.dataset.theme === "night",
        ecw: +($("#rz") || {}).dataset?.ecw || 6.2, row: +(($("#rz") || {}).dataset?.row ?? 1),
        onTrouble: trouble, paused: false, stills,
        text: { usual: J.fork_usual, advisor: J.fork_adv, refer: J.fork_refer, harvest: S.js.rz.harvest, sent: "6.2", back: J.back },
      }))
      .then((s) => {
        clearTimeout(late); root.classList.remove("jr-loading");
        if (!s) return give();
        scene = s; window.__jr = s;
        s.setProgress(u); s.start(); if (pauseBtn.getAttribute("aria-pressed") === "true") s.pause(true); seen();
      })
      .catch((e) => { clearTimeout(late); console.warn("journey:", e); give(); });
  }
  new IntersectionObserver((es) => {
    near = es[0].isIntersecting;
    maybeLoad(); seen();
  }, { rootMargin: "100% 0px" }).observe(root);

  // ---------- scroll -> progress ----------
  // Each chapter holds its view over a stretch of scrolling, from a (the card has just settled) to b (the end of the card has been seen).
  // Beside the picture a card settles in the middle of the screen; under it (narrow screens) it settles at the top of the text space.
  const beside = matchMedia("(min-width: 1000px)");
  function anchors() {
    const top = parseFloat(getComputedStyle(stage).top) || 0, h = innerHeight, from = beside.matches ? top : top + stage.offsetHeight, room = h - from;
    return steps.map((st) => {
      const c = $(".jr-card", st).getBoundingClientRect(), t = scrollY + c.top, hold = room * 0.12;
      if (c.height > room - 24) return { a: t - from - 12, at: t - from - 12, b: t + c.height - h + 12 };
      const at = beside.matches ? t - from - (room - c.height) / 2 : t - from - 12;
      return { a: at - hold, at, b: at + hold };
    });
  }
  function onScroll() {
    if (!want3d) return;
    const a = anchors(), y = scrollY;
    v = LAST;
    for (let i = 0; i <= LAST; i++) {
      if (y <= a[i].b) { v = i === 0 || y >= a[i].a ? i : i - 1 + (y - a[i - 1].b) / Math.max(1, a[i].a - a[i - 1].b); break; }
    }
    u = v <= SWAP ? 0.75 : v < DRAWN ? 0.75 + (v - SWAP) / (DRAWN - SWAP) * 1.25 : v - 2;
    if (scene) scene.setProgress(u);
    if (earth) earth.set(Math.min(2, v));
    if (ground) ground.set(v);
    seen();
    haze.style.opacity = Math.max(0, Math.min(1, 1.5 - Math.abs(v - SWAP) / 0.11)).toFixed(3);
    tag.textContent = v > SWAP ? J.drawing : J.from[Math.round(Math.min(3, v))];
    const ch = Math.min(LAST, Math.round(v));
    if (ch !== chapter) {
      chapter = ch; root.classList.toggle("jr-turns", ch >= DRAWN);
      $$("[data-go]", ui).forEach((b) => b.setAttribute("aria-current", String(+b.dataset.go === ch)));
    }
  }
  let ticking = false;
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; onScroll(); }); } }, { passive: true });
  addEventListener("resize", onScroll, { passive: true });

  // Keys step from the chapter the reader is heading to, not from where a smooth scroll has got to,
  // so pressing down twice quickly (or on a slow device) always moves two chapters.
  let target = -1, targetT = 0;
  const from = () => (performance.now() - targetT < 1600 ? target : chapter);
  function go(ch, focusCard) {
    ch = Math.max(0, Math.min(LAST, ch));
    target = ch; targetT = performance.now();
    const y = anchors()[ch].at;
    scrollTo({ top: y, behavior: reduce.matches ? "instant" : "smooth" });
    say(J.chapter.replace("{n}", ch + 1).replace("{t}", J.titles[ch]));
    if (focusCard) { const h = $("h3", steps[ch]); h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }

  // ---------- controls ----------
  $$("[data-go]", ui).forEach((b) => b.addEventListener("click", () => go(+b.dataset.go, false)));
  $$("[data-orbit]", ui).forEach((b) => b.addEventListener("click", () => scene && scene.orbitBy(+b.dataset.orbit * 0.35)));
  pauseBtn.addEventListener("click", () => {
    const p = pauseBtn.getAttribute("aria-pressed") !== "true"; if (scene) scene.pause(p); if (earth) earth.pause(p);
    pauseBtn.setAttribute("aria-pressed", String(p));
    const t = p ? S.js.rz.play : S.js.rz.pause; pauseBtn.setAttribute("aria-label", t); pauseBtn.title = t;
  });
  // Arrow keys work while focus is in the journey, except in form fields (sliders and radios keep their own keys).
  root.addEventListener("keydown", (e) => {
    if (!want3d || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest("input, select, textarea, [contenteditable], details")) return;
    const rtl = document.dir === "rtl";
    if (e.key === "ArrowDown") { go(from() + 1, true); e.preventDefault(); }
    else if (e.key === "ArrowUp") { go(from() - 1, true); e.preventDefault(); }
    else if (e.key === "+" || e.key === "=" || e.key === "-") {
      if (scene) scene.zoomBy(e.key === "-" ? 1.15 : 1 / 1.15);
      e.preventDefault();
    }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (scene) scene.orbitBy(((e.key === "ArrowLeft") !== rtl ? -1 : 1) * 0.2);
      e.preventDefault();
    }
  });
  // Drag to turn. Touch: sideways drags turn, up-down drags still scroll the page (touch-action: pan-y).
  let drag = null;
  stage.addEventListener("pointerdown", (e) => { if (e.button === 0 && chapter >= DRAWN) { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; stage.setPointerCapture(e.pointerId); } });
  stage.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id || !scene) return;
    const dx = e.clientX - drag.x, dy = e.pointerType === "mouse" ? e.clientY - drag.y : 0;
    drag.x = e.clientX; drag.y = e.clientY;
    scene.orbitBy(-dx * 0.006, dy * 0.004);
  });
  const end = () => { drag = null; };
  stage.addEventListener("pointerup", end); stage.addEventListener("pointercancel", end);
  stage.addEventListener("dblclick", () => scene && scene.resetOrbit());
  // Zoom: pinch on a trackpad (the browser sends it as ctrl + wheel), two-finger pinch on touch, + and - keys.
  stage.addEventListener("wheel", (e) => {
    if (!e.ctrlKey || !scene) return;
    e.preventDefault(); scene.zoomBy(Math.exp(e.deltaY * 0.01));
  }, { passive: false });
  const touches = new Map(); let pinch = 0;
  stage.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") touches.set(e.pointerId, e); });
  stage.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch" || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, e);
    if (touches.size === 2 && scene) {
      const [a, b] = [...touches.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinch) scene.zoomBy(pinch / d);
      pinch = d;
    }
  });
  const unpinch = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = 0; };
  stage.addEventListener("pointerup", unpinch); stage.addEventListener("pointercancel", unpinch);

  // root-zone numbers from rz/ui.js
  addEventListener("rz-change", (e) => scene && scene.setRZ(e.detail.ecw, e.detail.row));

  setMode(want3d, false);
}
