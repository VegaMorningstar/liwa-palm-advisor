/* Liwa Palm Water Advisor: website interactions.
   All text comes from the page's <script id="strings"> block, built from site/i18n/*.json.
   The salt rules mirror BUILD_SPEC.md section 4.5 and data/fao_constants.yaml.
   They are a browser preview only; the real engine lives in src/advisor/engine/. */
(() => {
  "use strict";
  const SCRIPT_URL = document.currentScript && document.currentScript.src;
  const S = JSON.parse(document.getElementById("strings").textContent);
  const J = S.js;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  // Languages the bot speaks; the language picker message is in all of them.
  const LANGS = S.bot ? Object.keys(S.bot) : ["en", "ar", "hi", "ur"];
  const RTL = new Set(["ar", "ur", "ps"]);
  const THANK_YOU = { en: "Thanks", hi: "धन्यवाद", ar: "شكراً", ur: "شکریہ", bn: "ধন্যবাদ", ps: "مننه", ml: "നന്ദി", ne: "धन्यवाद", ta: "நன்றி", te: "ధన్యవాదాలు", fil: "Salamat" };
  // The first digit (0) of each script the bot reads: Arabic, Urdu and Pashto, Hindi and Nepali, Bengali, Malayalam, Tamil, Telugu.
  const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xd66, 0xbe6, 0xc66];
  const digit = (ch) => { const c = ch.charCodeAt(0), z = ZEROS.find((b) => c >= b && c <= b + 9); return z === undefined ? null : String(c - z); };
  const LANG_NAMES = { en: "English", hi: "हिन्दी", ar: "العربية", ur: "اردو" };
  const HELLO_ALL = "Hello! 👋 Choose your language.\nनमस्ते! अपनी भाषा चुनें।\nمرحباً! اختر لغتك.\nالسلام علیکم! اپنی زبان منتخب کریں۔";
  // Sticky header height, kept in --hdr for scroll-margin-top and the fit-to-screen code.
  // Long pages also have a sticky "On this page" bar under the header: --sub is its height, and
  // hdr() (used to fit things on screen) counts both.
  const topbar = $(".topbar"), subbar = $(".on-page-bar");
  // A bar only counts while it sticks: on phones turned sideways both scroll away (style.css), so they count as 0.
  const sticks = (e) => e && getComputedStyle(e).position === "sticky";
  const barH = () => (sticks(topbar) ? topbar.getBoundingClientRect().height : 0);
  const subH = () => (sticks(subbar) ? subbar.getBoundingClientRect().height : 0);
  const hdr = () => barH() + subH();
  const setHdr = () => {
    const a = Math.round(barH()) + "px", b = Math.round(subH()) + "px";      // measure first, then write: one layout, not two
    document.documentElement.style.setProperty("--hdr", a);
    document.documentElement.style.setProperty("--sub", b);
  };
  // Work that can wait until the first words are on screen. The timer is for tabs opened in the background, which never paint.
  const afterPaint = (fn) => { let done = false; const go = () => { if (!done) { done = true; fn(); } }; requestAnimationFrame(() => setTimeout(go)); setTimeout(go, 1500); };
  afterPaint(setHdr);
  window.addEventListener("resize", setHdr);
  // Scroll so the whole element sits just below the header, unless it is already fully visible.
  function bringIntoView(el) {
    const r = el.getBoundingClientRect(), top = hdr() + 8;
    if (r.top >= top - 2 && r.bottom <= window.innerHeight + 2) return;
    window.scrollTo({ top: window.scrollY + r.top - top, behavior: reduceMotion ? "auto" : "smooth" });
  }
  // Slide the tab row sideways until this tab shows. Never scrolls the page itself.
  function tabInView(a) {
    const row = a.closest(".wrap") || a.parentElement, r = row.getBoundingClientRect(), t = a.getBoundingClientRect();
    if (t.left < r.left) row.scrollLeft -= r.left - t.left + 12; else if (t.right > r.right) row.scrollLeft += t.right - r.right + 12;
  }
  const onView = (el, fn, threshold = 0.35) => {
    if (!el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold });
    io.observe(el);
  };

  /* ------------------------------------------------------------------
     Salt rules
     ------------------------------------------------------------------ */
  // Band edges on ECw in dS/m: FAO Irrigation & Drainage Paper 29, Table 4 (date palm).
  const EDGES = [2.7, 4.5, 7.3, 12];
  // FAO-29 Table 4: ECe at 100% yield = 4.0 (surface methods); ECe at 0% yield = 32 (high-frequency).
  const ECE_TARGET = 4.0, MAX_ECE = 32;
  // Design parameters from BUILD_SPEC.md 4.5 (not literature): cap and rounding.
  const CAP_PCT = 30, ROUND_PCT = 5;
  const BAND_COLORS = ["var(--b0)", "var(--b1)", "var(--b2)", "var(--b3)", "var(--b4)"];

  const bandOf = (ec) => EDGES.reduce((b, e) => (ec >= e ? b + 1 : b), 0);

  function extraWater(ec, method) {
    // Leaching requirement, FAO-29:
    //   surface (flood/basin):         LR = ECw / (5*ECe - ECw)
    //   high-frequency (drip/bubbler): LR = ECw / (2*maxECe)
    const highFreq = method === "drip" || method === "bubbler";
    const lr = highFreq ? ec / (2 * MAX_ECE) : ec / (5 * ECE_TARGET - ec);
    // At ECw >= 5*ECe the surface formula breaks down (LR >= 1: no amount of water reaches the target), so the
    // advice is the cap, as in the Python engine (salinity.leaching). tests/test_mission_parity.py keeps both equal.
    const raw = lr < 1 ? (1 / (1 - lr) - 1) * 100 : Infinity; // applied water factor 1/(1-LR)
    const rounded = raw === Infinity ? CAP_PCT + ROUND_PCT : Math.max(ROUND_PCT, Math.round(raw / ROUND_PCT) * ROUND_PCT);
    return { pct: Math.min(rounded, CAP_PCT), capped: rounded > CAP_PCT };
  }

  function advise(ec, method, pools) {
    const band = bandOf(ec);
    if (band >= 4) return { code: "REFER", band };
    if (band === 0) return { code: "STEADY", band };
    if (pools) return { code: "DRAIN", band };
    return { code: "LEACH", band, ...extraWater(ec, method) };
  }

  /* ------------------------------------------------------------------
     Problem animation: a well, a palm, salt at the roots.
     Illustrative only (labelled on the page).
     ------------------------------------------------------------------ */
  (function problemAnimation() {
    const fig = $("#anim");
    if (!fig) return;
    const NS = "http://www.w3.org/2000/svg";
    const saltG = $("#salt"), fronds = $$(".fr", fig), dates = $("#dates"), crown = $("#crown");
    const meter = $("#a-meter"), reply = $("#a-reply"), replyT = $("#a-reply-t"), flow = $("#flow"), drips = $$("#drips circle");
    const stage = $(".stage", fig);
    const cap = $("#anim-cap"), season = $("#season"), mH = $("#m-health"), mS = $("#m-salt");
    const playBtn = $("#anim-play"), dots = $$("#anim-dots i"), modeBtns = $$(".mode button", fig);
    const DURATION = 16000, N = 70;

    // Deterministic "random" salt crystal positions inside the root zone.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const crystals = [];
    while (crystals.length < N) {
      const x = 470 + (rnd() * 2 - 1) * 118, y = 300 + (rnd() * 2 - 1) * 50;
      if (((x - 470) / 120) ** 2 + ((y - 300) / 52) ** 2 > 1 || y < 258) continue;
      const el = document.createElementNS(NS, "rect");
      const s = 3 + rnd() * 2.5;
      el.setAttribute("width", s); el.setAttribute("height", s);
      el.setAttribute("fill", "#FFFDF6"); el.setAttribute("stroke", "#C9B9A0"); el.setAttribute("stroke-width", ".6");
      el.setAttribute("opacity", "0");
      saltG.appendChild(el);
      crystals.push({ el, x, y, s, rot: rnd() * 90, sink: 362 + rnd() * 26, t0: (crystals.length / N) * 0.92 });
    }

    const GREEN = [79, 122, 58], BROWN = [168, 132, 72];
    const FROND_TH = [0.85, 0.78, 0.7, 0.6, 0.52, 0.44, 0.36];
    const mix = (a, b, k) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;

    let mode = "without", t = 0, playing = false, last = 0;

    function render() {
      const withAdv = mode === "with";
      let inRoots = 0;
      crystals.forEach((c) => {
        const shown = t >= c.t0;
        let y = c.y, op = shown ? 0.95 : 0;
        if (shown && withAdv) {
          // With the advisor, each week's water carries the salt below the roots.
          const ws = Math.max(c.t0 + 0.05, 0.26);
          const p = clamp((t - ws) / 0.1);
          y = c.y + (c.sink - c.y) * p;
          op = 0.95 - 0.35 * p;
          if (p < 1) inRoots++;
        } else if (shown) inRoots++;
        c.el.setAttribute("x", c.x); c.el.setAttribute("y", y);
        c.el.setAttribute("transform", `rotate(${c.rot} ${c.x + c.s / 2} ${y + c.s / 2})`);
        c.el.setAttribute("opacity", op.toFixed(2));
      });
      const salt = inRoots / N;
      const health = withAdv ? clamp(1 - Math.max(0, salt - 0.25) * 0.6, 0.9) : clamp(1 - Math.max(0, (salt - 0.35) / 0.65) * 0.8, 0.2);

      fronds.forEach((f, i) => (f.style.fill = mix(GREEN, BROWN, clamp((FROND_TH[i] - health) / 0.16))));
      dates.setAttribute("opacity", clamp((health - 0.35) / 0.5).toFixed(2));
      crown.setAttribute("transform", `translate(472 ${94 + (1 - health) * 14}) scale(1 ${(0.82 + 0.18 * health).toFixed(3)})`);

      // "With" story, one caption per fifth of the timeline:
      // 0 test and send the number, 1 hot week: +10%, 2 cooler week: water less,
      // 3 salt stays below the roots, 4 palm healthy.
      const ph = Math.min(4, Math.floor(t * 5));
      meter.setAttribute("opacity", withAdv ? clamp((t - 0.06) / 0.05).toFixed(2) : 0);
      reply.setAttribute("opacity", withAdv ? clamp((t - 0.2) / 0.04).toFixed(2) : 0);
      const cool = withAdv && ph === 2;
      replyT.textContent = cool ? "\u2193" : "+10%";
      replyT.classList.toggle("a-arrow", cool);
      replyT.setAttribute("y", cool ? 152 : 139);
      flow.style.strokeWidth = !withAdv || t < 0.2 ? 4 : cool ? 2.5 : 6;

      const phase = Math.min(4, Math.floor(t * 5));
      const lines = withAdv ? J.anim.a : J.anim.w;
      // The caption changes with a small slide only: the text never fades out.
      if (cap.textContent !== lines[phase]) { cap.textContent = lines[phase]; cap.classList.remove("fade"); void cap.offsetWidth; cap.classList.add("fade"); }
      dots.forEach((d, i) => d.classList.toggle("on", i <= phase));
      season.textContent = fill(J.anim.season, { n: 1 + Math.min(5, Math.floor(t * 6)) });
      mH.style.width = (health * 100).toFixed(1) + "%";
      mH.className = health > 0.75 ? "good" : health > 0.5 ? "mid" : "bad";
      mS.style.width = (salt * 100).toFixed(1) + "%";
    }

    function setPlaying(p) {
      playing = p;
      fig.classList.toggle("playing", p);
      playBtn.textContent = p ? J.anim.pause : t >= 1 ? J.anim.replay : J.anim.play;
      if (p) { last = performance.now(); requestAnimationFrame(tick); }
    }
    function tick(now) {
      if (!playing) return;
      t = Math.min(1, t + (now - last) / DURATION);
      last = now;
      render();
      if (t >= 1) {
        setPlaying(false);
        if (mode === "without") $('[data-mode="with"]', fig).classList.add("nudge");
        return;
      }
      requestAnimationFrame(tick);
    }
    playBtn.addEventListener("click", () => {
      if (playing) return setPlaying(false);
      if (t >= 1) t = 0;
      bringIntoView(fig);
      setPlaying(true);
    });
    modeBtns.forEach((b) => b.addEventListener("click", () => {
      mode = b.dataset.mode;
      bringIntoView(fig);
      modeBtns.forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      b.classList.remove("nudge");
      t = reduceMotion ? 1 : 0;
      render();
      if (!reduceMotion) setPlaying(true); else setPlaying(false);
    }));

    // A link ending in #with opens the animation in "with the advisor" mode.
    if (location.hash === "#with") {
      mode = "with";
      modeBtns.forEach((x) => x.setAttribute("aria-pressed", x.dataset.mode === "with" ? "true" : "false"));
    }
    // Fit the card (title through controls) on one screen: the scene shrinks to the
    // height that is left under the sticky header.
    function fit() {
      stage.style.width = "";
      const two = window.matchMedia("(min-width: 900px)").matches;
      const avail = window.innerHeight - hdr() - 16;
      const cs = getComputedStyle(fig), pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const top = $(".anim-head", fig).getBoundingClientRect().top;
      const bottom = $(".anim-ctrl", fig).getBoundingClientRect().bottom;
      const sh = stage.getBoundingClientRect().height;
      const room = two ? avail - pad : avail - pad - (bottom - top - sh);
      if (sh > room) stage.style.width = Math.max(200, Math.floor(room * 800 / 440)) + "px";
    }
    fit();
    window.addEventListener("resize", fit);
    if (document.fonts) document.fonts.ready.then(fit);

    if (reduceMotion) { t = 1; render(); setPlaying(false); }
    else { render(); onView(fig, () => setPlaying(true), 0.45); }
  })();

  /* ------------------------------------------------------------------
     Weekly loop: advances by itself until the reader taps a step.
     ------------------------------------------------------------------ */
  (function weeklyLoop() {
    const btns = $$(".loop button"), text = $("#loop-text"), bar = $("#loop-bar");
    if (!btns.length) return;
    let i = 0, timer = null, auto = !reduceMotion;
    const STEP_MS = 4200;
    function show(k) {
      i = k;
      btns.forEach((x, j) => { x.setAttribute("aria-selected", j === k ? "true" : "false"); x.classList.toggle("done", j < k); x.tabIndex = j === k ? 0 : -1; });
      text.textContent = J.loop[k];
      if (auto) { bar.style.transition = "none"; bar.style.width = "0"; void bar.offsetWidth; bar.style.transition = `width ${STEP_MS}ms linear`; bar.style.width = "100%"; }
      else bar.style.width = "0";
    }
    function startAuto() {
      show(0);
      timer = setInterval(() => show((i + 1) % btns.length), STEP_MS);
    }
    btns.forEach((b) => b.addEventListener("click", () => {
      auto = false; clearInterval(timer);
      show(+b.dataset.loop);
    }));
    // Tabs pattern: arrow keys, Home and End move between the steps.
    btns.forEach((b, j) => { b.tabIndex = j === 0 ? 0 : -1; });
    $(".loop").addEventListener("keydown", (e) => {
      const k = btns.indexOf(document.activeElement);
      if (k < 0) return;
      const rtl = document.dir === "rtl";
      const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key];
      let n = step ? (k + step + btns.length) % btns.length : e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1 : -1;
      if (n < 0) return;
      e.preventDefault();
      btns.forEach((x, j) => { x.tabIndex = j === n ? 0 : -1; });
      btns[n].focus(); btns[n].click();
    });
    if (auto) onView($(".loop"), startAuto, 0.5);
  })();

  /* ------------------------------------------------------------------
     Calculator
     ------------------------------------------------------------------ */
  (function calculator() {
    const range = $("#ec-range"), num = $("#ec-num"), marker = $("#ec-marker"), out = $("#calc-result"), pools = $("#pools");
    if (!range) return;
    function renderCalc() {
      let ec = parseFloat(num.value);
      if (!isFinite(ec)) return;
      ec = clamp(ec, 0.1, 20);
      const a = advise(ec, $("input[name=method]:checked").value, pools.checked);
      const b = J.bands[a.band];
      marker.style.left = (ec / 20) * 100 + "%";
      out.style.borderInlineStartColor = BAND_COLORS[a.band];
      let act = J.act[a.code];
      if (a.code === "LEACH") act = fill(act, { pct: a.pct }) + (a.capped ? " " + J.act.capped : "");
      out.innerHTML = "";
      [["band", b.name], ["", b.loss], ["act", act]].forEach(([cls, txt]) => {
        const p = document.createElement("p"); if (cls) p.className = cls; p.textContent = txt; out.appendChild(p);
      });
      if (out.dataset.seen) { out.classList.remove("flash"); void out.offsetWidth; out.classList.add("flash"); }      // not on the first fill: it would hold up the page
      out.dataset.seen = "1";
    }
    // A shared link (use/?ec=6.2&m=drip&pools=1#check) opens with that reading filled in.
    const qs = new URLSearchParams(location.search);
    const qEc = parseFloat(qs.get("ec"));
    if (isFinite(qEc)) {
      num.value = range.value = clamp(qEc, 0.1, 20);
      if (location.hash === "#try") location.replace("#check");   // links shared before 16 Dec, when the slider was under #try
    }
    const qM = qs.get("m"), qR = qM && $(`input[name=method][value="${CSS.escape(qM)}"]`);
    if (qR) qR.checked = true;
    if (qs.get("pools") === "1") pools.checked = true;
    const shareBtn = $("#calc-share"), shareMsg = $("#calc-share-msg");
    if (shareBtn) shareBtn.addEventListener("click", async () => {
      const u = new URL(location.href);
      u.search = ""; u.hash = "check";
      u.searchParams.set("ec", String(clamp(parseFloat(num.value) || 0, 0.1, 20)));
      u.searchParams.set("m", $("input[name=method]:checked").value);
      if (pools.checked) u.searchParams.set("pools", "1");
      const url = u.toString();
      try {
        if (navigator.share) { await navigator.share({ title: document.title, url }); return; }
        await navigator.clipboard.writeText(url);
        shareMsg.textContent = J.calc_copied;
      } catch (_) { shareMsg.textContent = url; }
    });
    range.addEventListener("input", () => { num.value = range.value; renderCalc(); });
    num.addEventListener("input", () => { range.value = num.value; renderCalc(); });
    $$("input[name=method]").forEach((r) => r.addEventListener("change", renderCalc));
    pools.addEventListener("change", renderCalc);
    renderCalc();
  })();

  /* ------------------------------------------------------------------
     Satellite flag rule (illustrative numbers, labelled on the page)
     Rule from BUILD_SPEC.md 4.6: flag after 2 consecutive z <= -2.0 with a quarter of the usual green missing;
     clear after 2 consecutive z > -1.0.
     ------------------------------------------------------------------ */
  (function satellite() {
    const satBox = $("#sat-blocks"), satRange = $("#sat-range");
    if (!satRange) return;
    const SERIES = {
      A: [0.2, 0.1, -0.3, 0.0, 0.4, 0.2, -0.1, 0.1],
      B: [-0.4, -0.6, -0.2, -0.9, -0.5, -0.3, -0.6, -0.2],
      C: [0.3, -0.2, -0.8, -2.1, -2.4, -2.2, -0.8, -0.4],
      D: [0.1, 0.3, -2.1, -0.7, -0.4, 0.0, 0.2, 0.3],
    };
    function stateAt(zs, i) {
      let flagged = false, low = 0, ok = 0, wasFlagged = false;
      for (let k = 0; k <= i; k++) {
        low = zs[k] <= -2.0 ? low + 1 : 0;
        ok = zs[k] > -1.0 ? ok + 1 : 0;
        if (!flagged && low >= 2) { flagged = true; wasFlagged = true; }
        if (flagged && ok >= 2) flagged = false;
      }
      if (flagged) return { cls: "flag", tag: J.sat.flag };
      if (zs[i] <= -2.0) return { cls: "low", tag: J.sat.watch };
      if (wasFlagged) return { cls: "", tag: J.sat.cleared };
      return { cls: "", tag: "" };
    }
    function renderSat() {
      const i = +satRange.value - 1;
      $("#sat-week").textContent = fill(J.sat.obs, { n: i + 1 });
      satBox.innerHTML = Object.entries(SERIES).map(([letter, zs]) => {
        const z = zs[i], s = stateAt(zs, i), w = Math.min(50, Math.abs(z) * 20);
        const barStyle = z < 0 ? `left:${50 - w}%;width:${w}%` : `left:50%;width:${w}%`;
        const palm = '<svg aria-hidden="true"><use href="#palm"/></svg>';
        return `<div class="blk ${s.cls}">
          <div class="palms">${palm}${palm}${palm}</div>
          <div class="name">${J.sat.block} ${letter}</div>
          <div class="z" dir="ltr">${z > 0 ? "+" : ""}${z.toFixed(1)}</div>
          <div class="bar" dir="ltr"><i style="${barStyle}"></i></div>
          <div class="tag">${s.tag}</div>
        </div>`;
      }).join("");
    }
    satRange.addEventListener("input", renderSat);
    renderSat();
  })();

  /* ------------------------------------------------------------------
     The bot, in the browser: a port of src/advisor/bot/flows.py for the two demos on the Use the bot page.
     Every message, word list, band edge and sticker comes from the real bot (S.bot / S.botcfg, written by
     scripts/build_site.py from src/advisor), so the demos say exactly what WhatsApp says. Only the parts a
     visitor can reach are ported: joining with DEMO1, the meter unit (UNITS), readings, advice, greetings, thanks,
     HELP, LANGUAGE, STOP.
     The owner app's server-free demo uses this same copy (scripts/build_owner_demo.py takes it from between the
     bot-port marks), started as the demo farm's owner: opts.st (signed up, language, readings so far), opts.farm (its name).
     ------------------------------------------------------------------ */
  // bot-port:start
  function makeBot(opts = {}) {
    const B = S.bot, K = S.botcfg;
    if (!B || !K) return null;
    const LANGS = Object.keys(B);
    const PUNCT = /[.,!?؟।،؛:;\-_*~"'()]+/g;
    const norm = (t) => t.trim().toLowerCase().replace(PUNCT, " ").split(/\s+/).filter(Boolean).join(" ");
    const YES = new Set(K.yes), NO = new Set(K.no), GREET = new Set(K.greet), THANKS = new Set(K.thanks);
    const DIG = (t) => [...t].map((ch) => {
      const dg = digit(ch);
      if (dg !== null) return dg;
      if (ch === "٫" || ch === ",") return ".";
      return ch === "٬" ? "" : ch;
    }).join("");
    const nums = (t) => (DIG(t).match(/\d+(?:\.\d+)?/g) || []).map(Number);
    const fmt = (v) => String(+v.toFixed(6));
    const roundEven = (x) => { const f = Math.floor(x), r = x - f; return r > 0.5 || (r === 0.5 && f % 2) ? f + 1 : f; };  // Python round()
    const commandOf = (t) => { const w = norm(t); return Object.keys(K.commands).find((c) => K.commands[c].includes(w)) || null; };
    // parse.water(): the typed number in the farm's unit, converted to dS/m with exact decimal arithmetic
    // (digit strings and BigInt, then one rounding to a float), so it equals the Python bot bit for bit.
    const UNITS = ["ds_m", "us_cm", "ppm"], UNIT_SHORT = { ds_m: "dS/m", us_cm: "µS/cm", ppm: "ppm" };
    const dec = (str) => { const [i, f = ""] = str.split("."); return [BigInt(i + f), f.length]; };
    function water(t, unit) {
      let x = [...t].map((ch) => { const dg = digit(ch);
        return dg !== null ? dg : ch === "٫" ? "." : ch === "٬" ? "" : ch; }).join("");
      if (unit !== "ds_m") x = x.replace(/(?<=\d),(?=\d{3}(?!\d))/g, "");
      const hit = /(?<![\d.])([-−–])?(\d+(?:\.\d+)?)/.exec(x.replace(/,/g, "."));
      if (!hit) return { status: "none" };
      let raw = hit[2].replace(/^0+/, "") || "0";
      if (raw.startsWith(".")) raw = "0" + raw;
      if (raw.split(".")[0].length > K.max_digits) return { status: "too_long", raw };
      const [rd, rk] = dec(raw), [fd, fk] = dec(K.units[unit]);
      const p = (rd * fd).toString().padStart(rk + fk + 1, "0"), k = rk + fk;
      const ec = Number(k ? p.slice(0, -k) + "." + p.slice(-k) : p);
      if (hit[1] || ec <= 0) return { status: "zero", raw };
      return { status: ec > K.max ? "high" : ec < K.min ? "low" : "ok", raw, ec };
    }
    const echo = (w, unit) => unit === "ds_m" ? `${fmt(w.ec)} dS/m` : `${fmt(+w.raw)} ${UNIT_SHORT[unit]} = ${fmt(w.ec)} dS/m`;
    function unitOf(msg, digits = true) {
      if ((msg.id || "").startsWith("unit_") && UNITS.includes(msg.id.slice(5))) return msg.id.slice(5);
      const w = norm(DIG(msg.text || "")).replace(/ /g, "").replace(/μ/g, "µ");
      if (!digits && ["1", "2", "3"].includes(w)) return null;
      if (["1", "ds/m", "dsm", "ds", "ms/cm", "mscm", "ms", "dsmormscm", "ds/mormscm"].includes(w)) return "ds_m";
      if (["2", "µs/cm", "µscm", "µs", "us/cm", "uscm", "us", "micro", "microsiemens"].includes(w)) return "us_cm";
      if (["3", "ppm", "tds", "ppm(tds)", "ppmtds"].includes(w)) return "ppm";
      return null;
    }
    function advice(ec) {
      const band = K.edges.reduce((b, e) => (ec >= e ? b + 1 : b), 0), F = K.farm;
      if (band >= 4) return { code: "REFER", ec, pct: 0, band };
      if (band === 0) return { code: "STEADY", ec, pct: 0, band };   // the live bot today: no weather change to report
      const hf = F.method === "drip" || F.method === "bubbler";
      const lr = hf ? ec / (2 * K.max_ece) : ec / (5 * K.ece_target - ec);
      const raw = lr < 1 ? (1 / (1 - lr) - 1) * 100 : Infinity;
      const rounded = raw === Infinity ? K.cap + K.step : Math.max(K.step, roundEven(raw / K.step) * K.step);
      const pct = Math.min(rounded, K.cap);
      const minutes = Math.max(1, roundEven(F.usual * (1 + pct / 100)));
      return { code: "LEACH", ec, pct, band, minutes, litres: roundEven(F.flow_lpm * F.emitters * minutes) };
    }
    // past: the four example weeks every demo farm starts with. tour: show what to look at next, once, after the first advice.
    const st = { state: "new", lang: "en", ec: null, unit: null, pending: null, past: [...K.demo_past], tour: true, ...(opts.st || {}) };
    const T = () => B[st.lang];
    const text = (body) => ({ type: "text", body });
    const sticker = (name) => ({ type: "sticker", name });
    const buttons = (body, items) => ({ type: "buttons", body, buttons: items });
    const langList = (intro = true) => ({ type: "list", body: intro ? B.en.pick_lang : B.en.pick_lang.split("\n\n").pop(), button: "Language · भाषा", rows: LANGS.map((l) => ["lang_" + l, B[l].lang_name]) });
    const listen = () => ["listen", T().listen], menuBtn = () => ["cmd_help", "☰ " + T().menu_btn];
    const consent = () => buttons(T().consent, [["consent_yes", T().agree], ["consent_no", T().disagree], listen()]);
    const askCode = (body) => buttons((body || T().ask_code) + "\n\n" + T().no_code, [["try_demo", T().try_demo]]);
    const roleButtons = () => buttons(T().ask_role, [["role_worker", T().role_worker], ["role_owner", T().role_owner], listen()]);
    const animalButtons = () => buttons(T().ask_animals, [["animals_yes", T().yes], ["animals_no", T().no], listen()]);
    const joinPrompt = () => ({ join_code: askCode, join_role: roleButtons, join_animals: animalButtons }[st.state] || (() => unitButtons(T().ask_unit)))();
    // Signed up: what was saved, the satellite check for owners, and the next step as buttons, so nobody has to guess what to type.
    const joined = () => [sticker("meter.webp"), text(fill(T().joined, { unit: T().units[st.unit] })), ...(st.alerts ? [farmCheck()] : []),
      buttons(T().demo_next, [["demo_read", `💧 ${K.demo_reading[st.unit]} ${UNIT_SHORT[st.unit]}`], ["demo_alert", T().btn_alert], menuBtn()])];
    // Is the water getting saltier? The middle of all slopes between readings (flows.py, trend_of).
    function trend(v) {
      const n = v.length, s = [];
      if (n < K.trend_min) return "more";
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) s.push((v[j] - v[i]) / (j - i));
      s.sort((a, b) => a - b);
      const k = s.length, c = (s[k >> 1] + s[k - 1 - (k >> 1)]) / 2 * (n - 1) / (v.reduce((a, b) => a + b, 0) / n) * 100;
      return c >= K.trend_pct ? "up" : c <= -K.trend_pct ? "down" : "flat";
    }
    const LOSS = ["", "0–10%", "10–25%", "25–50%", "50%+"], DOTS = ["🟢", "🟡", "🟠", "🔴", "⛔"];
    const whyMessage = (a) => buttons([a.band ? fill(T().why_loss, { ec: fmt(a.ec), loss: LOSS[a.band] }) : fill(T().why_ok, { ec: fmt(a.ec) }),
      ...(a.code === "LEACH" ? [fill(T().why_leach, { pct: a.pct })] : []), T().why_src].join("\n\n"), [listen(), ["cmd_last", T().menu.last], menuBtn()]);
    const adviceMessage = (a) => buttons(renderAdvice(a), [listen(), ["cmd_why", T().btn_why], menuBtn()]);
    // The demo farm has two example fields: one looks normal, one was weaker at the last picture.
    const FIELDS = [["demo2", "sat_weak"], ["demo1", "sat_ok"]];
    const farmCheck = () => buttons([fill(T().sat_title, { date: new Date().getDate() + "/" + (new Date().getMonth() + 1) }), ...FIELDS.map(([f, k]) => fill(T()[k], { block: f }))].join("\n")
      + "\n\n" + (st.alerts ? T().alerts_on : T().alerts_off), [st.alerts ? ["alerts_off", T().btn_alerts_off] : ["alerts_on", T().btn_alerts_on], ["demo_alert", T().btn_alert], menuBtn()]);
    // What the daily satellite job sends by itself when a field turns weak.
    // Then an example of the weather warnings: dangerous heat for animals, as on a July day.
    const alert = () => [buttons(fill(T().alert, { block: "demo2" }), [listen(), ["cmd_read", T().menu.read]]),
      ...(st.animals === false ? [] : [buttons(fill(T().w_animals, { day: "18/7", v: 46 }), [["listen", T().listen]])]),
      buttons(T().w_pest, [["listen", T().listen]])];
    const unitButtons = (body) => buttons(body, UNITS.map((k) => ["unit_" + k, T().units[k]]));
    function readingReply(typed, checked) {
      const L = T(), w = water(typed, st.unit);
      if (w.status === "zero") { st.state = "ready"; return [text(L.reading_zero)]; }
      if (w.status === "too_long") { st.state = "ready"; return [text(L.out_of_range)]; }
      if ((w.status === "high" || w.status === "low") && !checked) {
        st.state = "unit_check"; st.pending = typed;
        return [unitButtons(fill(L["unit_" + w.status], { reading: echo(w, st.unit) }))];
      }
      st.state = "confirm"; st.ec = w.ec;
      return [sticker("check.webp"), buttons(fill(L.confirm, { reading: echo(w, st.unit) }), [["r_yes", L.yes], ["r_no", L.no]])];
    }
    const langFromText = (t) => {
      const w = norm(t);
      if (st.state !== "join_lang" && w === norm(T().no)) return null;   // "hindi" is Tagalog for "no"
      const named = LANGS.find((l) => norm(B[l].lang_name) === w);
      return named || { english: "en", hindi: "hi", arabic: "ar", urdu: "ur", bengali: "bn", bangla: "bn", pashto: "ps", pushto: "ps", malayalam: "ml", nepali: "ne", tamil: "ta", telugu: "te", tagalog: "fil", filipino: "fil",
        ...Object.fromEntries(LANGS.map((l, i) => [String(i + 1), l])), "انجليزي": "en", "إنجليزي": "en",
        "عربي": "ar", "العربية": "ar", "اردو": "ur", "أردو": "ur", "हिंदी": "hi", "हिन्दी": "hi", "इंग्लिश": "en", angrezi: "en", "انگریزی": "en" }[w] || null;
    };
    const isYes = (t) => { const w = norm(t); return YES.has(w) || w === norm(T().yes) || w === norm(T().agree); };
    const isNo = (t) => { const w = norm(t); return NO.has(w) || w === norm(T().no); };
    function setLang(l) {
      st.lang = l; st.state = "join_consent";
      return [sticker("welcome.webp"), buttons(T().intro, [["listen", T().listen]]), consent()];
    }
    function renderAdvice(a) {
      const L = T(), lines = [DOTS[a.band] + " " + fill(L.advice[a.code], { ec: fmt(a.ec) + " dS/m", pct: Math.abs(a.pct), block: "" })];
      if (a.minutes && a.pct) {
        lines.push(fill(L.dose, { minutes: a.minutes, usual: fmt(K.farm.usual) }));
        if (a.litres) lines.push(fill(L.dose_litres, { litres: a.litres }));
      }
      if (a.code === "REFER") lines.push("☎️ 800555 (ADAFSA)");
      return lines.join("\n") + "\n\n" + L.test_note;
    }
    // One incoming message -> the bot's replies. msg: {text} typed, or {id, label} tapped.
    function reply(msg) {
      const t = msg.text || "", id = msg.id || "", L = T(), s = st.state;
      const cmd = msg.id ? ({ cmd_read: "READ", cmd_last: "LAST", cmd_alerts: "ALERTS", cmd_pest: "PEST", cmd_flow: "FLOW", cmd_even: "EVEN", cmd_soil: "SOIL", cmd_farm: "MY FARM", cmd_language: "LANGUAGE", cmd_units: "UNITS", cmd_help: "HELP", cmd_why: "WHY" }[id] || null) : commandOf(t);
      if (cmd === "STOP") { st.state = "stopped"; return [sticker("bye.webp"), text(L.stopped)]; }
      if (id === "listen" || cmd === "LISTEN") return [text(J.voice_demo || L.voice_off)];
      if (s === "new" || s === "stopped") { st.state = "join_lang"; return [langList()]; }
      if (s === "join_lang") {
        const l = id.startsWith("lang_") ? id.slice(5) : langFromText(t);
        return LANGS.includes(l) ? setLang(l) : [langList()];
      }
      if (s === "join_consent") {
        if (id === "consent_yes" || isYes(t)) { st.state = "join_code"; return [askCode()]; }
        const l = id.startsWith("lang_") ? id.slice(5) : langFromText(t);
        if (LANGS.includes(l)) return setLang(l);
        if (!(id === "consent_no" || isNo(t))) return [consent()];
        st.state = "new"; return [text(L.declined)];
      }
      if (s === "join_code" || s === "join_unit" || s === "join_role" || s === "join_animals") {     // the farmer can still switch language; the step is asked again
        if (cmd === "LANGUAGE") return [langList(false)];
        const l = id.startsWith("lang_") ? id.slice(5) : nums(t).length ? null : langFromText(t);
        if (LANGS.includes(l)) { st.lang = l; return [text(T().lang_changed), joinPrompt()]; }
        const w = norm(t);          // "hi" or "help" in the middle of signing up: ask the question again
        if (msg.photo || ["HELP", "CANCEL", "READ"].includes(cmd) || (!id && (GREET.has(w) || THANKS.has(w)))) return [joinPrompt()];
      }
      if (s === "join_code") {
        if (id === "try_demo") { st.unit = "ds_m"; st.state = "join_role"; return [roleButtons()]; }      // just looking: no meter in hand
        const flat = DIG(t).toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (flat !== K.farm.code && flat.replace(/^CODE/, "") !== K.farm.code) return [askCode(L.bad_code)];
        st.state = "join_unit"; return [unitButtons(L.ask_unit)];
      }
      if (s === "join_unit") {
        const u = unitOf(msg);
        if (!u) return [unitButtons(L.ask_unit)];
        st.unit = u; st.state = "join_role"; return [roleButtons()];
      }
      if (s === "join_role") {
        const w = norm(DIG(t)), role = id.startsWith("role_") ? id.slice(5) : { 1: "worker", 2: "owner", worker: "worker", owner: "owner", manager: "owner",
          [norm(L.role_worker)]: "worker", [norm(L.role_owner)]: "owner" }[w];
        if (!role) return [roleButtons()];
        st.alerts = role === "owner";
        if (st.alerts) { st.state = "join_animals"; return [animalButtons()]; }
        st.state = "ready";
        return joined();
      }
      if (s === "join_animals") {
        if (!id.startsWith("animals_") && !isYes(t) && !isNo(t)) return [animalButtons()];
        st.animals = id === "animals_yes" || isYes(t); st.state = "ready";
        return joined();
      }
      if (id === "demo_read") return readingReply(K.demo_reading[st.unit], false);
      if (id === "demo_alert") {
        const [one, two] = alert(), show = st.animals ? [one, two] : [one];
        show[show.length - 1].buttons.push(menuBtn());
        return [text(L.demo_alert), sticker("careful.webp"), ...show];
      }
      if (cmd === "ALERTS") return [sticker("satellite.webp"), farmCheck()];
      if (id === "alerts_on" || id === "alerts_off") { st.alerts = id === "alerts_on"; return [text(L[id])]; }
      if (cmd === "LANGUAGE") return [sticker("language.webp"), langList(false)];
      if (id.startsWith("lang_") && LANGS.includes(id.slice(5))) { st.lang = id.slice(5); return [text(T().lang_changed)]; }
      if (cmd === "CANCEL") { st.state = "ready"; return [text(L.cancelled)]; }
      if (cmd === "UNITS") { st.state = "set_unit"; return [unitButtons(L.ask_unit)]; }
      if (!id && (s === "ready" || s === "confirm") && !nums(t).length) {
        const w = norm(t);
        if (GREET.has(w) || GREET.has(w.split(" ")[0])) return [sticker("hello.webp"), buttons(fill(L.greet, { lang: L.lang_name, unit: L.units[st.unit] || "–" }),
          [["cmd_language", L.btn_language], ["cmd_units", L.btn_units], ["cmd_help", L.btn_help]])];
        if (THANKS.has(w) || (s === "ready" && YES.has(w))) return [sticker(`thanks_${st.lang}.webp`), text(L.welcome)];
      }
      if (cmd === "HELP") { st.state = "ready"; return [{ type: "list", body: L.help, button: L.menu_btn, rows: Object.entries(L.menu).map(([k, v]) => ["cmd_" + k, v]) }]; }
      if (cmd === "READ") { st.state = "ready"; return [sticker("meter.webp"), text(L.advice.ASK_READING)]; }
      if (msg.photo) { st.state = "photo"; return [sticker("photo.webp"), buttons(L.ask_photo, [["ph_meter", L.ph_meter], ["ph_palm", L.ph_palm]])]; }
      if (id === "ph_meter") { st.state = "ready"; return [text(L.photo_soon)]; }
      if (id === "ph_palm" && s === "photo") { st.state = "ready"; return [sticker("careful.webp"), text(L.pest_saved)]; }
      if (cmd === "PEST") { st.state = "pest"; return [sticker("pest.webp"), text(L.pest_start)]; }
      if (cmd === "MY FARM") return [buttons(fill(L.my_farm, { farm: opts.farm || "DEMO", method: L.methods[K.farm.method], minutes: fmt(K.farm.usual),
        unit: L.units[st.unit] || "?", ec: fmt(st.past[st.past.length - 1]) + " dS/m", date: ((d) => d.getUTCDate() + "/" + (d.getUTCMonth() + 1))(new Date(Date.now() - (st.last != null ? 0 : 7 * 864e5))) })
        + "\n\n" + fill(L.hist, { list: st.past.slice(-8).map((v) => v.toFixed(1)).join(" → ") }) + "\n" + L["trend_" + trend(st.past.slice(-8))] + "\n\n" + L.test_note,
        [["cmd_last", L.menu.last], ["cmd_alerts", L.menu.alerts], menuBtn()])];
      if (cmd === "LAST" || cmd === "WHY") return st.lastAdvice ? [(cmd === "WHY" ? whyMessage : adviceMessage)(st.lastAdvice)] : [text(L.no_advice_yet)];
      if (["FLOW", "EVEN", "SOIL"].includes(cmd)) return [text(J.demo_field_test || L.help)];
      if (s === "set_unit" || s === "unit_check" || id.startsWith("unit_")) {
        const u = unitOf(msg, s !== "unit_check");
        if (u) {
          st.unit = u;
          if (s === "unit_check") return readingReply(st.pending, true);
          st.state = "ready"; return [text(fill(L.unit_saved, { unit: L.units[u] }))];
        }
        if (!id && !nums(t).length) return [unitButtons((s === "unit_check" ? L.ask_unit_first : L.ask_unit) + "\n\n" + L.cancel_hint)];
      }
      if (s === "pest" && !id) { st.state = "ready"; return [sticker("careful.webp"), text(L.pest_saved)]; }
      if (s === "confirm") {
        if (id === "r_yes" || isYes(t)) {
          st.state = "ready"; st.last = st.ec;
          const a = st.lastAdvice = { ...advice(st.ec), usual: K.farm.usual }, tour = st.tour;
          st.past.push(st.ec); st.tour = false;
          return [sticker(K.advice_sticker[a.code] || "water.webp"), adviceMessage(a),
            ...(tour ? [buttons(L.demo_next2, [["demo_alert", L.btn_alert], ["cmd_farm", L.menu.farm], ["cmd_alerts", L.menu.alerts]])] : [])];
        }
        if (id === "r_no" || isNo(t)) { st.state = "ready"; return [text(L.ask_again)]; }
      }
      if (water(t, "ds_m").status !== "none") {
        if (!st.unit) { st.state = "unit_check"; st.pending = t; return [unitButtons(L.ask_unit_first)]; }
        return readingReply(t, false);
      }
      if (id) return [sticker("unsure.webp"), buttons(L.old_button, [menuBtn()])];
      return [sticker("meter.webp"), buttons(L.not_a_number, [menuBtn()])];
    }
    return { reply, alert, st, langList };
  }
  // bot-port:end

  if (S.bot) window.__makeBot = makeBot;       // for scripts/demo_parity.py, which compares this port with the real bot

  // The same phone for the Use the bot page and for the farmer mission (assets/mission/mission.js). Pages without the bot's texts fetch them once.
  window.LiwaPhone = {
    load: () => (S.bot ? Promise.resolve() : fetch(S.base + "assets/bot/bot.json").then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((d) => { S.bot = d.bot; S.botcfg = d.botcfg; })),
    mount: (o) => mountChat(o),
  };

  // Same as whatsapp.ltr(): in right-to-left text, keep "5200 µS/cm = 5.2 dS/m" and "0–30" in left-to-right order.
  const UNIT_RUN = "\\d[\\d.,]*\\s?(?:dS/m|mS/cm|µS/cm|ppm)", LTR_RUN = new RegExp(UNIT_RUN + "(?:\\s=\\s" + UNIT_RUN + ")?|\\d[\\d.]*(?:\\s→\\s\\d[\\d.]*)+|\\d+\\s?[–-]\\s?\\d+%?", "g");
  const ltrRuns = (b) => (/[\u0590-\u08ff]/.test(b) ? b.replace(LTR_RUN, "\u200e$&\u200e") : b);

  // Draw one bot message the way WhatsApp shows it. *bold* as in WhatsApp; reply buttons under the bubble.
  function waMessage(m, onTap) {
    if (m.type === "sticker") {
      const img = document.createElement("img");
      img.className = "msg-sticker"; img.alt = ""; img.width = 150; img.height = 150; img.decoding = "async";
      img.src = S.base + "assets/bot/" + m.name;
      return img;
    }
    const d = document.createElement("div");
    d.className = "msg bot";
    const stamp = () => { const t = document.createElement("span"); t.className = "t"; t.textContent = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); return t; };
    ltrRuns(m.body).split(/(\*[^*\n]+\*)/).forEach((part) => {
      if (/^\*[^*]+\*$/.test(part)) { const b = document.createElement("b"); b.textContent = part.slice(1, -1); d.appendChild(b); }
      else d.appendChild(document.createTextNode(part));
    });
    const items = m.type === "buttons" ? m.buttons : m.type === "list" ? [["__list", "☰ " + m.button]] : [];
    if (items.length) {
      const row = document.createElement("div"); row.className = "wa-btns";
      items.forEach(([id, label]) => {
        const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.dataset.id = id;
        if (onTap) b.addEventListener("click", () => onTap(id, label, m, b)); else b.tabIndex = -1;
        row.appendChild(b);
      });
      d.appendChild(stamp());
      d.appendChild(row);
    } else d.appendChild(stamp());
    return d;
  }

  /* WhatsApp's own notes at the top of a business chat: the day, and that the business uses Meta's service. Put back whenever a chat is cleared. */
  (function chatNotes() {
    const P = S.js && S.js.phone;
    if (!P) return;
    const add = (c) => {
      if (c.querySelector(".wa-sys")) return;
      const n = document.createElement("div"); n.className = "wa-sys"; n.setAttribute("aria-hidden", "true");
      const d = document.createElement("span"); d.textContent = P.today;
      const b = document.createElement("p"); b.textContent = "🔒 " + P.biz;
      n.append(d, b); c.prepend(n);
    };
    $$(".chat").forEach((c) => { add(c); new MutationObserver(() => add(c)).observe(c, { childList: true }); });
  })();

  /* The phones' status bars show the visitor's own time. */
  (function phoneClock() {
    const els = $$(".ph-time");
    const tick = () => els.forEach((e) => { e.textContent = new Date().toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" }); });
    if (els.length) { afterPaint(tick); setInterval(tick, 20000); }
  })();

  /* One live phone: the visitor chats with the ported bot. o: { chat, quick, form, input } elements; optional:
     joined {lang, unit}: skip signing up, as a farm that already uses the bot; chips(bot): suggestions instead of the usual ones;
     onReply(bot, out, msg): called after the bot has answered. */
  function mountChat(o) {
    const { chat, quick, form, input } = o, sendBtn = $("button", form), langs = Object.keys(S.bot || {});
    let bot = makeBot();
    if (!bot) return null;
    const now = () => new Date().toLocaleTimeString(bot.st.lang, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const scroll = () => { chat.scrollTop = chat.scrollHeight; };
    function mine(t) {
      const d = document.createElement("div"); d.className = "msg me"; d.textContent = t;
      const s = document.createElement("span"); s.className = "t"; s.textContent = now(); const k = document.createElement("b"); k.textContent = "✓✓"; s.appendChild(k); d.appendChild(s);
      chat.appendChild(d); scroll();
    }
    // Suggestions under the chat, for each step (the real bot shows none; they only save typing here).
    function suggest() {
      if (o.chips) { quick.innerHTML = ""; quick.classList.remove("rows"); o.chips(bot).forEach((t) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.addEventListener("click", () => send({ text: t }, t)); quick.appendChild(b); }); scroll(); return; }
      const s = bot.st.state, l = bot.st.lang, B = S.bot[l];
      const th = THANK_YOU[l];
      // The same number in the digits of the chosen language (English and Tagalog: Arabic digits, to show that they work).
      const zero = { hi: 0x966, ne: 0x966, ur: 0x6f0, ps: 0x6f0, bn: 0x9e6, ml: 0xd66, ta: 0xbe6, te: 0xc66 }[l] || 0x660;
      const local = (n) => n.replace(/\d/g, (c) => String.fromCharCode(zero + +c)).replace(".", zero === 0x660 || zero === 0x6f0 ? "٫" : ".");
      // Readings in the unit the visitor picked; the last one is typed as if in another unit, to show the check.
      const ex = { ds_m: ["5.2", local("5.2"), "2.1", "14", "5200"], us_cm: ["5200", local("5200"), "2100", "14000", "5.2"],
        ppm: ["2600", local("2600"), "1050", "7000", "5.2"] }[bot.st.unit] || ["5.2", "5200", "2600"];
      const list = s === "new" || s === "stopped" ? ["Hi"] : s === "join_code" ? [S.botcfg.farm.code]
        : s.startsWith("join_") || s === "confirm" || s === "set_unit" || s === "unit_check" ? [] : [ex[0], "🛰️", "☰", "📷", ...ex.slice(1), th, "STOP"];
      quick.innerHTML = ""; quick.classList.remove("rows");
      list.forEach((t) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.addEventListener("click", () => (t === "🛰️" ? pushAlert() : t === "☰" ? send({ text: "HELP" }, B.menu_btn) : t === "📷" ? send({ photo: true }, "📷 🌴") : send({ text: t }, t)));
        if (t === "🛰️") b.textContent = "🔔 " + S.wa[langs.slice(0, 4).includes(l) ? l : "en"].alert_chip; else if (t === "☰") b.textContent = "☰ " + B.menu_btn; else if (t === "📷") b.textContent = "📷";
        if (t === "📷") b.setAttribute("aria-label", B.ask_photo); quick.appendChild(b); });
      scroll();
    }
    let busy = false, alertNo = 0;
    // The satellite alert: the bot writes first, as it would on the day a field turns weak.
    async function pushAlert() {
      if (busy) return;
      const all = bot.alert(), m = all[alertNo++ % all.length];                       // a different example every time
      chat.appendChild(waMessage({ type: "sticker", name: "careful.webp" }, tap)); chat.appendChild(waMessage(m, tap));
      scroll();
    }
    async function send(msg, shown) {
      if (busy) return;
      busy = true; input.value = ""; quick.innerHTML = "";
      mine(shown);
      const out = bot.reply(msg);
      chat.setAttribute("lang", bot.st.lang); chat.dir = RTL.has(bot.st.lang) ? "rtl" : "ltr";
      for (const m of out) {
        if (!reduceMotion) {
          const ty = document.createElement("div"); ty.className = "typing"; ty.innerHTML = "<i></i><i></i><i></i>";
          chat.appendChild(ty); scroll(); await new Promise((r) => setTimeout(r, m.type === "sticker" ? 350 : 600)); ty.remove();
        }
        chat.appendChild(waMessage(m, tap)); scroll();
      }
      input.placeholder = S.botcfg && bot.st.state === "join_code" ? S.botcfg.farm.code : ({ ds_m: "5.2", us_cm: "5200", ppm: "2600" }[bot.st.unit] || "5200");
      busy = false; suggest();
      if (o.onReply) o.onReply(bot, out, msg);
    }
    function tap(id, label, m, btn) {
      if (id === "__list") {          // WhatsApp opens the list as a sheet; here its rows appear as chips
        quick.innerHTML = ""; quick.classList.add("rows");
        m.rows.forEach(([rid, rl]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = rl; b.addEventListener("click", () => send({ id: rid }, rl)); quick.appendChild(b); });
        scroll();
        return;
      }
      btn.classList.add("hit");
      send({ id }, label);
    }
    function start() {
      chat.innerHTML = ""; bot = makeBot();
      input.disabled = false; sendBtn.disabled = false; input.placeholder = "Hi";
      if (o.joined) { Object.assign(bot.st, { state: "ready", lang: o.joined.lang, unit: o.joined.unit, alerts: true, animals: true, tour: false }); chat.lang = bot.st.lang; chat.dir = RTL.has(bot.st.lang) ? "rtl" : "ltr"; input.placeholder = { ds_m: "5.2", us_cm: "5200", ppm: "2600" }[bot.st.unit]; }
      suggest();
    }
    // The bot writes first (an alert). Same order as on WhatsApp: the sticker, then the message.
    const push = (m, stickerName) => { chat.appendChild(waMessage({ type: "sticker", name: stickerName || "careful.webp" }, tap)); chat.appendChild(waMessage(m, tap)); scroll(); };
    form.addEventListener("submit", (e) => { e.preventDefault(); if (input.value.trim()) send({ text: input.value }, input.value); });
    if (o.joined) start(); else onView(chat, start, 0.3);
    return { get bot() { return bot; }, push, start, send, suggest, scroll };
  }
  if ($("#composer")) mountChat({ chat: $("#chat"), quick: $("#quick"), form: $("#composer"), input: $("#chat-input") });

  /* ------------------------------------------------------------------
     Watch it: the same ported bot, fed a scripted week (join, reading, advice, thanks, HELP, STOP).
     Each chapter is a list of what the worker does; the bot's replies are computed, never typed in here.
     ------------------------------------------------------------------ */
  (function waDemo() {
    const root = $("#wa-demo");
    if (!root || !makeBot()) return;
    const chat = $("#wa-chat"), quick = $("#wa-quick"), typingEl = $("#wa-typing");
    const playBtn = $("#wa-play"), chBtns = $$("[data-ch]", root), langBtns = $$("[data-wl]", root);
    let lang = S.lang, run = 0, playing = false, chapter = 0, started = false, bot = null;

    // day: date chip. type: the worker types and sends. tap: the worker taps the reply button with this id.
    function script(l) {
      const W = S.wa[l], th = THANK_YOU[l];
      return [
        [["day", W.day0], ["type", "Hi"], ["tap", "lang_" + l], ["tap", "consent_yes"], ["type", S.botcfg.farm.code], ["tap", "unit_us_cm"], ["tap", "role_owner"], ["tap", "animals_yes"]],
        [["day", W.day1], ["type", { en: "5200", hi: "५२००", ar: "٥٢٠٠", ur: "۵۲۰۰" }[l]]],
        [["tap", "r_yes"], ["tap", "cmd_why"]],
        [["day", W.day2], ["push"]],
        [["type", "HELP"]],
        [["day", W.day3], ["type", "STOP"]],
      ];
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    async function wait(ms, token) {
      let left = ms;
      while (left > 0) {
        if (token !== run) throw 0;
        await sleep(50);
        if (playing) left -= 50;
      }
      if (token !== run) throw 0;
    }
    const scroll = () => { chat.scrollTop = chat.scrollHeight; };
    function add(el) { chat.appendChild(el); scroll(); return el; }
    function mine(text) {
      const d = document.createElement("div"); d.className = "msg me"; d.textContent = text;
      const t = document.createElement("span"); t.className = "t"; t.textContent = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); const k = document.createElement("b"); k.textContent = "✓✓"; t.appendChild(k); d.appendChild(t);
      return add(d);
    }
    function day(text) { const d = document.createElement("div"); d.className = "wa-day"; d.textContent = text; add(d); }
    let last = [];   // the bot's latest messages, to find the button a "tap" presses
    function labelFor(id) {
      for (const m of last) {
        const hit = (m.buttons || m.rows || []).find(([i]) => i === id);
        if (hit) return hit[1];
      }
      return id;
    }
    function botSays(out, instant) {
      last = out;
      const els = [];
      for (const m of out) els.push(add(waMessage(m, null)));
      return els;
    }
    function renderInstant(steps) {
      for (const [k, a] of steps) {
        if (k === "day") day(a);
        else if (k === "push") botSays(bot.alert().slice(0, 2));
        else if (k === "type") { mine(a); botSays(bot.reply({ text: a })); }
        else if (k === "tap") { mine(labelFor(a)); botSays(bot.reply({ id: a })); }
      }
    }
    async function animate([k, a], token) {
      if (k === "day") { day(a); return wait(500, token); }
      if (k === "push") { last = bot.alert().slice(0, 2); await wait(700, token); for (const m of last) { add(waMessage(m, null)); await wait(4200, token); } return; }
      let msg, shown;
      if (k === "tap") {
        const lst = last.find((m) => m.type === "list");
        if (lst && (lst.rows || []).some(([i]) => i === a)) {        // open the list, then pick a row
          const rows = lst.rows.map(([i, l]) => { const b = document.createElement("span"); b.textContent = l; quick.appendChild(b); return [i, b]; });
          await wait(900, token);
          rows.find(([i]) => i === a)[1].classList.add("hit"); await wait(450, token); quick.innerHTML = "";
        } else {
          const btn = [...chat.querySelectorAll(".wa-btns button")].reverse().find((b) => b.dataset.id === a);
          await wait(700, token); if (btn) btn.classList.add("hit"); await wait(450, token);
        }
        msg = { id: a }; shown = labelFor(a);
      } else {
        typingEl.classList.add("on");
        for (const ch of [...a]) { typingEl.textContent += ch; await wait(95, token); }
        await wait(350, token);
        typingEl.textContent = ""; typingEl.classList.remove("on");
        msg = { text: a }; shown = a;
      }
      mine(shown); await wait(500, token);
      const out = bot.reply(msg); last = out;
      for (const m of out) {
        const ty = add(Object.assign(document.createElement("div"), { className: "typing", innerHTML: "<i></i><i></i><i></i>" }));
        await wait(m.type === "sticker" ? 400 : 650, token); ty.remove();
        add(waMessage(m, null));
        await wait(m.type === "sticker" ? 1300 : 700 + Math.min(2600, (m.body || "").length * 14), token);
      }
    }

    const cap = $("#wa-cap"), strip = $(".wa-chapters", root), phone = $(".wa-phone", root);
    function edges() {
      const max = strip.scrollWidth - strip.clientWidth, x = Math.abs(strip.scrollLeft);
      strip.classList.toggle("more-start", max > 2 && x > 2);
      strip.classList.toggle("more-end", max > 2 && x < max - 2);
    }
    strip.addEventListener("scroll", edges, { passive: true });
    strip.addEventListener("keydown", (e) => {
      const k = chBtns.indexOf(document.activeElement);
      if (k < 0) return;
      const rtl = document.dir === "rtl";
      const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      chBtns[(k + step + chBtns.length) % chBtns.length].focus();
    });
    function fit() {
      phone.style.height = "";
      const avail = window.innerHeight - hdr() - 16;
      const r = root.getBoundingClientRect(), ph = phone.getBoundingClientRect().height;
      const side = $(".wa-side", root);
      const two = window.matchMedia("(min-width: 960px)").matches;
      const rest = two ? 0 : r.height - ph;
      const h = Math.max(300, Math.min(640, Math.floor(avail - rest)));
      phone.style.height = h + "px";
      if (two && side.getBoundingClientRect().height > h) phone.style.height = Math.min(avail, side.getBoundingClientRect().height) + "px";
      edges();
    }
    fit();
    window.addEventListener("resize", fit);
    if (document.fonts) document.fonts.ready.then(fit);
    function mark(i, done) {
      const cur = chBtns[Math.min(i, chBtns.length - 1)];
      if (cap) cap.textContent = $("small", cur).textContent;
      if (strip.scrollWidth > strip.clientWidth) {
        const li = cur.parentElement;
        const want = li.offsetLeft - (strip.clientWidth - li.offsetWidth) / 2;
        strip.scrollTo({ left: document.dir === "rtl" ? want - (strip.scrollWidth - strip.clientWidth) : want, behavior: reduceMotion ? "auto" : "smooth" });
      }
      chBtns.forEach((btn, j) => {
        btn.classList.toggle("on", j === i);
        btn.classList.toggle("done", j < i || (done && j === i));
        btn.setAttribute("aria-current", j === i ? "step" : "false");
      });
    }
    function setPlaying(p) {
      playing = p;
      playBtn.textContent = p ? J.anim.pause : J.anim.play;
      root.classList.toggle("paused", !p);
    }
    async function playFrom(i) {
      const token = ++run, chs = script(lang);
      bot = makeBot(); last = [];
      chat.innerHTML = ""; quick.innerHTML = ""; typingEl.textContent = ""; typingEl.classList.remove("on");
      chs.slice(0, i).forEach(renderInstant);
      if (reduceMotion) { renderInstant(chs[i]); chapter = i; mark(i, true); setPlaying(false); return; }
      setPlaying(true);
      try {
        for (let c = i; c < chs.length; c++) {
          chapter = c; mark(c, false);
          const bar = $(".bar", chBtns[c]), steps = chs[c];
          for (let s = 0; s < steps.length; s++) {
            bar.style.transform = `scaleX(${s / steps.length})`;
            await animate(steps[s], token);
          }
          bar.style.transform = "scaleX(1)";
          await wait(500, token);
        }
        mark(chs.length, true); setPlaying(false); chapter = chs.length;
      } catch (_) { /* cancelled by a newer run */ }
    }
    function resetBars() { $$(".bar", root).forEach((b) => (b.style.transform = "")); }
    chBtns.forEach((btn) => btn.addEventListener("click", () => { resetBars(); playFrom(+btn.dataset.ch); }));
    playBtn.addEventListener("click", () => {
      bringIntoView(root);
      if (chapter >= chBtns.length) { resetBars(); return playFrom(0); }
      if (reduceMotion) return playFrom(Math.min(chapter + 1, chBtns.length - 1));
      setPlaying(!playing);
    });
    $("#wa-replay").addEventListener("click", () => { resetBars(); playFrom(0); });
    function setLang(l) {
      lang = l;
      langBtns.forEach((b) => b.setAttribute("aria-pressed", b.dataset.wl === l));
      chat.setAttribute("lang", l); chat.dir = RTL.has(l) ? "rtl" : "ltr";
      quick.setAttribute("lang", l); quick.dir = chat.dir;
    }
    langBtns.forEach((b) => b.addEventListener("click", () => { setLang(b.dataset.wl); if (started) { resetBars(); playFrom(0); } }));
    setLang(lang);
    setPlaying(false);
    onView(root, () => { started = true; playFrom(0); }, 0.3);
  })();

  /* ------------------------------------------------------------------
     Hero parallax, reveal on scroll, active nav
     ------------------------------------------------------------------ */
  // Parallax: sky (stars, moon, Orion) drifts slowest, then far dunes, then the caravan's dune. Off with
  // reduced motion (never started) and in Lite mode.
  if (!reduceMotion) {
    const layers = $$(".hero-art .layer, .hero .orion");
    $$(".hero .orion").forEach((o) => (o.dataset.depth = "0.34"));
    let ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        const lite = document.documentElement.classList.contains("lite");
        if (y < 900) layers.forEach((l) => (l.style.transform = lite ? "" : `translateY(${y * +l.dataset.depth}px)`));
        ticking = false;
      });
    }, { passive: true });

  }

  // Reveal on scroll. Content is visible by default: nothing is hidden before the
  // script runs, so the page is complete without JS, in print and in full-page
  // screenshots. An element gets the short fade-up (.rise) only when it is about to
  // enter the viewport from below; elements already on screen are left alone.
  if (!reduceMotion && "IntersectionObserver" in window) {
    // Headings are never animated. The fade-up lasts 0.25 s plus at most 40 ms of stagger,
    // and starts while the element is still up to 15% of a screen below the fold.
    // The 3D explorer card (.rz) is never faded: it is heavy, and a busy main thread would stretch the fade.
    const rev = $$(".section .card:not(.rz):not(.lm), .fact, .loop, .loop-panel, .sat, .phone, .ladder li, .not-box, .bands, .funnel");
    const ro = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      ro.unobserve(e.target);
      if (e.boundingClientRect.top >= window.innerHeight) {
        e.target.style.animationDelay = (rev.indexOf(e.target) % 3) * 20 + "ms";
        e.target.classList.add("rise");
      }
    }), { threshold: 0.01, rootMargin: "0px 0px 15% 0px" });
    rev.forEach((el) => ro.observe(el));
    window.addEventListener("beforeprint", () => rev.forEach((el) => el.classList.remove("rise")));
  }

  /* ------------------------------------------------------------------
     Phone menu
     ------------------------------------------------------------------ */
  (function menu() {
    const btn = $("#menu-btn"), nav = $("#sections");
    if (!btn) return;
    const set = (open) => { btn.setAttribute("aria-expanded", open); nav.classList.toggle("open", open); };
    btn.addEventListener("click", () => set(btn.getAttribute("aria-expanded") !== "true"));
    nav.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
    document.addEventListener("click", (e) => { if (!e.target.closest(".topbar")) set(false); });
  })();

  // Headroom: the header slides away while the reader scrolls down, so the page gets the room, and comes back the moment they
  // scroll up, point at the top edge, or tab into it. The page's own "On this page" bar moves up into its place. Nothing in the
  // page changes size when it does (--top stays as it is): only the header moves. It stays put at the top of the page, while the
  // phone menu is open, while a sticky 3D scene or the farm drawing is on screen, and on phones turned sideways (no sticky bars).
  (function headroom() {
    if (!topbar) return;
    const root = document.documentElement, menuBtn = $("#menu-btn");
    const holds = [...document.querySelectorAll(".jr.jr-3d, .fw")], onScreen = new Set();
    if (holds.length) { const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? onScreen.add(e.target) : onScreen.delete(e.target)))); holds.forEach((h) => io.observe(h)); }
    let lastY = window.scrollY, run = 0, hidden = false;
    const set = (h) => { if (h !== hidden) { hidden = h; root.classList.toggle("hdr-hide", h); } };
    const keep = () => window.scrollY < 140 || !sticks(topbar) || topbar.contains(document.activeElement) || (menuBtn && menuBtn.getAttribute("aria-expanded") === "true")
      || [...onScreen].some((h) => h.classList.contains("jr") || h.classList.contains("drawing"));
    window.addEventListener("scroll", () => {
      const y = window.scrollY, d = y - lastY; lastY = y;
      if (keep()) { run = 0; set(false); return; }
      run = (d > 0) === (run > 0) ? run + d : d;            // distance travelled in one direction: a small wobble does nothing
      if (run > 28) set(true); else if (run < -14) set(false);
    }, { passive: true });
    topbar.addEventListener("focusin", () => set(false));
    window.addEventListener("mousemove", (e) => { if (hidden && e.clientY < 28) set(false); }, { passive: true });
    // a jump to a part further down the page: the header goes first, so the part lands right under the "On this page" bar
    document.addEventListener("click", (e) => {
      const a = e.target.closest('a[href^="#"]'); const t = a && a.getAttribute("href").length > 1 && document.getElementById(a.getAttribute("href").slice(1));
      if (t && !topbar.contains(a) && t.getBoundingClientRect().top > 0 && sticks(topbar)) set(true);
    });
  })();

  // Dashboard: Jamal steps left of the map's side panel only while the map is on screen; below it he goes back to the corner.
  (function jamalBesideMap() {
    const dash = document.getElementById("dash"); if (!dash) return;
    new IntersectionObserver(([e]) => document.documentElement.classList.toggle("dash-map-on", e.intersectionRatio > 0.35), { threshold: [0, 0.35, 0.6, 1] }).observe(dash);
  })();

  // "On this page" bar: mark the section being read, and keep its pill in view in the bar.
  (function onPageSpy() {
    if (!subbar) return;
    const links = [...subbar.querySelectorAll('a[href^="#"]')];
    const secs = links.map((a) => document.getElementById(a.getAttribute("href").slice(1))).filter(Boolean);
    if (!secs.length) return;
    let cur = null;
    const mark = () => {
      const line = hdr() + window.innerHeight * 0.25;
      let i = -1;
      secs.forEach((s, k) => { if (s.getBoundingClientRect().top <= line) i = k; });
      if (i === cur) return;
      cur = i;
      links.forEach((a, k) => (k === i ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")));
      const a = links[i];
      if (a && subbar.firstElementChild.scrollWidth > subbar.firstElementChild.clientWidth) {
        tabInView(a);
      }
    };
    let raf = 0;
    window.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; mark(); }); }, { passive: true });
    mark();
  })();

  // Phone language menu: close on Escape (focus back on it) or a tap elsewhere.
  (function langMenu() {
    const m = $(".lang-menu");
    if (!m) return;
    document.addEventListener("click", (e) => { if (m.open && !e.target.closest(".lang-menu")) m.open = false; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && m.open) { m.open = false; m.querySelector("summary").focus(); } });
  })();

  /* ------------------------------------------------------------------
     PWA: offline copy and install button
     ------------------------------------------------------------------ */
  (function pwa() {
    if ("serviceWorker" in navigator && SCRIPT_URL && location.protocol !== "file:") {
      // Register once the page is idle, so the worker's script fetch never competes with
      // the page's own files. On failure, log the real cause: the browser's own message
      // ("An unknown error occurred when fetching the script") hides it.
      const reg = () => navigator.serviceWorker.register(new URL("../sw.js", SCRIPT_URL))
        .catch((e) => console.warn("Offline copy not set up:", e && e.name, e && e.message));
      const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
      window.addEventListener("load", () => idle(reg, { timeout: 4000 }));
    }
    const btn = $("#install-btn"), hint = $("#ios-hint");
    if (!btn) return;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone) return;
    // The button sits in the top bar and is always shown (until the app is installed). Where the browser offers an
    // install prompt, a tap opens it; elsewhere a tap opens short instructions (iPhone: Share, Add to Home Screen).
    let deferred = null;
    btn.hidden = false;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    hint.classList.toggle("is-ios", ios);
    const setPop = (on) => { hint.hidden = !on; btn.setAttribute("aria-expanded", String(on)); };
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; });
    window.addEventListener("appinstalled", () => { btn.hidden = true; setPop(false); });
    btn.addEventListener("click", async () => {
      if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; return; }
      setPop(hint.hidden);
    });
    document.addEventListener("click", (e) => { if (!hint.hidden && !e.target.closest(".install-wrap")) setPop(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !hint.hidden) { setPop(false); btn.focus(); } });
  })();

  /* ------------------------------------------------------------------
     Old one-page links (/#try, /#map ...) go to the page that now holds that part.
     ------------------------------------------------------------------ */
  // The bot demo moved from How it works to Use the bot (15 Dec).
  if (S.page === "how" && (location.hash === "#bot" || location.hash === "#wa-demo")) location.replace(S.root + "use/#bot");
  // The Impact page was split on 19 Dec: these parts are on the community page now.
  if (S.page === "partners" && /^#(workers|awareness|languages|lead|community|offer|draw|partner-farms|analytics|involved|data|privacy|sources)$/.test(location.hash)) location.replace(S.root + "community/" + location.hash);
  if (S.page === "partners" && location.hash === "#future") location.replace(S.root + "growth/#future");
  if (S.page === "home" && location.hash) {
    const moved = { problem: "#problem", how: "how/#how", bot: "use/#bot", "wa-demo": "use/#bot", anim: "#problem", with: "how/#with",
      awareness: "community/#awareness", try: "use/#try", use: "use/", advice: "use/#advice", behind: "how/#behind",
      rootzone: "partners/#j-roots", rz: "partners/#j-roots", map: "dashboard/", lm: "dashboard/", involved: "community/#involved",
      data: "community/#data", community: "community/#community", status: "sources/#status" }[location.hash.slice(1)];
    if (moved) location.replace(S.root + moved);
  }

  // One polite live region for short announcements (theme, Lite mode).
  const live = document.createElement("p");
  live.className = "sr-only"; live.setAttribute("aria-live", "polite");
  document.body.appendChild(live);
  const say = (t) => { live.textContent = ""; setTimeout(() => (live.textContent = t), 30); };
  const U = J.ui;

  /* ------------------------------------------------------------------
     Night theme and Lite mode (both remembered on this device)
     ------------------------------------------------------------------ */
  (function displayToggles() {
    const html = document.documentElement, meta = $('meta[name="theme-color"]');
    const themeBtns = $$("[data-theme-toggle]"), liteBtns = $$("[data-lite-toggle]");
    let fxTimer = 0;
    const sync = () => {
      const night = html.getAttribute("data-theme") === "night", lite = html.classList.contains("lite");
      themeBtns.forEach((b) => b.setAttribute("aria-pressed", String(night)));
      liteBtns.forEach((b) => b.setAttribute("aria-pressed", String(lite)));
      if (meta) meta.content = night ? "#14163A" : "#B9773F";
    };
    themeBtns.forEach((b) => b.addEventListener("click", () => {
      const night = html.getAttribute("data-theme") !== "night";
      // On the home page, the sky plays a short sunset or sunrise (CSS, class on <html>); with reduced motion or
      // Lite mode, or on pages without the hero, the theme swaps at once.
      if ($(".hero-art") && !matchMedia("(prefers-reduced-motion: reduce)").matches && !html.classList.contains("lite")) {
        clearTimeout(fxTimer); html.classList.remove("fx-sunset", "fx-sunrise"); void html.offsetWidth;
        html.classList.add(night ? "fx-sunset" : "fx-sunrise");
        fxTimer = setTimeout(() => html.classList.remove("fx-sunset", "fx-sunrise"), 1800);
      }
      if (night) html.setAttribute("data-theme", "night"); else html.removeAttribute("data-theme");
      try { localStorage.setItem("theme", night ? "night" : "day"); } catch (_) {}
      sync(); say(night ? U.night_on + (html.dataset.moon ? " " + html.dataset.moon : "") : U.night_off);
      window.dispatchEvent(new CustomEvent("themechange", { detail: { night } }));
    }));
    liteBtns.forEach((b) => b.addEventListener("click", () => {
      const lite = !html.classList.contains("lite");
      html.classList.toggle("lite", lite);
      try { localStorage.setItem("lite", lite ? "1" : "0"); } catch (_) {}
      sync(); say(lite ? U.lite_on : U.lite_off);
      window.dispatchEvent(new CustomEvent("litechange", { detail: { lite } }));
    }));
    // Low battery (where the browser tells): switch to Lite mode unless the reader chose otherwise.
    if (navigator.getBattery) navigator.getBattery().then((bat) => {
      const check = () => {
        let chosen = null; try { chosen = localStorage.getItem("lite"); } catch (_) {}
        if (chosen === null && !bat.charging && bat.level <= 0.2 && !html.classList.contains("lite")) {
          html.classList.add("lite"); sync(); window.dispatchEvent(new CustomEvent("litechange", { detail: { lite: true } }));
        }
      };
      check(); bat.addEventListener("levelchange", check); bat.addEventListener("chargingchange", check);
    }).catch(() => {});
    // A slow computer shows itself in the first seconds: if half of the frames take longer than 50 ms, the moving
    // pictures stop for this visit. Nothing is saved, and the Lite mode button still decides.
    const chosen = (() => { try { return localStorage.getItem("lite"); } catch (_) { return null; } })();
    if (chosen === null && !html.classList.contains("lite") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const gaps = []; let last = 0;
      const tick = (t) => {
        if (document.hidden) { last = 0; } else if (last) { gaps.push(t - last); }
        last = document.hidden ? 0 : t;
        if (gaps.length < 45) { requestAnimationFrame(tick); return; }
        gaps.sort((a, b) => a - b);
        if (gaps[22] > 50 && !html.classList.contains("lite")) {
          html.classList.add("lite"); html.dataset.auto = "slow"; sync();
          window.dispatchEvent(new CustomEvent("litechange", { detail: { lite: true } }));
        }
      };
      const go = () => setTimeout(() => requestAnimationFrame(tick), 2500);
      if (document.readyState === "complete") go(); else window.addEventListener("load", go);
    }
    sync();
  })();

  /* ------------------------------------------------------------------
     Search across every page in all four languages.
     The index (search-index.json) is written by the build; loaded on first use.
     ------------------------------------------------------------------ */
  (function search() {
    const dlg = $("#search"), btn = $("#search-btn"), q = $("#search-q"), res = $("#search-res"), status = $("#search-live");
    if (!dlg || !btn || typeof dlg.showModal !== "function") { if (btn) btn.hidden = true; return; }
    let index = null, loading = null, timer = 0;
    // Fold case, accents and letter variants, so "مزرعه" finds "مزرعة" and "6,2" finds "6.2".
    const fold = (t) => t.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
      .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 0x6F0)
      .replace(/[०-९]/g, (c) => c.charCodeAt(0) - 0x966)
      .replace(/[أإآٱ]/g, "ا").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[ةۀہ]/g, "ه").replace(/ـ/g, "")
      .replace(/[“”«»"'’‘]/g, "");
    const load = () => loading || (loading = fetch(S.base + "search-index.json").then((r) => r.json()).then((d) => {
      index = d.map((e) => ({ ...e, ft: fold(e.t), fx: fold(e.x) }));
    }).catch(() => { index = []; }));
    const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    function snippet(text, ftext, tok) {
      const i = Math.max(0, ftext.indexOf(tok));
      const a = Math.max(0, i - 50), b = Math.min(text.length, i + 110);
      // Folding keeps positions close enough for a short excerpt; the mark is best effort.
      const part = (a ? "…" : "") + text.slice(a, b) + (b < text.length ? "…" : "");
      return esc(part);
    }
    function run() {
      const raw = q.value.trim();
      res.innerHTML = "";
      if (!raw) { status.textContent = ""; return; }
      if (!index) { load().then(run); return; }
      const toks = fold(raw).split(/\s+/).filter(Boolean);
      const hits = [];
      for (const e of index) {
        if (!toks.every((t) => e.ft.includes(t) || e.fx.includes(t))) continue;
        let score = (e.l === S.lang ? 100 : 0);
        toks.forEach((t) => { if (e.ft.includes(t)) score += 20; const k = e.fx.indexOf(t); if (k >= 0) score += 10 - Math.min(9, k / 80); });
        hits.push([score, e]);
      }
      hits.sort((a, b) => b[0] - a[0]);
      const top = hits.slice(0, 24);
      top.forEach(([, e]) => {
        const li = document.createElement("li"), a = document.createElement("a");
        a.href = S.base + e.u; a.lang = e.l; a.dir = e.l === "ar" || e.l === "ur" ? "rtl" : "ltr";
        a.innerHTML = (e.l !== S.lang ? `<span class="s-lang">${esc(U.langs[e.l])}</span>` : "") +
          `<b>${esc(e.t)}</b><small>${snippet(e.x, e.fx, toks[0])}</small>`;
        a.addEventListener("click", () => dlg.close());
        li.appendChild(a); res.appendChild(li);
      });
      status.textContent = top.length ? fill(U.search_n, { n: hits.length }) : fill(U.search_none, { q: raw });
      if (!top.length) { const li = document.createElement("li"); li.className = "search-help"; li.textContent = status.textContent; res.appendChild(li); }
    }
    const open = () => { load(); dlg.showModal(); q.focus(); q.select(); };
    btn.addEventListener("click", open);
    $("#search-close").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => btn.focus());
    q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 120); });
    q.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { const f = $("a", res); if (f) { e.preventDefault(); f.focus(); } } });
    res.addEventListener("keydown", (e) => {
      const links = $$("a", res), k = links.indexOf(document.activeElement);
      if (k < 0 || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
      e.preventDefault();
      const n = k + (e.key === "ArrowDown" ? 1 : -1);
      if (n < 0) q.focus(); else if (links[n]) links[n].focus();
    });
    document.addEventListener("keydown", (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
      if ((e.key === "/" && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); if (!dlg.open) open(); }
    });
  })();

  /* ------------------------------------------------------------------
     Glossary: every technical word, unit and short form (site/i18n/*.json, "gl") gets a dotted line, once per
     paragraph. Tapping it opens a small box beside the word: what it means, and a link to the glossary.
     Text that scripts write later (the dashboard, the salt check, the mission) is covered too.
     ------------------------------------------------------------------ */
  (function glossary() {
    const main = $("#main");
    if (!main || !S.gl || !S.gl.length) return;
    const SKIP = "a, button, summary, h1, h2, h3, h4, label:not(.lbl), script, style, svg, code, output, input, select, textarea, noscript, [aria-hidden='true'], .sr-only, .phone, .st-chat, .su-tip, .on-page, .gloss, .cit-ref [lang='en'], .gl-term, .gl-pop";
    const BLOCK = "p, li, td, th, dd, dt, figcaption, legend, label, div";
    const byForm = new Map();
    S.gl.forEach((t) => t.alt.split("|").forEach((f) => f && !byForm.has(f.toLowerCase()) && byForm.set(f.toLowerCase(), { t, f })));
    const esc = (f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const forms = [...byForm.keys()].sort((a, b) => b.length - a.length);
    // Whole words only, longest first ("leaching requirement" before "leaching"). English words may end in s;
    // Arabic words may carry a joined "and", "with", "for" or "the".
    const pre = S.lang === "ar" ? "[وفبلك]{0,2}(?:ال)?" : "";
    const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${pre})(${forms.map(esc).join("|")})(?:(?<=[a-z])s)?(?![\\p{L}\\p{M}\\p{N}])`, "giu");
    // Short forms written in capitals (SI, EC, ET) only count in capitals.
    const exact = (f) => f === f.toUpperCase() && f !== f.toLowerCase();

    function mark(node) {
      const el = node.parentElement, text = node.nodeValue;
      if (!el || text.length < 2 || el.closest(SKIP)) return;
      const block = el.closest(BLOCK);
      if (!block || !main.contains(block)) return;
      const hits = [];
      for (const m of text.matchAll(re)) {
        const { t, f } = byForm.get(m[1].toLowerCase()) || {};
        if (!t || (exact(f) && m[1] !== f)) continue;
        if (hits.some((h) => h.t === t) || block.querySelector(`.gl-term[data-g="${t.id}"]`)) continue;
        hits.push({ t, at: m.index, len: m[0].length });
      }
      if (!hits.length) return;
      const frag = document.createDocumentFragment();
      let pos = 0;
      hits.forEach(({ t, at, len }) => {
        frag.append(text.slice(pos, at));
        const b = document.createElement("span");
        b.className = "gl-term"; b.dataset.g = t.id; b.tabIndex = 0; b.textContent = text.slice(at, at + len);
        b.setAttribute("role", "button"); b.setAttribute("aria-expanded", "false");
        frag.append(b); pos = at + len;
      });
      frag.append(text.slice(pos));
      if (/flex|grid/.test(getComputedStyle(el).display)) {   // keep the sentence one item in a flex row
        const one = document.createElement("span"); one.append(frag); node.replaceWith(one);
      } else node.replaceWith(frag);
    }
    function scan(root) {
      const el = root.nodeType === 3 ? root.parentElement : root;
      if (!el || !el.isConnected || el.nodeType !== 1 || el.closest(SKIP)) return;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
      if (root.nodeType === 3) nodes.push(root);
      while (w.nextNode()) nodes.push(w.currentNode);
      nodes.forEach(mark);
    }
    afterPaint(() => {
      scan(main);
      new MutationObserver((recs) => recs.forEach((r) => {
        if (r.type === "characterData") scan(r.target); else r.addedNodes.forEach(scan);
      })).observe(main, { childList: true, characterData: true, subtree: true });
    });

    // One box, moved to the word that was tapped. It is drawn above everything else (popover), so no card cuts it off.
    const pop = document.createElement("span"), top = typeof pop.showPopover === "function";
    pop.className = "gl-pop"; pop.id = "gl-pop"; pop.dir = document.documentElement.dir || "ltr"; pop.setAttribute("role", "note");
    if (top) pop.setAttribute("popover", "manual");
    let cur = null;
    function place() {
      if (!cur) return;
      if (!cur.isConnected) { close(); return; }
      const r = cur.getClientRects()[0], vw = document.documentElement.clientWidth, vh = window.innerHeight;
      if (!r || r.bottom < hdr() || r.top > vh) { close(); return; }
      const w = pop.offsetWidth, h = pop.offsetHeight, mid = r.left + r.width / 2;
      const x = clamp(mid - w / 2, 10, Math.max(10, vw - w - 10));
      const above = r.bottom + h + 14 > vh && r.top - h - 14 > hdr();
      pop.classList.toggle("above", above);
      pop.style.left = x + "px"; pop.style.top = (above ? r.top - h - 10 : r.bottom + 10) + "px";
      pop.style.setProperty("--ax", clamp(mid - x, 18, w - 18) + "px");
    }
    function close(focus) {
      if (!cur) return;
      const b = cur; cur = null;
      b.setAttribute("aria-expanded", "false"); b.removeAttribute("aria-describedby");
      pop.remove();
      if (focus && b.isConnected) b.focus();
    }
    function open(b) {
      const t = S.gl.find((x) => x.id === b.dataset.g);
      close(); cur = b;
      const name = document.createElement("b"); name.textContent = t.t;
      const x = document.createElement("button"); x.type = "button"; x.className = "gl-x"; x.setAttribute("aria-label", U.gl_close); x.textContent = "×";
      x.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); close(true); });
      const d = document.createElement("span"); d.className = "gl-d"; d.textContent = t.d;
      const a = document.createElement("a"); a.href = S.root + "sources/#g-" + t.id; a.textContent = U.gl_more;
      pop.replaceChildren(name, x, d, a);
      b.after(pop);
      if (top) pop.showPopover();
      b.setAttribute("aria-expanded", "true"); b.setAttribute("aria-describedby", "gl-pop");
      place();
    }
    document.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest(".gl-term");
      if (b) { e.preventDefault(); if (b === cur) close(); else open(b); }
      else if (cur && !pop.contains(e.target)) close();
    });
    document.addEventListener("keydown", (e) => {
      const b = e.target.closest && e.target.closest(".gl-term");
      if (b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (b === cur) close(); else open(b); }
      else if (e.key === "Escape" && cur) close(true);
    });
    window.addEventListener("scroll", place, { passive: true, capture: true });
    window.addEventListener("resize", place);
  })();

  /* ------------------------------------------------------------------
     Page tab bar: a fade on the edge that still has tabs beyond it, so a cut-off label reads as "scroll".
     ------------------------------------------------------------------ */
  (function tabFade() {
    const bar = $(".on-page-bar"), row = bar && bar.querySelector(".wrap");
    if (!row) return;
    const upd = () => {
      const max = row.scrollWidth - row.clientWidth, pos = Math.abs(row.scrollLeft);
      bar.classList.toggle("fade-end", max > 2 && pos < max - 2);
      bar.classList.toggle("fade-start", max > 2 && pos > 2);
    };
    row.addEventListener("scroll", upd, { passive: true }); window.addEventListener("resize", upd); upd();
    const cur = row.querySelector('[aria-current="location"]'); if (cur) tabInView(cur);
  })();

  /* ------------------------------------------------------------------
     Jamal, the guide on every page (scripts/site/parts/jamal.html). One answer at a time, with the way to the page that shows it.
     Answers are written in advance; nothing is sent anywhere. Not a live AI.
     ------------------------------------------------------------------ */
  (function assistant() {
    const launch = $("#mc-launch"), panel = $("#mc-panel");
    if (!launch || !panel || !S.mc) return;
    const host = launch.closest(".mc"), list = $("#mc-list"), answer = $("#mc-answer"), grip = $("#mc-grip"), body = panel.querySelector(".mc-body");
    const make = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
    const set = (open) => { launch.setAttribute("aria-expanded", String(open)); panel.hidden = !open; host.classList.toggle("mc-open", open); if (open) { size(height); $("#mc-close").focus(); } else launch.focus(); };
    // height: dragged by the top edge, with the arrow keys on it, or with the button; remembered on this device
    const least = 340, most = () => innerHeight - 24;
    let height = 480; try { height = +localStorage.getItem("mc-h") || 480; } catch (_) { /* private mode: fine */ }
    function size(h, keep) {
      const m = most(), v = Math.max(Math.min(least, m), Math.min(m, h)); panel.style.blockSize = v + "px";
      const p = Math.round((v - Math.min(least, m)) / Math.max(1, m - least) * 100); grip.setAttribute("aria-valuenow", p);
      if (keep) { height = v; try { localStorage.setItem("mc-h", Math.round(v)); } catch (_) { /* fine */ } }
    }
    let from = null;
    grip.addEventListener("pointerdown", (e) => { from = { y: e.clientY, h: panel.offsetHeight }; grip.setPointerCapture(e.pointerId); e.preventDefault(); });
    grip.addEventListener("pointermove", (e) => { if (from) size(from.h + from.y - e.clientY, true); });
    ["pointerup", "pointercancel"].forEach((k) => grip.addEventListener(k, () => { from = null; }));
    grip.addEventListener("keydown", (e) => { const d = { ArrowUp: 50, ArrowDown: -50 }[e.key]; if (d) { e.preventDefault(); size(panel.offsetHeight + d, true); } });
    addEventListener("resize", () => { if (!panel.hidden) size(height); });
    // Once the reader scrolls, the label folds away so only the round mascot covers the page.
    let mini = false;
    const onScroll = () => { const m = window.scrollY > 120 && panel.hidden; if (m !== mini) { mini = m; host.classList.toggle("mc-mini", m); } };
    window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
    // Jamal's moods (pictures: scripts/site/jamal_art.py). He says hello with his arms up, winks when you point at him,
    // shows hearts when you open the chat, puts a paw to his chin over a question, laughs at the answer, is surprised
    // when the chat grows, smiles goodbye, yawns and sinks into his circle when left alone, and after three answers puts
    // on his sunglasses. The page also moves him (hop, tilt, bounce, nod, doze); a mood with no picture just moves.
    const pics = $$(".mascot image", host), main = pics.map((i) => i.getAttribute("href"));
    const svg = $(".mascot", host), own = new Set(svg && svg.dataset.moods ? svg.dataset.moods.split(",") : []);
    // fetched once the page has settled (hello first, as he waves on arrival), so they never slow the page itself
    // Holidays, by the reader's own calendar (or ?jamal=xmas / ?jamal=newyear to see them any day).
    // Christmas, 24-26 December: every mood has a Santa-hat picture (xmas-<mood>); at rest he sits with gifts and a tree.
    // New Year, 31 December and 1 January: he wishes a happy new year, fireworks go off in the chat, and his message points
    // to what comes next for the project, as it enters a new phase with the new year.
    const now = new Date(), M = now.getMonth(), D = now.getDate(), q = location.search;
    const xmas = own.has("xmas-idle") && (/[?&]jamal=xmas\b/.test(q) || (M === 11 && D >= 24 && D <= 26));
    const newYear = /[?&]jamal=newyear\b/.test(q) || (M === 11 && D === 31) || (M === 0 && D === 1);
    const nyYear = M === 11 ? now.getFullYear() + 1 : now.getFullYear();
    const picFor = (m) => {
      if (xmas) { const h = "xmas-" + (m === "listen" ? "idle" : m); if (own.has(h)) return h; }
      if (newYear && (m === "idle" || m === "listen")) return "cool";          // party sunglasses
      return own.has(m) && !m.startsWith("xmas-") ? m : "";
    };
    const fetchMoods = () => own.forEach((m) => { if (m !== "hello" && (xmas || !m.startsWith("xmas-"))) { const i = new Image(); i.src = host.dataset.art + m + ".webp"; } });
    addEventListener("load", () => setTimeout(fetchMoods, 2500), { once: true });
    let moodT = 0, nap = 0, seen = 0;
    const rest = () => (panel.hidden ? "idle" : "listen");
    const mood = (m, ms) => {
      clearTimeout(moodT); host.dataset.mood = m;
      const f = picFor(m);
      pics.forEach((i, k) => i.setAttribute("href", f ? host.dataset.art + f + ".webp" : main[k]));
      if (ms) moodT = setTimeout(() => mood(rest()), ms);
    };
    const awake = () => {
      clearTimeout(nap); if (host.dataset.mood === "sleepy") mood("hello", 1800);
      nap = setTimeout(() => { if (panel.hidden && !launch.matches(":hover")) mood("sleepy"); }, 45000);
    };
    ["pointermove", "keydown", "scroll", "touchstart"].forEach((k) => addEventListener(k, awake, { passive: true }));
    mood("hello", 2800); awake();
    // while he waits in his corner he keeps busy: every few seconds a wave, a wink, a laugh, hearts or his sunglasses,
    // then back to resting. Not while the chat is open, while you point at him, or while he dozes.
    const BUSY = ["hello", "peek", "happy", "hello", "love", "cool"];
    setInterval(() => {
      if (host.dataset.mood === "idle" && panel.hidden && !play && !document.hidden) mood(BUSY[Math.floor(Math.random() * BUSY.length)], 2200);
    }, 7000);
    // pointing at him (the button, or his picture in the chat) runs through his moods until the pointer leaves
    const PLAY = ["peek", "love", "surprised", "happy", "cool", "think", "hello"];
    let play = 0, step = 0;
    const startPlay = () => { if (play) return; step = 0; mood(PLAY[0]); play = setInterval(() => mood(PLAY[++step % PLAY.length]), 1100); };
    const stopPlay = () => { if (!play) return; clearInterval(play); play = 0; mood(rest()); };
    const avatar = $(".mc-avatar", host);
    [launch, avatar].forEach((el) => { if (!el) return; el.addEventListener("pointerenter", startPlay); el.addEventListener("pointerleave", stopPlay); });
    launch.addEventListener("focus", () => { if (host.dataset.mood === "idle") mood("peek"); });
    launch.addEventListener("blur", () => { if (host.dataset.mood === "peek") mood("idle"); });
    if (avatar) avatar.addEventListener("click", () => mood(PLAY[Math.floor(Math.random() * PLAY.length)], 1600));
    const hello = $(".mc-hello", host), bubble = $(".mc-hi", host);
    let nyMsg = null;
    const NY = S.mcny || {};
    if (newYear) {
      host.classList.add("mc-ny-on");
      if (bubble && NY.ny_bubble) bubble.textContent = NY.ny_bubble.replace("{y}", nyYear);
      if (hello && NY.ny_msg) {                          // his New Year message, right under his greeting
        nyMsg = make("div", "mc-hello mc-ny", "");
        nyMsg.append(make("p", "", NY.ny_msg.replace("{y}", nyYear)));
        const go = make("a", "btn btn-primary mc-go", NY.ny_go); go.href = host.dataset.next;
        go.addEventListener("click", () => set(false));
        nyMsg.append(go); hello.after(nyMsg);
      }
    }
    // fireworks in the chat (New Year only; not for readers who turn motion off)
    let fw = null;
    const fireworks = (ms) => {
      if (!newYear || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (!fw) { fw = document.createElement("canvas"); fw.className = "mc-fw"; fw.setAttribute("aria-hidden", "true"); panel.append(fw); }
      const c = fw, x = c.getContext("2d"), dpr = devicePixelRatio || 1, end = performance.now() + ms, parts = [];
      const fit = () => { c.width = panel.clientWidth * dpr; c.height = panel.clientHeight * dpr; };
      fit();
      const COL = ["#E8A317", "#E2483D", "#2E9BD6", "#3FA34D", "#D0469A", "#F08A24"];
      const burst = () => {
        const cx = (0.15 + Math.random() * 0.7) * c.width, cy = (0.06 + Math.random() * 0.34) * c.height;
        const col = COL[Math.floor(Math.random() * COL.length)], n = 56, sp = (1.6 + Math.random() * 1.2) * dpr;
        for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, v = sp * (0.55 + Math.random() * 0.6);
          parts.push({ x: cx, y: cy, px: cx, py: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, col, s: (1.4 + Math.random()) * dpr }); }
      };
      let next = 0;
      const tick = (t) => {
        if (panel.hidden) { x.clearRect(0, 0, c.width, c.height); return; }
        if (t < end && t > next) { burst(); next = t + 320 + Math.random() * 380; }
        x.clearRect(0, 0, c.width, c.height);
        x.lineCap = "round";
        for (const p of parts) {
          p.px = p.x; p.py = p.y; p.x += p.vx; p.y += p.vy; p.vy += 0.03 * dpr; p.vx *= 0.982; p.vy *= 0.99; p.life -= 0.011;
          if (p.life <= 0) continue;
          x.globalAlpha = Math.min(1, p.life * 1.4);
          x.strokeStyle = p.col; x.lineWidth = p.s;                       // a short trail behind each spark
          x.beginPath(); x.moveTo(p.x - p.vx * 5, p.y - p.vy * 5); x.lineTo(p.x, p.y); x.stroke();
          x.fillStyle = "#FFF8E0"; x.beginPath(); x.arc(p.x, p.y, p.s * 0.7, 0, 7); x.fill();
        }
        x.globalAlpha = 1;
        for (let k = parts.length - 1; k >= 0; k--) if (parts[k].life <= 0) parts.splice(k, 1);
        if (t < end || parts.length) requestAnimationFrame(tick); else x.clearRect(0, 0, c.width, c.height);
      };
      requestAnimationFrame(tick);
    };
    if (nyMsg) nyMsg.addEventListener("click", (e) => { if (!e.target.closest("a")) { fireworks(2500); mood("hello", 1800); } });
    const stamp = () => { if (hello && !hello.dataset.time) hello.dataset.time = new Date().toLocaleTimeString(document.documentElement.lang || undefined, { hour: "numeric", minute: "2-digit" }); };
    launch.addEventListener("click", () => { clearInterval(play); play = 0; stamp(); set(panel.hidden); if (!panel.hidden) { mood(newYear ? "hello" : "love", 1800); fireworks(6000); } });
    $("#mc-close").addEventListener("click", () => { set(false); mood("bye", 1600); });
    grip.addEventListener("pointerdown", () => mood("surprised", 1200));     // dragging the chat taller surprises him
    panel.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
    const back = (focus) => { answer.hidden = true; list.hidden = false; if (focus) focus.focus(); };
    $$("[data-q]", panel).forEach((b) => b.addEventListener("click", () => {
      const f = S.mc[b.dataset.q], home = make("button", "mc-back", S.mcback), go = make("a", "btn btn-primary mc-go", f.p);
      home.type = "button"; home.addEventListener("click", () => back(b)); go.href = f.u; go.addEventListener("click", () => { back(); set(false); });
      answer.replaceChildren(home, make("p", "mc-msg me", f.q), make("p", "mc-msg", f.a), go);
      list.hidden = true; answer.hidden = false; body.scrollTop = 0; home.focus();
      seen += 1; mood("think");          // no timer of its own: the answer below decides what comes next
      setTimeout(() => {
        if (host.dataset.mood !== "think") return;
        const cool = seen % 3 === 0; mood(cool ? "cool" : "happy", 2000);
        if (cool && !answer.hidden) {          // every third answer he also sends his sunglasses sticker, as on WhatsApp
          const st = make("img", "mc-sticker"); st.src = host.dataset.art + "cool.webp"; st.alt = ""; st.width = st.height = 200;
          answer.insertBefore(st, $(".mc-go", answer));
        }
      }, 900);
    }));
  })();
  // Owner sign-in: the top bar button (and the cards on the map) lead to the sign-in page, which also shows how to install
  // the dashboard. An owner who ticked "Next time, take me straight to sign in" there goes straight to the owner app instead.
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[data-owner]");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    try { if (localStorage.getItem("owner-direct") === "1") { e.preventDefault(); location.href = a.dataset.owner; } } catch (_) {}
  });
})();
