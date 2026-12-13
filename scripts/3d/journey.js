/* The journey on the proof page: from space to the roots.
   Without 3D (no WebGL, Lite mode, reduced motion, slow data, or the reader's choice) the four chapters are
   plain cards with still pictures, and the root-zone controls still work (rz/ui.js).
   With 3D, this file:
   - loads three.js and the scene (scene.js) only when the journey comes near the screen;
   - turns scrolling into a progress value u (0 at chapter 1 .. 3 at chapter 4), so each card sits on its view;
   - chapter buttons 1-4, arrow keys (up/down: chapters, left/right: turn), drag to turn, pause;
   - shows "Real satellite data" or "Drawing" on the picture, and a haze where one becomes the other;
   - passes the layer choice (photo, plants, change) and the root-zone numbers to the scene.
   Source file; copied to site/assets/journey/journey.js by scripts/3d/build.sh. */
const S = JSON.parse(document.getElementById("strings").textContent);
const J = S.js.jr, $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const root = $("#journey");
if (root) init();

function webgl() {
  try { const c = document.createElement("canvas"); return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"))); }
  catch (_) { return false; }
}
function say(t) { const l = $("#rz-live"); if (l) { l.textContent = ""; setTimeout(() => { l.textContent = t; }, 30); } }

function init() {
  const html = document.documentElement;
  const stage = $(".jr-stage", root), haze = $(".jr-haze", root), tag = $("#jr-label"), ui = $(".jr-ui", root);
  const steps = $$(".jr-step", root), modeBtn = $("#jr-mode"), pauseBtn = $("#jr-pause");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const canGL = webgl();
  let saved = null; // the reader's own choice (see readChoice), set once the tier rules below are defined
  // Two tiers, chosen by what the device and the connection can carry (not by screen size):
  // high = the WebGL journey; light = still pictures and the 2D fork (rz/fork2d.js), same story.
  // Light when: Lite mode, reduced motion, Save-Data, a 2G/3G connection, under 4 GB of memory
  // or under 4 processor cores. The reader can still switch with the 3D/pictures button.
  const conn = navigator.connection || {};
  const lightTier = () => html.classList.contains("lite") || reduce.matches || !!conn.saveData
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
  let scene = null, loading = null, u = 0, chapter = -1, near = false;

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
    if (scene) scene.setVisible(want3d && near);
  }
  modeBtn && modeBtn.addEventListener("click", () => {
    setMode(!want3d, true);
    if (want3d) root.scrollIntoView({ block: "start", behavior: "instant" });
  });
  window.addEventListener("litechange", (e) => { root.dataset.tier = canGL && !lightTier() ? "high" : "light"; if (e.detail.lite && want3d && !saved) setMode(false, false); });
  window.addEventListener("themechange", (e) => scene && scene.setTheme(e.detail.night));

  // ---------- loading the scene when it comes near ----------
  function maybeLoad() {
    if (!want3d || !near || scene || loading) return;
    const v = new URL(import.meta.url).search;
    root.classList.add("jr-loading");
    loading = import(new URL("./scene.js" + v, import.meta.url).href)
      .then((m) => m.mount(stage, {
        dataBase: S.base + "maps/liwa/journey/",
        blocksUrl: S.base + "dash/blocks.json",
        night: html.dataset.theme === "night",
        ecw: +($("#rz") || {}).dataset?.ecw || 6.2, row: +(($("#rz") || {}).dataset?.row ?? 1),
        paused: false, stills: /[?&]stills\b/.test(location.search),
        text: { usual: J.fork_usual, advisor: J.fork_adv, refer: J.fork_refer },
      }))
      .then((s) => {
        root.classList.remove("jr-loading");
        if (!s) { setMode(false, false); if (modeBtn) modeBtn.hidden = true; return; }
        scene = s; window.__jr = s;
        const checked = $('input[name="jr-layer"]:checked', root);
        if (checked && checked.value !== "sat") s.setLayer(checked.value);
        s.setProgress(u); s.start(); s.setVisible(want3d && near);
      })
      .catch(() => { root.classList.remove("jr-loading"); setMode(false, false); if (modeBtn) modeBtn.hidden = true; });
  }
  new IntersectionObserver((es) => {
    near = es[0].isIntersecting;
    maybeLoad();
    if (scene) scene.setVisible(want3d && near);
  }, { rootMargin: "100% 0px" }).observe(root);

  // ---------- scroll -> progress ----------
  // Each chapter has an anchor: the scroll position where its card is in the middle of the screen.
  // On phones the cards sit at the bottom: the anchor is where the whole card has just come into view.
  const phone = matchMedia("(max-width: 640px)");
  function anchors() {
    const mid = innerHeight / 2;
    return steps.map((st) => {
      const c = $(".jr-card", st).getBoundingClientRect();
      return phone.matches ? scrollY + c.bottom - (innerHeight - 84) : scrollY + c.top + c.height / 2 - mid;
    });
  }
  function onScroll() {
    if (!want3d) return;
    const a = anchors(), y = scrollY;
    let v;
    if (y <= a[0]) v = 0;
    else if (y >= a[3]) v = 3;
    else for (let i = 0; i < 3; i++) if (y < a[i + 1]) { v = i + (y - a[i]) / (a[i + 1] - a[i]); break; }
    u = v;
    if (scene) scene.setProgress(u);
    haze.style.opacity = String(Math.max(0, 1 - Math.abs(u - 0.75) / 0.13).toFixed(3));
    tag.textContent = u < 0.75 ? J.real : J.drawing;
    const ch = Math.min(3, Math.round(u));
    if (ch !== chapter) {
      chapter = ch;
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
    ch = Math.max(0, Math.min(3, ch));
    target = ch; targetT = performance.now();
    const y = anchors()[ch];
    scrollTo({ top: y, behavior: reduce.matches ? "instant" : "smooth" });
    say(J.chapter.replace("{n}", ch + 1).replace("{t}", J.titles[ch]));
    if (focusCard) { const h = $("h3", steps[ch]); h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }

  // ---------- controls ----------
  $$("[data-go]", ui).forEach((b) => b.addEventListener("click", () => go(+b.dataset.go, false)));
  $$("[data-orbit]", ui).forEach((b) => b.addEventListener("click", () => scene && scene.orbitBy(+b.dataset.orbit * 0.35)));
  pauseBtn.addEventListener("click", () => {
    if (!scene) return;
    const p = !scene.paused; scene.pause(p);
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
  stage.addEventListener("pointerdown", (e) => { if (e.button === 0) { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; stage.setPointerCapture(e.pointerId); } });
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

  // layers (chapter 1)
  $$('input[name="jr-layer"]', root).forEach((r) => r.addEventListener("change", () => {
    if (!r.checked) return;
    $("#jr-legend").textContent = r.dataset.lg;
    if (scene) scene.setLayer(r.value);
    say(S.js.lm["live_" + r.value]);
  }));
  // root-zone numbers from rz/ui.js
  addEventListener("rz-change", (e) => scene && scene.setRZ(e.detail.ecw, e.detail.row));

  setMode(want3d, false);
}
