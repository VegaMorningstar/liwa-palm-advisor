/* Liwa Palm Water Advisor: website interactions.
   The salt rules below mirror BUILD_SPEC.md section 4.5 and data/fao_constants.yaml.
   They are a browser preview only; the real engine lives in src/advisor/engine/. */
(() => {
  "use strict";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  /* ------------------------------------------------------------------
     Salt rules
     ------------------------------------------------------------------ */
  // Band edges on ECw in dS/m: FAO Irrigation & Drainage Paper 29, Table 4 (date palm).
  const EDGES = [2.7, 4.5, 7.3, 12];
  // FAO-29 Table 4: ECe at 100% yield = 4.0 (surface methods); ECe at 0% yield = 32 (high-frequency).
  const ECE_TARGET = 4.0, MAX_ECE = 32;
  // Design parameters from BUILD_SPEC.md 4.5 (not literature): cap and rounding.
  const CAP_PCT = 30, ROUND_PCT = 5;

  const BANDS = [
    { name: "Band 0: fresh enough", loss: "No expected yield loss for date palms.", color: "var(--b0)" },
    { name: "Band 1: slightly salty", loss: "Up to about 10% yield loss if nothing changes.", color: "var(--b1)" },
    { name: "Band 2: salty", loss: "About 10–25% yield loss if nothing changes.", color: "var(--b2)" },
    { name: "Band 3: very salty", loss: "About 25–50% yield loss if nothing changes.", color: "var(--b3)" },
    { name: "Band 4: above safe limits", loss: "Severe risk for palms.", color: "var(--b4)" },
  ];

  const bandOf = (ec) => EDGES.reduce((b, e) => (ec >= e ? b + 1 : b), 0);

  function extraWater(ec, method) {
    // Leaching requirement, FAO-29:
    //   surface (flood/basin):        LR = ECw / (5*ECe - ECw)
    //   high-frequency (drip/bubbler): LR = ECw / (2*maxECe)
    const highFreq = method === "drip" || method === "bubbler";
    const lr = highFreq ? ec / (2 * MAX_ECE) : ec / (5 * ECE_TARGET - ec);
    const raw = (1 / (1 - lr) - 1) * 100;           // applied water factor 1/(1-LR)
    const rounded = Math.max(ROUND_PCT, Math.round(raw / ROUND_PCT) * ROUND_PCT);
    return { pct: Math.min(rounded, CAP_PCT), capped: rounded > CAP_PCT };
  }

  // Returns { code, band, pct, capped }
  function advise(ec, method, pools) {
    const band = bandOf(ec);
    if (band >= 4) return { code: "REFER", band };
    if (band === 0) return { code: "STEADY", band };
    if (pools) return { code: "DRAIN", band };
    return { code: "LEACH", band, ...extraWater(ec, method) };
  }

  /* ------------------------------------------------------------------
     Calculator
     ------------------------------------------------------------------ */
  const range = $("#ec-range"), num = $("#ec-num"), marker = $("#ec-marker"), out = $("#calc-result"), pools = $("#pools");

  function renderCalc() {
    let ec = parseFloat(num.value);
    if (!isFinite(ec)) return;
    ec = Math.min(20, Math.max(0.1, ec));
    const method = $("input[name=method]:checked").value;
    const a = advise(ec, method, pools.checked);
    const b = BANDS[a.band];
    marker.style.left = (ec / 20) * 100 + "%";
    out.style.borderLeftColor = b.color;
    const act = {
      STEADY: "Action: keep watering as usual.",
      LEACH: `Action: run each irrigation ${a.pct}% longer this week to wash salt below the roots.` +
        (a.capped ? " (Capped at +30%; the formula asks for more.)" : ""),
      DRAIN: "Action: water is not draining, so extra water won't wash salt away. Check drainage first.",
      REFER: "Action: contact your agricultural extension officer.",
    }[a.code];
    out.innerHTML = `<p class="band">${b.name}</p><p>${b.loss}</p><p class="act">${act}</p>`;
  }
  if (range) {
    range.addEventListener("input", () => { num.value = range.value; renderCalc(); });
    num.addEventListener("input", () => { range.value = num.value; renderCalc(); });
    $$("input[name=method]").forEach((r) => r.addEventListener("change", renderCalc));
    pools.addEventListener("change", renderCalc);
    renderCalc();
  }

  /* ------------------------------------------------------------------
     Salt cycle
     ------------------------------------------------------------------ */
  const CYCLE = [
    { t: "1 · Pump well water", p: "Most farms irrigate from groundwater wells. The water looks the same every day, whether it is fresh or salty.", c: "" },
    { t: "2 · Salt comes with it", p: "Groundwater can carry dissolved salt. You cannot see it, so it is easy to miss as it changes.", c: "Advisor: a weekly meter reading puts a number on it." },
    { t: "3 · Salt builds at the roots", p: "Palms take up the water and leave most of the salt behind. Without enough water draining past the roots, it builds up season after season.", c: "Advisor: when the water is salty and the soil drains, it suggests running each irrigation a little longer to wash salt below the roots." },
    { t: "4 · Palms weaken", p: "Growth and yield drop slowly, before damage is easy to see. The usual response is more water, which means more pumping, and the cycle goes round again.", c: "Advisor: satellite images compare each block with its own past years, so a weakening block is flagged early, with a specific check to do." },
  ];
  $$(".node").forEach((n) => n.addEventListener("click", () => {
    const s = CYCLE[+n.dataset.step];
    $$(".node").forEach((x) => x.setAttribute("aria-pressed", x === n ? "true" : "false"));
    $("#cycle-title").textContent = s.t;
    $("#cycle-text").textContent = s.p;
    const cut = $("#cycle-cut");
    cut.textContent = s.c; cut.hidden = !s.c;
  }));

  /* ------------------------------------------------------------------
     Weekly loop
     ------------------------------------------------------------------ */
  const LOOP = [
    "Once a week, dip the meter in water from the well or tank and wait for the number to settle.",
    "Send the number on WhatsApp. Any digits work: 6.2, 6,2, ٦٫٢ or ६.२. (Photo and voice-note readings are planned.)",
    "The advisor repeats the number back: “You sent 6.2. Correct?” One tap. Only confirmed readings count.",
    "You get one action for the week, in your language, like “Run each irrigation 10% longer this week.” Two days later it asks if you tried it.",
  ];
  const loopBtns = $$(".loop button");
  loopBtns.forEach((b) => b.addEventListener("click", () => {
    loopBtns.forEach((x) => x.setAttribute("aria-selected", x === b ? "true" : "false"));
    $("#loop-text").textContent = LOOP[+b.dataset.loop];
  }));

  /* ------------------------------------------------------------------
     Satellite flag rule (illustrative numbers, labelled on the page)
     Rule from BUILD_SPEC.md 4.6: flag after 2 consecutive z <= -1.5;
     clear after 2 consecutive z > -1.0.
     ------------------------------------------------------------------ */
  const SERIES = {
    "Block A": [0.2, 0.1, -0.3, 0.0, 0.4, 0.2, -0.1, 0.1],
    "Block B": [-0.4, -0.6, -0.2, -0.9, -0.5, -0.3, -0.6, -0.2],
    "Block C": [0.3, -0.2, -0.8, -1.6, -1.9, -1.7, -0.8, -0.4],
    "Block D": [0.1, 0.3, -1.6, -0.7, -0.4, 0.0, 0.2, 0.3],
  };
  function stateAt(zs, i) {
    let flagged = false, low = 0, ok = 0, wasFlagged = false;
    for (let k = 0; k <= i; k++) {
      const z = zs[k];
      low = z <= -1.5 ? low + 1 : 0;
      ok = z > -1.0 ? ok + 1 : 0;
      if (!flagged && low >= 2) { flagged = true; wasFlagged = true; }
      if (flagged && ok >= 2) flagged = false;
    }
    const z = zs[i];
    if (flagged) return { cls: "flag", tag: "Flagged" };
    if (z <= -1.5) return { cls: "low", tag: "Watch" };
    if (wasFlagged) return { cls: "", tag: "Cleared" };
    return { cls: "", tag: "" };
  }
  const satBox = $("#sat-blocks"), satRange = $("#sat-range");
  function renderSat() {
    const i = +satRange.value - 1;
    $("#sat-week").textContent = i + 1;
    satBox.innerHTML = Object.entries(SERIES).map(([name, zs]) => {
      const z = zs[i], s = stateAt(zs, i);
      const w = Math.min(50, Math.abs(z) * 20);
      const barStyle = z < 0 ? `left:${50 - w}%;width:${w}%` : `left:50%;width:${w}%`;
      const palm = '<svg aria-hidden="true"><use href="#palm"/></svg>';
      return `<div class="blk ${s.cls}">
        <div class="palms">${palm}${palm}${palm}</div>
        <div class="name">${name}</div>
        <div class="z">${z > 0 ? "+" : ""}${z.toFixed(1)}</div>
        <div class="bar"><i style="${barStyle}"></i></div>
        <div class="tag">${s.tag}</div>
      </div>`;
    }).join("");
  }
  if (satRange) { satRange.addEventListener("input", renderSat); renderSat(); }

  /* ------------------------------------------------------------------
     Chat demo
     Hindi and Arabic are first drafts awaiting native-speaker review.
     ------------------------------------------------------------------ */
  const T = {
    en: {
      method: "How is your farm irrigated?",
      methods: { drip: "Drip", bubbler: "Bubbler", basin: "Basin", flood: "Flood" },
      ask: "Test your water and send me the number on the meter.",
      range: "{n} is outside the meter range (0.1 to 20). Please check and send again.",
      nonum: "I could not find a number. Please send just the reading, like 6.2",
      confirm: "You sent {ec}. Correct?", yes: "Yes", no: "No",
      again: "OK, please send the number again.",
      STEADY: "Water salt is low ({ec}). Keep watering as usual this week.",
      LEACH: "Water salt is {ec}: run each irrigation {pct}% longer this week to wash salt below the roots.",
      REFER: "Water salt is {ec}, above safe limits for palms. Please contact your agricultural extension officer.",
      next: "Next test: in one week. 🌴", restart: "Start again", ph: "Type a reading…",
    },
    hi: {
      method: "आपके खेत में सिंचाई कैसे होती है?",
      methods: { drip: "ड्रिप", bubbler: "बबलर", basin: "थाला (बेसिन)", flood: "खुला पानी (फ्लड)" },
      ask: "पानी जाँचें और मीटर पर दिखा नंबर मुझे भेजें।",
      range: "{n} मीटर की सीमा (0.1 से 20) से बाहर है। कृपया जाँचकर फिर भेजें।",
      nonum: "मुझे कोई नंबर नहीं मिला। कृपया सिर्फ़ रीडिंग भेजें, जैसे 6.2",
      confirm: "आपने {ec} भेजा। क्या यह सही है?", yes: "हाँ", no: "नहीं",
      again: "ठीक है, कृपया नंबर फिर से भेजें।",
      STEADY: "पानी में नमक कम है ({ec})। इस हफ़्ते सिंचाई पहले जैसी रखें।",
      LEACH: "पानी में नमक {ec} है: इस हफ़्ते हर सिंचाई {pct}% ज़्यादा देर चलाएँ, ताकि नमक जड़ों से नीचे धुल जाए।",
      REFER: "पानी में नमक {ec} है, जो खजूर के लिए सुरक्षित सीमा से ऊपर है। कृपया अपने कृषि विस्तार अधिकारी से संपर्क करें।",
      next: "अगली जाँच: एक हफ़्ते बाद। 🌴", restart: "फिर से शुरू करें", ph: "रीडिंग लिखें…",
    },
    ar: {
      method: "كيف تُروى مزرعتك؟",
      methods: { drip: "تنقيط", bubbler: "نافورات (ببلر)", basin: "أحواض", flood: "غمر" },
      ask: "افحص الماء وأرسل لي الرقم الظاهر على الجهاز.",
      range: "الرقم {n} خارج نطاق الجهاز (0.1 إلى 20). تحقّق وأرسله مرة أخرى.",
      nonum: "لم أجد رقماً. أرسل القراءة فقط، مثل 6.2",
      confirm: "أرسلت {ec}. هل هذا صحيح؟", yes: "نعم", no: "لا",
      again: "حسناً، أرسل الرقم مرة أخرى.",
      STEADY: "ملوحة الماء منخفضة ({ec}). استمر في الري كالمعتاد هذا الأسبوع.",
      LEACH: "ملوحة الماء {ec}: أطِل كل رية بنسبة {pct}% هذا الأسبوع لغسل الملح بعيداً عن الجذور.",
      REFER: "ملوحة الماء {ec}، وهي أعلى من الحد الآمن للنخيل. تواصل مع المرشد الزراعي.",
      next: "الفحص القادم: بعد أسبوع. 🌴", restart: "ابدأ من جديد", ph: "اكتب القراءة…",
    },
  };
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);

  // Accept Western, Arabic-Indic (٠-٩), Extended Arabic-Indic (۰-۹) and Devanagari (०-९) digits;
  // comma or Arabic decimal separator (٫) as the decimal point. Spec 5.3.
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

  const chat = $("#chat"), quick = $("#quick"), form = $("#composer"), input = $("#chat-input"), sendBtn = form && $("button", form);
  const st = { lang: "en", method: null, step: "lang", pending: null };
  const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  function bubble(text, who, rtl) {
    const d = document.createElement("div");
    d.className = "msg " + who;
    if (rtl) d.dir = "rtl";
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
    bubble(text, "bot", st.lang === "ar");
  }
  function chips(list) {
    quick.innerHTML = "";
    list.forEach(([label, fn]) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = label;
      b.addEventListener("click", fn);
      quick.appendChild(b);
    });
  }
  function enableInput(on) {
    input.disabled = !on; sendBtn.disabled = !on;
    input.placeholder = T[st.lang].ph;
    if (on) input.focus({ preventScroll: true });
  }

  async function start() {
    chat.innerHTML = ""; st.step = "lang"; enableInput(false);
    await bot("Hello! 👋 Choose your language.\nनमस्ते! अपनी भाषा चुनें।\nمرحباً! اختر لغتك.");
    chips([["English", () => pickLang("en")], ["हिन्दी", () => pickLang("hi")], ["العربية", () => pickLang("ar")]]);
  }
  async function pickLang(l) {
    st.lang = l; chips([]);
    bubble({ en: "English", hi: "हिन्दी", ar: "العربية" }[l], "me", l === "ar");
    await bot(T[l].method);
    chips(Object.entries(T[l].methods).map(([k, label]) => [label, () => pickMethod(k, label)]));
  }
  async function pickMethod(k, label) {
    st.method = k; chips([]);
    bubble(label, "me", st.lang === "ar");
    await askReading();
  }
  async function askReading() {
    st.step = "reading";
    await bot(T[st.lang].ask);
    enableInput(true);
    chips([["6.2", () => send("6.2")], ["٦٫٢", () => send("٦٫٢")], ["६.२", () => send("६.२")], ["2.1", () => send("2.1")], ["62", () => send("62")]]);
  }
  async function send(text) {
    if (st.step !== "reading" || !text.trim()) return;
    chips([]); input.value = ""; enableInput(false);
    bubble(text, "me", st.lang === "ar");
    const L = T[st.lang], n = parseReading(text);
    if (n === null) { await bot(L.nonum); return askAgain(); }
    if (n < 0.1 || n > 20) { await bot(fill(L.range, { n })); return askAgain(); }
    st.pending = n; st.step = "confirm";
    await bot(fill(L.confirm, { ec: n }));
    chips([[L.yes, confirmYes], [L.no, confirmNo]]);
  }
  async function askAgain() {
    st.step = "reading"; enableInput(true);
    chips([["6.2", () => send("6.2")], ["2.1", () => send("2.1")], ["14", () => send("14")]]);
  }
  async function confirmNo() {
    const L = T[st.lang]; chips([]); bubble(L.no, "me", st.lang === "ar");
    await bot(L.again); askAgain();
  }
  async function confirmYes() {
    const L = T[st.lang]; chips([]); bubble(L.yes, "me", st.lang === "ar");
    st.step = "done";
    const a = advise(st.pending, st.method, false);
    await bot(fill(L[a.code], { ec: st.pending, pct: a.pct }));
    await bot(L.next);
    chips([[L.restart, start]]);
  }
  if (form) {
    form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
    // Start the demo when it scrolls into view, so the typing animation is seen.
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); start(); } }, { threshold: 0.3 });
    io.observe(chat);
  }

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

    const rev = $$(".section h2, .section .card, .cycle, .loop, .loop-panel, .sat, .phone, .ladder li, .not-box");
    rev.forEach((el) => el.classList.add("reveal"));
    const ro = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); ro.unobserve(e.target); } }), { threshold: 0.12 });
    rev.forEach((el) => ro.observe(el));
  }

  const navLinks = $$(".topbar nav a");
  const so = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) navLinks.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id));
  }), { rootMargin: "-45% 0px -50% 0px" });
  $$("main section[id]").forEach((s) => so.observe(s));
})();
