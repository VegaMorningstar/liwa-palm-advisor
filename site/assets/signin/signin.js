/* Owner sign-in page: device tabs, a browser choice on each device, and an animated walk-through of the install steps
   for each browser (.si-var: its own mock, steps and plan).
   The written steps are the guide (buttons: choosing one shows that step). The animation beside them is decoration: it plays
   only while it is on screen, stops when the tab is hidden, pauses on request (WCAG 2.2.2), and never plays by itself when
   the reader asks for reduced motion (then the steps change only by hand, without movement). */
const ST = JSON.parse(document.getElementById("strings").textContent), T = ST.si;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const still = matchMedia("(prefers-reduced-motion: reduce)");
const guide = $("#si-guide");

// ---------- "Next time, take me straight to sign in" (read by app.js on every page) ----------
const skip = $("#si-skip"), msg = $("#si-skip-msg");
try { skip.checked = localStorage.getItem("owner-direct") === "1"; } catch (_) {}
skip.addEventListener("change", () => {
  try { skip.checked ? localStorage.setItem("owner-direct", "1") : localStorage.removeItem("owner-direct"); } catch (_) {}
  msg.textContent = skip.checked ? T.skip_on : T.skip_off;
});

// ---------- which device is this? ----------
// ---------- and which browser? (the in-app names: Chrome on iPhone says CriOS, Edge says EdgiOS / Edg, Firefox FxiOS / Firefox) ----------
function myBrowser(dev) {
  const ua = navigator.userAgent;
  if (dev === "ios") return /CriOS|EdgiOS|FxiOS/.test(ua) ? "other" : "safari";
  if (dev === "and") return /SamsungBrowser/.test(ua) ? "samsung" : /Firefox/.test(ua) ? "firefox" : "chrome";
  if (dev === "win") return /Edg\//.test(ua) ? "edge" : "chrome";
  if (dev === "mac") return /Edg\/|Chrome\//.test(ua) ? "chrome" : "safari";
  return null;
}

function myDevice() {
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch)) return "ios";   // iPadOS presents itself as a Mac
  if (/Android/.test(ua)) return "and";
  if (/Windows/.test(ua)) return "win";
  if (/Macintosh/.test(ua)) return "mac";
  return null;
}

// ---------- the player ----------
const panels = $$(".si-panel", guide), tabs = $$("[role=tab]", guide), vars = $$(".si-var", guide);
const shown = (panel) => vars.find((v) => panel.contains(v) && !v.hidden);
const playBtn = $("#si-play"), count = $("#si-count"), live = $("#si-live");
let cur = null, step = 0, playing = !still.matches, timers = [], visible = false;

const later = (ms, f) => timers.push(setTimeout(f, still.matches ? 0 : ms));
const clear = () => { timers.forEach(clearTimeout); timers = []; };

function fit(p) {   // scale the mock to its stage
  const stage = $(".si-stage", p), mk = $(".mk", p);
  const W = mk.classList.contains("mk-phone") ? 300 : 640, H = mk.classList.contains("mk-phone") ? 620 : 400;
  const k = Math.min(1, (stage.clientWidth - 24) / (W + 24), (mk.classList.contains("mk-phone") ? 520 : 9999) / H);
  stage.style.setProperty("--k", Math.max(0.42, k).toFixed(3));
}

function show(p, i, { animate = true, announce = false } = {}) {
  clear();
  const plan = JSON.parse(p.dataset.plan), s = plan[i], mk = $(".mk", p), ptr = $(".mk-ptr", mk);
  step = i;
  $$(".si-steps li", p).forEach((li, j) => (j === i ? li.setAttribute("aria-current", "step") : li.removeAttribute("aria-current")));
  count.textContent = count.dataset.t.replace("{n}", i + 1).replace("{m}", plan.length);
  if (announce) live.textContent = count.textContent + ". " + $$(".si-step", p)[i].textContent.replace(/^\d+/, "").trim();
  $$("[data-tg]", mk).forEach((e) => e.classList.remove("mk-hot", "press"));
  mk.dataset.sc = s.sc;
  const target = s.tg && $(`.sc${s.sc} [data-tg="${s.tg}"], [data-tg="${s.tg}"]:not(.sc [data-tg])`, mk) || (s.tg && $(`[data-tg="${s.tg}"]`, mk));
  const aim = () => {   // the pointer goes to the middle of the target, in the mock's own (unscaled) pixels
    if (!target) { ptr.classList.remove("on"); return; }
    const k = parseFloat(getComputedStyle($(".si-stage", p)).getPropertyValue("--k")) || 1;
    const a = mk.getBoundingClientRect(), b = target.getBoundingClientRect();
    ptr.style.transform = `translate(${(b.left - a.left + b.width / 2) / k}px, ${(b.top - a.top + b.height / 2) / k}px)`;
    ptr.classList.add("on");
  };
  if (!animate || still.matches || !playing) {   // a still picture of the step: target ringed, pointer on it
    later(still.matches ? 0 : 380, () => { aim(); if (target) target.classList.add("mk-hot"); });
    return;
  }
  later(420, aim);                                                        // the scene settles, then the pointer travels
  later(1200, () => { if (!target) return; target.classList.add("mk-hot", "press"); ptr.classList.remove("tap"); void ptr.offsetWidth; ptr.classList.add("tap"); });
  later(1500, () => target && target.classList.remove("press"));
  if (s.then != null) later(1750, () => { target && target.classList.remove("mk-hot"); ptr.classList.remove("on"); mk.dataset.sc = s.then; });
  const last = i === plan.length - 1;
  later(last ? 4600 : 2700, () => { if (!playing) return; if (last) { mk.dataset.sc = 0; ptr.classList.remove("on"); later(500, () => show(p, 0)); } else show(p, i + 1); });
}

