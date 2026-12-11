/* Root-zone controls (chapter 4 of the journey on the proof page).
   The numbers and the table work on every device, with or without 3D. When the 3D journey
   is running it listens for "rz-change" and redraws the soil, roots, water and salt. */
import { model, TABLE3 } from "./model.js";

const root = document.getElementById("rz");
if (root) {
  const S = JSON.parse(document.getElementById("strings").textContent).js.rz;
  const lang = document.documentElement.lang;
  const nf = (v, d = 1) => new Intl.NumberFormat(lang === "ar" ? "ar-AE-u-nu-latn" : lang, { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const $ = (s) => root.querySelector(s);

  const ecRange = $("#rz-ec"), ecOut = $("#rz-ec-out"), wOut = $("#rz-w-out");
  let ecw = 6.2, row = 1;

  function render(announce = true) {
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
    if (announce) $("#rz-live").textContent = fill(S.summary, { ecw: nf(ecw), pct: nf(m.applied - 100, 0), ece: nf(m.ece), y: nf(Math.round(m.yieldPct), 0) });
    $("[data-w='-1']").disabled = row === 0;
    $("[data-w='1']").disabled = row === TABLE3.length - 1;
    root.dataset.ecw = ecw; root.dataset.row = row;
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
