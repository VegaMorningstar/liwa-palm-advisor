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
  const LANGS = ["en", "hi", "ar", "ur"];
  const RTL = new Set(["ar", "ur"]);
  const LANG_NAMES = { en: "English", hi: "हिन्दी", ar: "العربية", ur: "اردو" };
  const HELLO_ALL = "Hello! 👋 Choose your language.\nनमस्ते! अपनी भाषा चुनें।\nمرحباً! اختر لغتك.\nالسلام علیکم! اپنی زبان منتخب کریں۔";
  // Sticky header height, kept in --hdr for scroll-margin-top and the fit-to-screen code.
  const topbar = $(".topbar");
  const hdr = () => (topbar ? topbar.getBoundingClientRect().height : 0);
  const setHdr = () => document.documentElement.style.setProperty("--hdr", Math.round(hdr()) + "px");
  setHdr();
  window.addEventListener("resize", setHdr);
  // Scroll so the whole element sits just below the header, unless it is already fully visible.
  function bringIntoView(el) {
    const r = el.getBoundingClientRect(), top = hdr() + 8;
    if (r.top >= top - 2 && r.bottom <= window.innerHeight + 2) return;
    window.scrollTo({ top: window.scrollY + r.top - top, behavior: reduceMotion ? "auto" : "smooth" });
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
    const raw = (1 / (1 - lr) - 1) * 100; // applied water factor 1/(1-LR)
    const rounded = Math.max(ROUND_PCT, Math.round(raw / ROUND_PCT) * ROUND_PCT);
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
      out.classList.remove("flash"); void out.offsetWidth; out.classList.add("flash");
    }
    range.addEventListener("input", () => { num.value = range.value; renderCalc(); });
    num.addEventListener("input", () => { range.value = num.value; renderCalc(); });
    $$("input[name=method]").forEach((r) => r.addEventListener("change", renderCalc));
    pools.addEventListener("change", renderCalc);
    renderCalc();
  })();

  /* ------------------------------------------------------------------
     Satellite flag rule (illustrative numbers, labelled on the page)
     Rule from BUILD_SPEC.md 4.6: flag after 2 consecutive z <= -1.5;
     clear after 2 consecutive z > -1.0.
     ------------------------------------------------------------------ */
  (function satellite() {
    const satBox = $("#sat-blocks"), satRange = $("#sat-range");
    if (!satRange) return;
    const SERIES = {
      A: [0.2, 0.1, -0.3, 0.0, 0.4, 0.2, -0.1, 0.1],
      B: [-0.4, -0.6, -0.2, -0.9, -0.5, -0.3, -0.6, -0.2],
      C: [0.3, -0.2, -0.8, -1.6, -1.9, -1.7, -0.8, -0.4],
      D: [0.1, 0.3, -1.6, -0.7, -0.4, 0.0, 0.2, 0.3],
    };
    function stateAt(zs, i) {
      let flagged = false, low = 0, ok = 0, wasFlagged = false;
      for (let k = 0; k <= i; k++) {
        low = zs[k] <= -1.5 ? low + 1 : 0;
        ok = zs[k] > -1.0 ? ok + 1 : 0;
        if (!flagged && low >= 2) { flagged = true; wasFlagged = true; }
        if (flagged && ok >= 2) flagged = false;
      }
      if (flagged) return { cls: "flag", tag: J.sat.flag };
      if (zs[i] <= -1.5) return { cls: "low", tag: J.sat.watch };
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
     Chat demo. Hindi and Arabic are drafts awaiting native-speaker review.
     ------------------------------------------------------------------ */
  (function chatDemo() {
    const chat = $("#chat"), quick = $("#quick"), form = $("#composer");
    if (!form) return;
    const input = $("#chat-input"), sendBtn = $("button", form);
    const T = S.chat;
    const st = { lang: S.lang, method: null, step: "lang", pending: null };
    // Message times in the chat's own language and digits, 24-hour clock (no "AM/PM" in English).
    const now = () => new Date().toLocaleTimeString(st.lang, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

    // Accept Western, Arabic-Indic (٠-٩), Extended Arabic-Indic (۰-۹) and Devanagari (०-९) digits,
    // and comma or Arabic decimal separator (٫) as the decimal point. BUILD_SPEC.md 5.3.
    function parseReading(text) {
      const norm = [...text].map((ch) => {
        const c = ch.charCodeAt(0);
        if (c >= 0x660 && c <= 0x669) return String(c - 0x660);
        if (c >= 0x6f0 && c <= 0x6f9) return String(c - 0x6f0);
        if (c >= 0x966 && c <= 0x96f) return String(c - 0x966);
        if (ch === "٫" || ch === ",") return ".";
        return ch;
      }).join("");
      const m = norm.match(/\d+(?:\.\d+)?/);
      return m ? parseFloat(m[0]) : null;
    }
    function bubble(text, who) {
      const d = document.createElement("div");
      d.className = "msg " + who;
      d.textContent = text;
      const t = document.createElement("span"); t.className = "t"; t.textContent = now() + (who === "me" ? " ✓✓" : "");
      d.appendChild(t);
      chat.appendChild(d);
      chat.scrollTop = chat.scrollHeight;
    }
    async function bot(text) {
      if (!reduceMotion) {
        const ty = document.createElement("div");
        ty.className = "typing"; ty.innerHTML = "<i></i><i></i><i></i>";
        chat.appendChild(ty); chat.scrollTop = chat.scrollHeight;
        await new Promise((r) => setTimeout(r, 650));
        ty.remove();
      }
      bubble(text, "bot");
    }
    function chips(list) {
      quick.innerHTML = "";
      list.forEach(([label, fn]) => {
        const b = document.createElement("button"); b.type = "button"; b.textContent = label;
        b.addEventListener("click", fn); quick.appendChild(b);
      });
    }
    function enableInput(on) {
      input.disabled = !on; sendBtn.disabled = !on;
      input.placeholder = T[st.lang].ph;
      if (on) input.focus({ preventScroll: true });
    }
    async function start() {
      chat.innerHTML = ""; st.step = "lang"; enableInput(false);
      await bot(HELLO_ALL);
      const order = [S.lang, ...LANGS.filter((l) => l !== S.lang)];
      chips(order.map((l) => [LANG_NAMES[l], () => pickLang(l)]));
    }
    async function pickLang(l) {
      st.lang = l; chips([]);
      bubble(LANG_NAMES[l], "me");
      await bot(T[l].method);
      chips(Object.entries(T[l].methods).map(([k, label]) => [label, () => pickMethod(k, label)]));
    }
    async function pickMethod(k, label) {
      st.method = k; chips([]); bubble(label, "me");
      st.step = "reading";
      await bot(T[st.lang].ask);
      enableInput(true);
      chips([["6.2", () => send("6.2")], ["٦٫٢", () => send("٦٫٢")], ["६.२", () => send("६.२")], ["2.1", () => send("2.1")], ["62", () => send("62")]]);
    }
    async function send(text) {
      if (st.step !== "reading" || !text.trim()) return;
      chips([]); input.value = ""; enableInput(false);
      bubble(text, "me");
      const L = T[st.lang], n = parseReading(text);
      if (n === null) { await bot(L.nonum); return askAgain(); }
      if (n < 0.1 || n > 20) { await bot(fill(L.range, { n })); return askAgain(); }
      st.pending = n; st.step = "confirm";
      await bot(fill(L.confirm, { ec: n }));
      chips([[L.yes, confirmYes], [L.no, confirmNo]]);
    }
    function askAgain() {
      st.step = "reading"; enableInput(true);
      chips([["6.2", () => send("6.2")], ["2.1", () => send("2.1")], ["14", () => send("14")]]);
    }
    async function confirmNo() {
      const L = T[st.lang]; chips([]); bubble(L.no, "me");
      await bot(L.again); askAgain();
    }
    async function confirmYes() {
      const L = T[st.lang]; chips([]); bubble(L.yes, "me");
      st.step = "done";
      const a = advise(st.pending, st.method, false);
      await bot(fill(L[a.code], { ec: st.pending, pct: a.pct }));
      await bot(L.next);
      chips([[L.restart, start]]);
    }
    form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
    onView(chat, start, 0.3);
  })();

  /* ------------------------------------------------------------------
     WhatsApp bot walkthrough: a scripted, auto-playing week on WhatsApp.
     Follows the flows in BUILD_SPEC.md section 5 (join, reading, confirm,
     advice, feedback, owner summary, STOP). Scripted, not a live bot.
     ------------------------------------------------------------------ */
  (function waDemo() {
    const root = $("#wa-demo");
    if (!root) return;
    const chat = $("#wa-chat"), quick = $("#wa-quick"), typingEl = $("#wa-typing");
    const playBtn = $("#wa-play"), chBtns = $$("[data-ch]", root), langBtns = $$("[data-wl]", root);
    let lang = S.lang, run = 0, playing = false, chapter = 0, started = false;

    // One chapter = a list of steps. day: date chip. bot/me: bubbles.
    // tap: show reply buttons, then "tap" one (it becomes the worker's message).
    // type: the worker types text into the composer, then sends it. card: owner summary picture.
    function script(l) {
      const W = S.wa[l], C = S.chat[l];
      return [
        [["day", W.day0], ["type", W.hi], ["bot", HELLO_ALL], ["tap", LANGS.map((x) => LANG_NAMES[x]), LANG_NAMES[l]],
         ["bot", W.consent], ["tap", [W.agree, W.disagree], W.agree], ["bot", W.code_ask], ["type", W.code],
         ["bot", C.method], ["tap", Object.values(C.methods), C.methods.drip], ["bot", W.linked]],
        [["day", W.day1], ["type", W.reading]],
        [["bot", W.confirm], ["tap", [W.yes, W.no], W.yes], ["bot", W.advice], ["bot", W.tip]],
        [["day", W.day2], ["bot", W.follow], ["tap", [W.fyes, W.fno, W.fprob], W.fyes], ["bot", W.thanks]],
        [["day", W.owner_chip], ["card", W.owner_cap]],
        [["day", W.day3], ["type", W.stop], ["bot", W.stopped]],
      ];
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Waits that respect pause and cancel (a new run bumps the token).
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
    function bubble(text, who) {
      const d = document.createElement("div");
      d.className = "msg " + who; d.textContent = text;
      const t = document.createElement("span"); t.className = "t"; t.textContent = who === "me" ? "✓✓" : "";
      if (who === "me") d.appendChild(t);
      return add(d);
    }
    function day(text) { const d = document.createElement("div"); d.className = "wa-day"; d.textContent = text; add(d); }
    function card(text) {
      const [head, ...rows] = text.split("\n");
      const d = document.createElement("div"); d.className = "msg bot wa-card";
      const h = document.createElement("div"); h.className = "wa-card-h"; h.textContent = head; d.appendChild(h);
      const dots = ["var(--b2)", "var(--b3)", "var(--b0)"];
      rows.forEach((r, i) => {
        const p = document.createElement("p"); const dot = document.createElement("i");
        dot.style.background = dots[i % dots.length]; p.append(dot, r); d.appendChild(p);
      });
      add(d);
    }
    function buttons(list) {
      quick.innerHTML = "";
      return list.map((label) => { const b = document.createElement("span"); b.textContent = label; quick.appendChild(b); return b; });
    }

    // Instant render (for jumping to a chapter, and for reduced motion).
    function renderInstant(steps) {
      for (const [k, a, b] of steps) {
        if (k === "day") day(a);
        else if (k === "bot") bubble(a, "bot");
        else if (k === "type") bubble(a, "me");
        else if (k === "tap") bubble(b, "me");
        else if (k === "card") card(a);
      }
    }
    async function animate(step, token) {
      const [k, a, b] = step;
      if (k === "day") { day(a); return wait(500, token); }
      if (k === "bot") {
        const ty = add(Object.assign(document.createElement("div"), { className: "typing", innerHTML: "<i></i><i></i><i></i>" }));
        await wait(550, token); ty.remove();
        bubble(a, "bot");
        return wait(700 + Math.min(1900, a.length * 15), token);
      }
      if (k === "card") {
        const ty = add(Object.assign(document.createElement("div"), { className: "typing", innerHTML: "<i></i><i></i><i></i>" }));
        await wait(600, token); ty.remove(); card(a); return wait(3400, token);
      }
      if (k === "tap") {
        const bs = buttons(a); await wait(900, token);
        const hit = bs[a.indexOf(b)]; if (hit) hit.classList.add("hit");
        await wait(450, token); quick.innerHTML = "";
        bubble(b, "me"); return wait(600, token);
      }
      if (k === "type") {
        typingEl.classList.add("on");
        for (const ch of [...a]) { typingEl.textContent += ch; await wait(95, token); }
        await wait(350, token);
        typingEl.textContent = ""; typingEl.classList.remove("on");
        bubble(a, "me"); return wait(600, token);
      }
    }

    const cap = $("#wa-cap"), strip = $(".wa-chapters", root), phone = $(".wa-phone", root);
    // Fade the edges of the sideways chapter strip where more chapters are hidden.
    function edges() {
      const max = strip.scrollWidth - strip.clientWidth, x = Math.abs(strip.scrollLeft);
      strip.classList.toggle("more-start", max > 2 && x > 2);
      strip.classList.toggle("more-end", max > 2 && x < max - 2);
    }
    strip.addEventListener("scroll", edges, { passive: true });
    // Arrow keys move between chapter buttons.
    strip.addEventListener("keydown", (e) => {
      const k = chBtns.indexOf(document.activeElement);
      if (k < 0) return;
      const rtl = document.dir === "rtl";
      const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      chBtns[(k + step + chBtns.length) % chBtns.length].focus();
    });
    // Fit the whole demo on one screen: the phone gets the height that is left.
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
      // Phone layout: the chapters are a sideways strip; keep the current one in view
      // and show its description under the strip.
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
      chat.innerHTML = ""; quick.innerHTML = ""; typingEl.textContent = ""; typingEl.classList.remove("on");
      chs.slice(0, i).forEach(renderInstant);
      if (reduceMotion) {
        renderInstant(chs[i]); chapter = i; mark(i, true); setPlaying(false); return;
      }
      setPlaying(true);
      try {
        for (let c = i; c < chs.length; c++) {
          chapter = c; mark(c, false);
          const bar = $(".bar", chBtns[c]);
          const steps = chs[c];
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
  if (!reduceMotion) {
    const layers = $$(".hero-art .layer");
    let ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        if (y < 900) layers.forEach((l) => (l.style.transform = `translateY(${y * +l.dataset.depth}px)`));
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

  /* ------------------------------------------------------------------
     PWA: offline copy and install button
     ------------------------------------------------------------------ */
  (function pwa() {
    if ("serviceWorker" in navigator && SCRIPT_URL && location.protocol !== "file:") {
      window.addEventListener("load", () => navigator.serviceWorker.register(new URL("../sw.js", SCRIPT_URL)).catch(() => {}));
    }
    const btn = $("#install-btn"), hint = $("#ios-hint");
    if (!btn) return;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone) return;
    let deferred = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; btn.hidden = false; });
    window.addEventListener("appinstalled", () => { btn.hidden = true; hint.hidden = true; });
    // iPhone and iPad Safari have no install prompt: show the Share → Add to Home Screen hint instead.
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios) btn.hidden = false;
    btn.addEventListener("click", async () => {
      if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; btn.hidden = true; }
      else hint.hidden = !hint.hidden;
    });
  })();

  const navLinks = $$(".topbar nav.sections a"), more = $(".nav-more");
  const so = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const id = { advice: "use", behind: "use" }[e.target.id] || e.target.id;
    navLinks.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + id));
    if (more) more.classList.toggle("on", !!$(`a[href="#${id}"]`, more));
  }), { rootMargin: "-45% 0px -50% 0px" });
  // The "Project" menu closes after a pick, on Escape and on a click elsewhere.
  if (more) {
    more.addEventListener("click", (e) => { if (e.target.closest("a")) more.open = false; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && more.open) { more.open = false; $("summary", more).focus(); } });
    document.addEventListener("click", (e) => { if (!e.target.closest(".nav-more")) more.open = false; });
  }
  $$("main section[id]").forEach((s) => so.observe(s));
})();
