/* Root-zone controls (chapter 4 of the journey on the proof page).
   The numbers and the table work on every device, with or without 3D. When the 3D journey
   is running it listens for "rz-change" and redraws the soil, roots, water and salt.
   Without 3D (the light tier) fork2d.js draws the same fork in 2D next to the numbers. */
import { model, TABLE3, advisorWater } from "./model.js";
import { fork2d } from "./fork2d.js";

const root = document.getElementById("rz");
if (root) {
  const S = JSON.parse(document.getElementById("strings").textContent).js.rz;
  const lang = document.documentElement.lang;
  const nf = (v, d = 1) => new Intl.NumberFormat(lang === "ar" ? "ar-AE-u-nu-latn" : lang, { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const $ = (s) => root.querySelector(s);

  const ecRange = $("#rz-ec"), ecOut = $("#rz-ec-out"), wOut = $("#rz-w-out");
  let ecw = 6.2, row = 1;
  const cv = $("#rz-fork2d"), belowT = $("#rz-u-below").previousElementSibling.textContent;
  const f2 = cv && fork2d(cv, { usual: $(".rz-usual .rz-side-t").textContent, adv: $(".rz-adv .rz-side-t").textContent });
  if (f2) { cv.hidden = false; root.classList.add("has-f2"); }

  // Two sides: usual watering (the reader's extra-water setting) and what the advisor would send.
  function side(m, p) {
    $(`#rz-${p}-w`).textContent = fill(S.water, { pct: nf(m.applied - 100, 0) });
    $(`#rz-${p}-below`).textContent = nf(m.lf * 100, 0) + "%";
    const yl = $(p === "u" ? "#rz-yield" : "#rz-a-yield"), bar = $(p === "u" ? "#rz-yield-bar" : "#rz-a-bar");
    tween(p === "u" ? $("#rz-soil") : $("#rz-a-soil"), m.ece, 1);
    tween(yl, Math.round(m.yieldPct), 0, "%");
    bar.style.inlineSize = m.yieldPct.toFixed(1) + "%";
  }
  // Numbers count to their new value instead of jumping (instant when reduced motion is asked for).
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function tween(el, to, d, suffix = "") {
    const from = el.dataset.v === undefined ? to : +el.dataset.v;
    el.dataset.v = to;
    if (reduce.matches || from === to) { el.textContent = nf(to, d) + suffix; return; }
    const t0 = performance.now(), dur = 260;
    cancelAnimationFrame(el._raf);
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = nf(from + (to - from) * e, d) + suffix;
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }

  function render(announce = true) {
    const m = model(ecw, row), adv = advisorWater(ecw), a = model(ecw, adv.row);
    ecRange.value = ecw;
    ecOut.textContent = nf(ecw);
    wOut.textContent = fill(S.water, { pct: nf(m.applied - 100, 0) });
    side(m, "u"); side(a, "a");
    root.dataset.band = m.yieldPct >= 90 ? "good" : m.yieldPct >= 75 ? "mid" : "bad";
    // what the advisor side means at this salt level
    const note = $("#rz-adv-note");
    const step = Math.round(a.applied - 100);
    const stepNote = adv.band > 0 && Math.abs(step - adv.pct) > 1 ? fill(S.adv_step, { pct: nf(adv.pct, 0), step: nf(step, 0) }) : "";
    const msg = adv.refer ? S.adv_refer : adv.band === 0 ? S.adv_none : [adv.capped ? S.adv_capped : "", stepNote].filter(Boolean).join(" ");
    note.textContent = msg; note.hidden = !msg;
    root.dataset.refer = adv.refer ? "1" : "";
    m.layers.forEach((v, i) => {
      $(`#rz-l${i}`).textContent = nf(v);
      $(`#rz-b${i}`).style.inlineSize = Math.min(100, (v / 32) * 100).toFixed(1) + "%";
    });
    $("#rz-drain").textContent = nf(m.drain);
    if (announce) $("#rz-live").textContent = fill(S.summary, { ecw: nf(ecw), pct: nf(m.applied - 100, 0), ece: nf(m.ece), y: nf(Math.round(m.yieldPct), 0),
      apct: nf(a.applied - 100, 0), aece: nf(a.ece), ay: nf(Math.round(a.yieldPct), 0) });
    $("[data-w='-1']").disabled = row === 0;
    $("[data-w='1']").disabled = row === TABLE3.length - 1;
    root.dataset.ecw = ecw; root.dataset.row = row;
    if (f2) f2.update(m, a, [m, a].map((x) => belowT + ": " + nf(x.lf * 100, 0) + "%"));
    window.dispatchEvent(new CustomEvent("rz-change", { detail: { ecw, row } }));
  }

  ecRange.addEventListener("input", () => { ecw = +ecRange.value; render(); });
  root.querySelectorAll("[data-ec]").forEach((b) => b.addEventListener("click", () => {
    ecw = Math.round(Math.min(15, Math.max(0.5, ecw + +b.dataset.ec * 0.5)) * 10) / 10; render();
  }));
  root.querySelectorAll("[data-w]").forEach((b) => b.addEventListener("click", () => {
    row = Math.min(TABLE3.length - 1, Math.max(0, row + +b.dataset.w)); render();
  }));
  render(false);
}