function setPlaying(on) {
  playing = on;
  playBtn.classList.toggle("paused", !on);
  const label = on ? playBtn.dataset.pause : playBtn.dataset.play;
  playBtn.setAttribute("aria-label", label); playBtn.title = label;
  if (on && visible && cur) show(cur, step); else if (cur) show(cur, step, { animate: false });
}

function choose(dev, focus) {
  tabs.forEach((t) => { const on = t.dataset.dev === dev; t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); });
  panels.forEach((p) => (p.hidden = p.dataset.dev !== dev));
  cur = shown(panels.find((p) => p.dataset.dev === dev));
  fit(cur); show(cur, 0, { animate: playing && visible });
}
// the browser: radio buttons (arrow keys move between them, as for any radio group); the choice shows that browser's walk-through
function pickBrowser(panel, br, start = true) {
  $$(".si-var", panel).forEach((v) => (v.hidden = v.dataset.br !== br));
  const r = $(`input[value="${br}"]`, panel); if (r) r.checked = true;
  if (!start) return;
  cur = shown(panel); fit(cur); show(cur, 0, { animate: playing && visible });
}
panels.forEach((panel) => $$(".si-brs input", panel).forEach((r) => r.addEventListener("change", () => r.checked && pickBrowser(panel, r.value))));

// tabs: click, and the arrow keys / Home / End (the ARIA tabs pattern; arrows follow the reading direction)
tabs.forEach((t, i) => {
  t.addEventListener("click", () => choose(t.dataset.dev));
  t.addEventListener("keydown", (e) => {
    const rtl = document.documentElement.dir === "rtl", n = tabs.length;
    const k = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, Home: -i, End: n - 1 - i }[e.key];
    if (k == null) return; e.preventDefault(); choose(tabs[(i + k + n) % n].dataset.dev, true);
  });
});
// choosing a step shows it and holds there
vars.forEach((v) => $$(".si-step", v).forEach((b) => b.addEventListener("click", () => { setPlaying(false); show(v, +b.dataset.i, { animate: false, announce: true }); })));
playBtn.addEventListener("click", () => setPlaying(!playing));
const nudge = (d) => { setPlaying(false); const n = JSON.parse(cur.dataset.plan).length; show(cur, (step + d + n) % n, { animate: false, announce: true }); };
$("#si-prev").addEventListener("click", () => nudge(-1));
$("#si-next").addEventListener("click", () => nudge(1));

// play only while on screen and the tab is visible
new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (cur) show(cur, step, { animate: playing && visible }); }, { threshold: 0.35 }).observe(guide);
document.addEventListener("visibilitychange", () => { if (document.hidden) clear(); else if (cur) show(cur, step, { animate: playing && visible }); });
still.addEventListener?.("change", () => setPlaying(!still.matches));
addEventListener("resize", () => { if (cur) { fit(cur); show(cur, step, { animate: false }); } });

// start on this device's tab, marked "Your device"
const mine = myDevice() || "ios";
const myTab = tabs.find((t) => t.dataset.dev === mine);
if (myDevice() && myTab) $(".si-yours", myTab).hidden = false;
// every device starts on its first browser; this device starts on the browser in use, marked "Yours"
panels.forEach((panel) => pickBrowser(panel, $(".si-brs input", panel).value, false));
if (myDevice()) { const panel = panels.find((p) => p.dataset.dev === mine), br = myBrowser(mine), r = panel && $(`input[value="${br}"]`, panel);
  if (r) { pickBrowser(panel, br, false); $(".si-yours", r.closest("label")).hidden = false; } }
setPlaying(playing);
choose(mine);
