/* Root-zone explorer controls. The numbers and the table work on every device;
   the 3D scene (scene.js, with three.js) loads only when the section is near the screen
   and the device can afford it. See scene.js for the power tiers. */
import { model, TABLE3 } from "./model.js";

const root = document.getElementById("rz");
if (root) {
  const S = JSON.parse(document.getElementById("strings").textContent).js.rz;
  const lang = document.documentElement.lang;
  const nf = (v, d = 1) => new Intl.NumberFormat(lang === "ar" ? "ar-AE-u-nu-latn" : lang, { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const $ = (s) => root.querySelector(s);

  const ecRange = $("#rz-ec"), ecOut = $("#rz-ec-out"), wOut = $("#rz-w-out");
  let ecw = 6.2, row = 1, scene = null, loading = false;

  function render() {
    const m = model(ecw, row);
    ecRange.value = ecw;
    ecOut.textContent = nf(ecw);
    wOut.textContent = fill(S.water, { pct: nf(m.applied - 100, 0) });
    $("#rz-soil").textContent = nf(m.ece);
    $("#rz-yield").textContent = fill(S.harvest, { pct: nf(Math.round(m.yieldPct), 0) });
    $("#rz-yield-bar").style.inlineSize = m.yieldPct.toFixed(1) + "%";
    root.dataset.band = m.yieldPct >= 90 ? "good" : m.yieldPct >= 75 ? "mid" : "bad";
    m.layers.forEach((v, i) => {
      $(`#rz-l${i}`).textContent = nf(v);
      $(`#rz-b${i}`).style.inlineSize = Math.min(100, (v / 32) * 100).toFixed(1) + "%";
    });
    $("#rz-drain").textContent = nf(m.drain);
    $("#rz-live").textContent = fill(S.summary, { ecw: nf(ecw), pct: nf(m.applied - 100, 0), ece: nf(m.ece), y: nf(Math.round(m.yieldPct), 0) });
    $("[data-w='-1']").disabled = row === 0;
    $("[data-w='1']").disabled = row === TABLE3.length - 1;
    if (scene) scene.set(ecw, row);
  }

  ecRange.addEventListener("input", () => { ecw = +ecRange.value; render(); });
  root.querySelectorAll("[data-ec]").forEach((b) => b.addEventListener("click", () => {
    ecw = Math.round(Math.min(15, Math.max(0.5, ecw + +b.dataset.ec * 0.5)) * 10) / 10; render();
  }));
  root.querySelectorAll("[data-w]").forEach((b) => b.addEventListener("click", () => {
    row = Math.min(TABLE3.length - 1, Math.max(0, row + +b.dataset.w)); render();
  }));
  render();

  // Fit the card (title through the details) on one screen: the picture takes what is left.
  const canvasBox = $(".rz-canvas"), topbar = document.querySelector(".topbar");
  function fit() {
    canvasBox.style.maxBlockSize = "";
    if (window.matchMedia("(min-width: 900px)").matches) return; // CSS handles two columns
    const avail = window.innerHeight - (topbar ? topbar.getBoundingClientRect().height : 0) - 16;
    const cs = getComputedStyle(root);
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const top = $(".rz-head").getBoundingClientRect().top, bottom = $(".rz-side").getBoundingClientRect().bottom;
    const rest = bottom - top - canvasBox.getBoundingClientRect().height;
    canvasBox.style.maxBlockSize = Math.max(170, Math.floor(avail - pad - rest)) + "px";
  }
  fit();
  window.addEventListener("resize", fit);
  if (document.fonts) document.fonts.ready.then(fit);
  root.querySelector(".xp").addEventListener("toggle", fit);

  // ----- 3D, only if worth it -----
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const conn = navigator.connection || {};
  const gl = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (_) { return false; } })();
  const saved = localStorage.getItem("rz-mode");           // "image" | "3d" (the reader's choice)
  const want3d = gl && (saved ? saved === "3d" : !conn.saveData);
  root.classList.add(want3d ? "rz-3d" : "rz-img");
  const modeBtn = $("#rz-mode");
  modeBtn.hidden = !gl;
  modeBtn.textContent = want3d ? S.to_image : S.to_3d;
  modeBtn.addEventListener("click", () => {
    localStorage.setItem("rz-mode", root.classList.contains("rz-3d") ? "image" : "3d");
    location.reload();
  });

  if (want3d) {
    const io = new IntersectionObserver(async (es) => {
      if (!es.some((e) => e.isIntersecting) || loading) return;
      loading = true; io.disconnect();
      try {
        const { mount } = await import("./scene.js");
        scene = mount(root, S, { ecw, row });
        if (!scene) { root.classList.replace("rz-3d", "rz-img"); return; }
        scene.start();
        root.classList.add("rz-ready");
        if (reduce) scene.pause(true);
        wireCamera();
      } catch (e) {
        root.classList.replace("rz-3d", "rz-img");
      }
    }, { rootMargin: "400px 0px" });
    io.observe(root);
  }

  function wireCamera() {
    const cam = $(".rz-cam");
    cam.hidden = false;
    const pause = $("#rz-pause");
    const setPause = (p) => { scene.pause(p); pause.setAttribute("aria-pressed", String(p)); const l = p ? S.play : S.pause; pause.setAttribute("aria-label", l); pause.title = l; };
    setPause(scene.paused);
    pause.addEventListener("click", () => setPause(!scene.paused));
    cam.querySelectorAll("[data-cam]").forEach((b) => b.addEventListener("click", () => {
      const [k, v] = b.dataset.cam.split(":");
      if (k === "rot") scene.rotate(+v);
      else if (k === "zoom") scene.zoom(+v);
      else if (k === "view") scene.view(v);
      else scene.reset();
    }));
    // Keyboard on the picture: arrows rotate, + and - zoom, 0 resets.
    const box = $(".rz-canvas");
    box.addEventListener("keydown", (e) => {
      const rtl = document.dir === "rtl";
      const map = { ArrowLeft: () => scene.rotate(rtl ? 1 : -1), ArrowRight: () => scene.rotate(rtl ? -1 : 1),
        "+": () => scene.zoom(0.85), "=": () => scene.zoom(0.85), "-": () => scene.zoom(1.18), "0": () => scene.reset() };
      if (map[e.key]) { e.preventDefault(); map[e.key](); }
    });
  }
}
