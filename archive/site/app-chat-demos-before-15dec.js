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

