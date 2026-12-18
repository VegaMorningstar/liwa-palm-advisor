/* The partners page's demo of "Draw my boundary": one real farm, traced in front of the reader. Nothing here is invented: the ground is the
   same aerial photo as on the map, and the numbers come from dash/demo.json (scripts/farmwatch/latest.py, demo()).
   It plays by itself only while it is on screen; with reduced motion or Lite mode it stands still and the four steps are buttons. */
const root = document.getElementById("dd");
if (root) {
  const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)], NS = "http://www.w3.org/2000/svg";
  const lang = document.documentElement.lang, nf = (v, d = 0) => new Intl.NumberFormat(lang === "ar" ? "ar-AE-u-nu-latn" : lang, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
  const Z = 17, N = 2 ** Z * 256, W = 640, H = 520, X = (lon) => (lon + 180) / 360 * N, Y = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N;
  const el = (t, a, p) => { const e = document.createElementNS(NS, t); Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v)); if (p) p.append(e); return e; };
  let D = null, step = -1, run = 0, playing = !still, seen = false;

  fetch(root.dataset.src).then((r) => r.json()).then((d) => { D = d; build(); show(still ? 3 : 0, true); watch(); }).catch(() => { root.hidden = true; });

  let px, cut, box, est, area, line, dots, hand, ox, oy;
  function build() {
    const all = [...D.line, ...D.estimate], xs = all.map((p) => X(p[0])), ys = all.map((p) => Y(p[1]));
    ox = Math.round((Math.min(...xs) + Math.max(...xs)) / 2 - W / 2); oy = Math.round((Math.min(...ys) + Math.max(...ys)) / 2 - H / 2);
    px = D.line.map((p) => [X(p[0]) - ox, Y(p[1]) - oy]); cut = D.estimate.map((p) => [X(p[0]) - ox, Y(p[1]) - oy]);
    const ground = $(".dd-ground"), m = 128;       // a margin, so that the picture still fills the frame while it is zoomed out
    for (let x = Math.floor((ox - m) / 256); x * 256 < ox + W + m; x++) for (let y = Math.floor((oy - m) / 256); y * 256 < oy + H + m; y++) {
      const im = new Image(256, 256); im.alt = ""; im.decoding = "async"; im.draggable = false;
      im.style.cssText = `left:${(x * 256 - ox) / W * 100}%;top:${(y * 256 - oy) / H * 100}%;width:${256 / W * 100 + 0.1}%;height:${256 / H * 100 + 0.1}%`;
      im.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${y}/${x}`; ground.append(im);
    }
    box = $("svg"); box.setAttribute("viewBox", `0 0 ${W} ${H}`);
    est = el("polygon", { class: "dd-est", points: cut.map((p) => p.join()).join(" ") }, box);
    area = el("polygon", { class: "dd-area" }, box); el("polyline", { class: "dd-back" }, box); line = el("polyline", { class: "dd-line" }, box); dots = el("g", {}, box);
    hand = el("g", { class: "dd-hand" }, box); el("circle", { r: 20, class: "dd-tap" }, hand); el("path", { d: "M-5 4V-13a4.5 4.5 0 0 1 9 0V-2l11 3c4 1 6 4 5 8l-2 9c-1 4-4 6-8 6H2c-3 0-5-1-7-4l-9-11c-2-3 1-7 5-5z" }, hand);
    const bars = $(".dd-bars");
    D.years.forEach((y, i) => { const b = document.createElement("i"); b.style.setProperty("--h", Math.max(3, D.yr[i] * 100) + "%"); if (i === 0 || i === D.years.length - 1) b.dataset.y = y; bars.append(b); });
    bars.setAttribute("aria-label", D.years.map((y, i) => `${y}: ${nf(D.yr[i] * 100)}%`).join(", "));
    $(".dd-weak").textContent = nf(D.weak) + "%"; $(".dd-green").textContent = nf(D.green) + "%";
    $$("[data-s]").forEach((b) => b.addEventListener("click", () => { playing = false; label(); show(+b.dataset.s, true); }));
    $(".dd-play").addEventListener("click", () => { playing = !playing; label(); if (playing) show(step >= 3 ? 0 : step, false); else run++; });
    label();
  }
  const label = () => { const b = $(".dd-play"); b.textContent = playing ? "❚❚ " + b.dataset.pause : "▶ " + b.dataset.play; };
  const ring = (n, close) => { const p = px.slice(0, n).map((q) => q.join()); if (close) p.push(px[0].join()); return p.join(" "); };
  const size = (v, est2) => { $(".dd-ha").innerHTML = `<bdi>${nf(v, 1)}</bdi> ${root.dataset.ha}${est2 ? ` <small>${root.dataset.est}</small>` : ""}`; };
  const place = (x, y) => hand.setAttribute("transform", `translate(${x} ${y})`);
  function part(n) { const p = px.slice(0, n); let a = 0; p.forEach(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; a += x * v - u * y; }); const whole = px.reduce((s, [x, y], i) => { const [u, v] = px[(i + 1) % px.length]; return s + x * v - u * y; }, 0); return Math.abs(a / whole) * D.ha; }
  function corners(n, closed) {
    const r = ring(n, closed); line.setAttribute("points", r); box.querySelector(".dd-back").setAttribute("points", r); area.setAttribute("points", n > 2 ? ring(n) : "");
    dots.replaceChildren(...px.slice(0, n).map(([x, y]) => el("circle", { cx: x, cy: y, r: 7 })));
    if (n > 2) size(part(n)); else $(".dd-ha").textContent = "";
  }
  const wait = (ms, me) => new Promise((ok, no) => setTimeout(() => (me === run ? ok() : no()), ms));

  /* 0: the farm is found. 1: the satellite's estimate. 2: the corners are tapped. 3: the report inside the line. */
  async function show(s, jump) {
    const me = ++run; step = s;
    $$("[data-s]").forEach((b) => b.setAttribute("aria-current", +b.dataset.s === s ? "step" : "false"));
    root.dataset.step = s; est.style.opacity = s === 1 ? 1 : s === 2 ? 0.55 : 0;
    if (s < 2) corners(0);
    if (s === 1) size(D.estimate_ha, true);
    if (s === 3) { corners(px.length, true); size(D.ha); }
    try {
      if (s === 2) {
        if (still) corners(px.length, true);
        else {
          corners(0); let at = [W * 0.8, H * 0.85]; place(...at); await wait(500, me);
          for (let i = 0; i <= px.length; i++) {
            const to = px[i % px.length], t0 = performance.now(), T = 520;
            await new Promise((ok, no) => { const f = (t) => { if (me !== run) { no(); return; } const k = Math.min(1, (t - t0) / T), e = k * k * (3 - 2 * k); place(at[0] + (to[0] - at[0]) * e, at[1] + (to[1] - at[1]) * e); if (k < 1) requestAnimationFrame(f); else ok(); }; requestAnimationFrame(f); });
            at = to; hand.classList.add("tap"); if (i < px.length) corners(i + 1); else corners(px.length, true); await wait(190, me); hand.classList.remove("tap");
          }
        }
      }
      if (!playing) return;
      await wait([2600, 3200, 700, 7000][s], me); if (playing) show((s + 1) % 4, false);
    } catch (_) { hand.classList.remove("tap"); }
    void jump;
  }
  function watch() {
    new IntersectionObserver((es) => { const on = es[es.length - 1].isIntersecting; if (on && !seen) { seen = true; if (playing) show(0, false); } else if (!on && seen) { run++; seen = false; } }, { threshold: 0.35 }).observe($(".dd-stage"));
  }
}
