/* Liwa Palm · My Farm, the farm owner's app. The invitation (login), then five tabs: the public Liwa map with the owner's own farm on it,
   the farm, the advice ledger, the weather warnings, and Jamal (the bot). Farm data comes only from /owner/api. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => r.querySelectorAll(s);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const NS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs) => { const n = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
  // ---------- where the data comes from (config.js: the one switch) ----------
  // backend "server": the owner's own login and farm data from the server (/owner/api), and Jamal is the real bot.
  // backend "demo": no server at all. The demo farm's data was saved from the server when the site was built
  // (scripts/build_owner_demo.py), the login is demo / demo, and Jamal is the bot's browser copy (demo.js).
  // Every path is relative to the app's own folder, so the same files work at /owner/ on the server and inside the website.
  const CFG = window.OWNER_CFG || {}, DEMO = CFG.backend === "demo";
  // opened from its icon (installed on a phone or computer), not in a browser tab
  const INSTALLED = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true, SESSION = "liwa-owner-here";
  const APP = new URL("./", location.href), U = (p) => new URL(p, APP).href;
  const PUB = { maps: U((CFG.public || {}).maps || "public/maps/"), vendor: U((CFG.public || {}).vendor || "public/vendor/"), dash: U((CFG.public || {}).dash || "public/dash/") };
  const API = U(CFG.api || "api/");
  let demoMod = null; const demo = () => (demoMod ||= import(U("demo.js")).then((m) => m.start({ U, CFG })));
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // a device that is likely slow: the 3D farm starts lighter there (it also steps down by itself if frames come slowly)
  const lowEnd = () => { const n = navigator; return !!(n.connection?.saveData || (n.deviceMemory && n.deviceMemory <= 4) || (n.hardwareConcurrency && n.hardwareConcurrency <= 4)); };

  // ---------- languages: English and Arabic ----------
  // The page is written in English. A language file (i18n/<lang>.json) maps each English line to its translation; a line
  // with {a} {b} in it is a pattern, so "5 with extra water" finds "{a} with extra water". Every text and label on the page
  // is looked up as it appears (a MutationObserver), and put back to English when the owner switches back. The farm's
  // own messages come from the server already in the chosen language (?lang=). Arabic reads right to left; the
  // charts and the map keep left to right, as time runs that way on them.
  const LANGS_UI = { en: "English", ar: "العربية" }, RTL_L = new Set(["ar"]);
  // ?lang=ar (the Arabic website's sign-in button) opens the app in that language and remembers it
  const LANG_Q = new URLSearchParams(location.search).get("lang");
  if (LANG_Q && LANGS_UI[LANG_Q]) { try { localStorage.setItem("liwa-owner-lang", LANG_Q); } catch (_) {} history.replaceState(null, "", location.pathname + location.hash); }
  let LANG = localStorage.getItem("liwa-owner-lang") || "en", DICT = {}, PATS = [];
  if (!LANGS_UI[LANG]) LANG = "en";
  const LOC = () => ({ en: "en-GB", ar: "ar-AE-u-nu-latn" })[LANG];
  const ORIG = new WeakMap(), SET = new WeakMap(), AORIG = new WeakMap();
  // a pattern's parts are looked up again, so a phrase inside a phrase is translated too
  function tr(t) {
    if (LANG === "en" || !t) return t;
    const k = t.trim(); if (!k) return t;
    let out = DICT[k];
    if (out == null) for (const [re, to] of PATS) { const m = re.exec(k); if (m) { out = to.replace(/\{(\w)\}/g, (_, v) => { return tr(m.groups[v]); }); break; } }
    if (out == null) return t;
    return t.replace(k, out);
  }
  const SKIP = "script, style, #log, [translate=no], .lang-btn, .lg-msg p, .coming-card:not(.calm) p, .tl-i p, .msg p, .tile-t";
  const ATTRS = ["aria-label", "placeholder", "title", "data-tip", "data-tip-b"];
  function trText(n) {
    if (n.parentElement?.closest(SKIP)) return;
    const cur = n.nodeValue; if (SET.get(n) === cur) return;           // our own change
    if (!/\p{L}/u.test(cur)) return;
    ORIG.set(n, cur); const v = tr(cur); SET.set(n, v); if (v !== cur) n.nodeValue = v;
    const p = n.parentElement; if (p instanceof SVGTextElement && p.getAttribute("text-anchor") === "middle") p.style.direction = /\p{Script=Arabic}/u.test(n.nodeValue) ? "rtl" : "";
  }
  function trAttrs(e) {
    if (e.closest?.(SKIP)) return;
    let o = AORIG.get(e); if (!o) AORIG.set(e, (o = {}));
    ATTRS.forEach((a) => { if (!e.hasAttribute(a)) return; const cur = e.getAttribute(a); if (o["_" + a] === cur) return;
      o[a] = cur; const v = tr(cur); o["_" + a] = v; if (v !== cur) e.setAttribute(a, v); });
  }
  function trTree(root) {
    if (root.nodeType === 3) return trText(root);
    if (root.nodeType !== 1) return;
    trAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) trText(n);
    root.querySelectorAll("[" + ATTRS.join("],[") + "]").forEach(trAttrs);
  }
  // back to English: every text and label we changed takes its original again
  function untrTree(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) { const o = ORIG.get(n); if (o != null && SET.get(n) === n.nodeValue) { n.nodeValue = o; SET.set(n, o); } }
    root.querySelectorAll("*").forEach((e) => { const o = AORIG.get(e); if (!o) return; ATTRS.forEach((a) => { if (o[a] != null && o["_" + a] === e.getAttribute(a)) { e.setAttribute(a, o[a]); o["_" + a] = o[a]; } }); });
  }
  new MutationObserver((ms) => { if (LANG === "en") return; ms.forEach((m) => {
    if (m.type === "childList") m.addedNodes.forEach(trTree); else if (m.type === "characterData") trText(m.target); else trAttrs(m.target); }); })
    .observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  const reEsc = (x) => x.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  async function setLang(l, save = true) {
    if (!LANGS_UI[l]) l = "en";
    if (l !== "en") {
      const d = await fetch(U(`i18n/${l}.json`), { cache: "no-cache" }).then((r) => r.json()).catch(() => null);
      if (!d) return;
      DICT = {}; PATS = [];
      Object.entries(d).forEach(([k, v]) => { if (k.startsWith("_")) return;
        if (/\{\w\}/.test(k)) PATS.push([new RegExp("^" + reEsc(k).replace(/\\\{(\w)\\\}|\{(\w)\}/g, (_, a, b) => `(?<${a || b}>.+?)`) + "$", "u"), v]); else DICT[k] = v; });
    }
    if (LANG !== "en") untrTree(document.body);
    LANG = l; if (save) localStorage.setItem("liwa-owner-lang", l);
    const h = document.documentElement; h.lang = l; h.dir = RTL_L.has(l) ? "rtl" : "ltr";
    // the switch shows the other language, in its own script and with its own lang, so a screen reader says it right
    const other = l === "en" ? "ar" : "en";
    $$(".lang-btn").forEach((b) => { b.textContent = LANGS_UI[other]; b.lang = other; b.dataset.l = other;
      b.setAttribute("aria-label", other === "ar" ? "عرض التطبيق بالعربية" : "Show the app in English"); });
    if (l !== "en") trTree(document.body);
    // the seal's ring: stretching letters to fill the circle pulls Arabic letters apart, so Arabic keeps its natural spacing
    $$("textPath").forEach((t) => { if (!t.dataset.len) t.dataset.len = t.getAttribute("textLength") || "";
      if (l === "ar") { t.removeAttribute("textLength"); t.removeAttribute("lengthAdjust"); } else if (t.dataset.len) { t.setAttribute("textLength", t.dataset.len); t.setAttribute("lengthAdjust", "spacing"); } });
    document.dispatchEvent(new CustomEvent("langchange"));
  }
  document.addEventListener("click", (e) => { const b = e.target.closest(".lang-btn"); if (b) setLang(b.dataset.l); });
  setLang(LANG, false);
  // the connection: a quiet notice under the header while it is lost
  const net = () => { $("#offline").hidden = navigator.onLine; };
  // Jamal's stickers for the empty and error states (decorative: the words beside them say it all). stickers/ is kept for offline use.
  const stk = (name) => { const i = el("img", "stk"); i.src = U("stickers/" + name + ".webp"); i.alt = ""; i.width = i.height = 96; i.decoding = "async"; return i; };
  const emptyWith = (name, words) => { const d = el("div", "empty-st"); d.append(stk(name), el("p", "empty", words)); return d; };
  addEventListener("online", net); addEventListener("offline", net); queueMicrotask(net);
  const api = async (path, body) => {
    const r = DEMO ? await (await demo()).fetch(path, body)
      : await fetch(API + path, body === undefined ? { credentials: "same-origin" }
      : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Owner": "1" }, body: JSON.stringify(body) });
    if (r.status === 401 && path !== "login") { toLogin(); throw new Error("login"); }
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  // the website's own words for each satellite status (site/i18n/en.json, dash.s_* and d_*)
  const STATUS = {
    normal: ["Normal", "Looks as usual for the season.", "#199e70"],
    watch: ["At risk", "Not clearly weak yet, but fields like this one often lose much of their green within a year.", "#f0a824"],
    flag: ["Weaker than usual", "Clearly weaker than its own last three years for this time of year, in two pictures in a row. Check it on the ground.", "#e34948"],
    crop: ["Seasonal crop", "Rises and falls like a seasonal crop, so a drop is usually a harvest. Never alerted.", "#3987e5"],
    gone: ["Most green gone", "It has lost more than three quarters of the green it had in its best year.", "#bfb6a5"],
    unknown: ["Too thin to judge", "Planted, but too thinly for the satellite to judge, or there were too few clear pictures.", "#7d8a90"],
  };
  const KIND = { heat: "Heat", animals: "Heat · animals", rain: "Rain", locust: "Locusts", pest: "Pest check" };
  const UNIT = { ds_m: "dS/m", us_cm: "µS/cm", ppm: "ppm" };
  let farm = null;

  // ---------- the invitation ----------
  const invite = $("#login"), env = $("#env"), card = $("#lf");
  let opening = [], fx = null;
  const later = (ms, f) => opening.push(setTimeout(f, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ease = { out: "cubic-bezier(.22,1,.36,1)", inOut: "cubic-bezier(.65,0,.25,1)", fall: "cubic-bezier(.45,0,.9,.55)", spring: "cubic-bezier(.3,1.25,.4,1)" };
  const layer = () => { if (!fx) { fx = el("div", "fx"); fx.setAttribute("aria-hidden", "true"); document.body.append(fx); } return fx; };
  const put = (n, x, y) => { n.style.left = x + "px"; n.style.top = y + "px"; layer().append(n); return n; };
  const gone = (n, anim) => anim.finished.then(() => n.remove()).catch(() => n.remove());

  // 1. the seal lifts away whole: it rises off the paper, its shadow deepening, then floats up and fades as the flap opens
  function liftSeal() {
    const seal = $("#seal"), r = seal.getBoundingClientRect();
    seal.animate([
      { transform: "scale(.9)", opacity: 1, filter: "drop-shadow(0 3px 3px rgba(20,4,6,.55))" },
      { transform: "translateY(-6px) scale(1.06)", opacity: 1, filter: "drop-shadow(0 14px 14px rgba(20,4,6,.45))", offset: .3 },
      { transform: "translateY(-14px) scale(1.08) rotate(-4deg)", opacity: 1, filter: "drop-shadow(0 22px 18px rgba(20,4,6,.35))", offset: .55 },
      { transform: `translateY(${-Math.min(140, r.top + 40)}px) scale(.8) rotate(-10deg)`, opacity: 0, filter: "drop-shadow(0 30px 24px rgba(20,4,6,0))" }],
      { duration: 1250, easing: ease.inOut, fill: "forwards" });
    const flash = put(el("div", "flash"), r.left + r.width / 2, r.top + r.height / 2);
    gone(flash, flash.animate([{ transform: "scale(.4)", opacity: 0 }, { transform: "scale(1)", opacity: .55, offset: .3 }, { transform: "scale(1.5)", opacity: 0 }], { duration: 900, easing: ease.out }));
  }
  // 2. the flap folds back: its outside darkens as it turns away from the light, its lining brightens as it comes round
  function openFlap() {
    const flap = $("#flap"), T = 850;
    flap.animate([{ transform: "rotateX(0)" }, { transform: "rotateX(180deg)" }], { duration: T, easing: ease.inOut, fill: "forwards" });
    flap.querySelector(".flap-out .shade").animate([{ opacity: 0 }, { opacity: .45 }], { duration: T / 2, easing: "ease-in", fill: "forwards" });
    flap.querySelector(".flap-in .shade").animate([{ opacity: .5 }, { opacity: .5, offset: .5 }, { opacity: 0 }], { duration: T, easing: "ease-out", fill: "forwards" });
    later(T * .5, () => (flap.style.zIndex = 1));     // past upright: now behind the letter
  }
  // 3. the letter rises out of its pocket, and the view leans in a little
  function raiseLetter() {
    $("#letter").animate([{ transform: "translateY(0)" }, { transform: "translateY(-63%)", offset: .7 }, { transform: "translateY(-58%)" }], { duration: 1050, easing: ease.out, fill: "forwards" });
    env.animate([{ scale: 1 }, { scale: 1.035 }], { duration: 1400, easing: ease.out, fill: "forwards" });
  }
  // 4. the envelope sinks away; the letter comes forward and unfolds into the login card; gold dust rises
  // 4. the envelope sinks away; the letter comes forward and unfolds into the login card; gold dust rises
  function reveal() {
    const a = $("#letter").getBoundingClientRect();
    invite.classList.add("revealing");
    const b = card.getBoundingClientRect(), s = a.width / b.width, shown = a.height / s, T = 1500;
    const parts = [...card.children].map((n) => { const r = n.getBoundingClientRect(); return [n, r.top - b.top, r.height]; });   // measured before anything moves
    env.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(36vh) rotate(-3deg) scale(.94)", opacity: 0 }], { duration: 950, easing: "cubic-bezier(.5,0,.75,0)", fill: "forwards" });
    card.animate([
      { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${s})`, clipPath: `inset(0 0 ${b.height - shown}px 0)`, boxShadow: "0 4px 14px rgba(0,0,0,.25)" },
      { transform: "translate(0, -8px) scale(1)", clipPath: `inset(0 0 ${b.height - shown}px 0)`, boxShadow: "0 30px 70px -20px rgba(0,0,0,.65)", offset: .45 },
      { transform: "none", clipPath: "inset(0 0 0 0)", boxShadow: "0 30px 70px -20px rgba(0,0,0,.65)" }], { duration: T, easing: ease.inOut });
    const fold = el("i", "fold"); card.append(fold);
    gone(fold, fold.animate([{ top: shown - 32 + "px", opacity: 0 }, { top: shown - 32 + "px", opacity: 1, offset: .45 }, { top: b.height - 20 + "px", opacity: .9, offset: .97 }, { top: b.height - 20 + "px", opacity: 0 }], { duration: T, easing: ease.inOut }));
    parts.forEach(([n, top, hgt]) => {
      if (top + hgt * .5 < shown) return;                                                     // already on the letter: stays as it is
      const at = Math.max(0, (top - shown) / Math.max(1, b.height - shown));                  // appear as the unfolding passes it
      n.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 520, delay: T * (.45 + .5 * at), easing: ease.out, fill: "backwards" });
    });
    const cx = b.left + b.width / 2, cy = b.top + b.height * .45;
    for (let i = 0; i < 26; i++) {
      const d = put(el("div", "dust"), cx + rnd(-b.width * .6, b.width * .6), cy + rnd(-b.height * .4, b.height * .5)), z = rnd(.5, 1.4);
      gone(d, d.animate([{ transform: `scale(${z})`, opacity: 0 }, { opacity: rnd(.6, 1), offset: .3 }, { transform: `translate(${rnd(-30, 30)}px, ${rnd(-90, -200)}px) scale(${z * .4})`, opacity: 0 }],
        { duration: rnd(1600, 2800), delay: T * .35 + rnd(0, 700), easing: "ease-out", fill: "backwards" }));
    }
    later(T, () => { invite.classList.add("revealed"); invite.classList.remove("revealing"); });
    later(T * .8, () => $("#ln").focus({ preventScroll: true }));
  }
  const openEnvelope = () => {
    if (env.classList.contains("open")) return;
    env.classList.add("open"); invite.classList.add("opened");
    if (still || INSTALLED) { invite.classList.add("revealed"); $("#ln").focus({ preventScroll: true }); return; }   // the app opened from its icon: straight to the form
    env.style.animation = "none";                                                            // stop the idle float
    $("#seal").animate([{ transform: "scale(1)" }, { transform: "scale(.9)" }], { duration: 150, easing: "ease-out", fill: "forwards" });
    later(150, liftSeal); later(450, openFlap); later(1100, raiseLetter); later(2200, reveal);
  };
  $("#seal").addEventListener("click", (e) => { e.stopPropagation(); openEnvelope(); });
  env.addEventListener("click", openEnvelope);
  function toLogin() {
    $("#app").hidden = true; invite.hidden = false;
    opening.forEach(clearTimeout); opening = [];
    invite.getAnimations({ subtree: true }).forEach((x) => x.cancel());
    if (fx) fx.replaceChildren();
    $("#flap").style.zIndex = ""; env.style.animation = "";
    env.classList.remove("open"); invite.classList.remove("opened", "revealing", "revealed");
    try { sessionStorage.removeItem(SESSION); } catch (_) { /* fine */ }
    if (still || INSTALLED) openEnvelope();
  }
  // logging in: the button says what is happening; a wrong password and a lost connection get different words
  $("#lf").onsubmit = async (e) => {
    e.preventDefault(); $("#lerr").textContent = "";
    const btn = $(".btn-enter"); btn.disabled = true; btn.textContent = "Checking…";
    try {
      await api("login", { login: $("#ln").value, password: $("#pw").value });
      try { sessionStorage.setItem(SESSION, "1"); } catch (_) { /* fine */ }
      if (INSTALLED) history.replaceState(null, "", "#farm");                    // the installed app: straight to the farm's dashboard
      $("#pw").value = ""; enter();
    } catch (err) {
      $("#lerr").textContent = /^\d+$/.test(err.message) ? "That username and password do not match. Check them and try again."
        : "No connection. Check your internet and try again.";
      invite.classList.remove("shake"); void invite.offsetWidth; invite.classList.add("shake");
    } finally { btn.disabled = false; btn.textContent = "Log in"; }
  };
  if (DEMO) { $("#demo-hint").hidden = false; $("#demo-fill").onclick = () => { $("#ln").value = "demo"; $("#pw").value = "demo"; $(".btn-enter").focus(); }; }
  $("#pw-eye").onclick = () => {
    const pw = $("#pw"), show = pw.type === "password"; pw.type = show ? "text" : "password";
    $("#pw-eye").setAttribute("aria-pressed", String(show)); $("#pw-eye").setAttribute("aria-label", show ? "Hide password" : "Show password"); pw.focus();
  };

  // ---------- the app ----------
  const views = ["map", "farm", "advice", "alerts", "chat"];
  async function enter() {
    invite.hidden = true; $("#app").hidden = false;
    // the fixed views (map, farm, chat, the rail) start exactly where the header and ribbon end, whatever their real height
    // at this screen size and font: measured, not guessed, so nothing ever slides under the ribbon
    const chrome = () => { const r = ($(".ribbon").offsetParent ? $(".ribbon") : $(".top")).getBoundingClientRect();
      document.documentElement.style.setProperty("--chrome-px", Math.ceil(r.bottom) + "px");
      document.documentElement.style.setProperty("--top-px", Math.floor($(".top").getBoundingClientRect().height) + "px"); };
    chrome(); new ResizeObserver(chrome).observe($(".top")); addEventListener("resize", chrome);
    // wide screens: the farm page's side column is kept out of the grid's sizing (so it never stretches the window onto the farm),
    // which lets it run on past the page's end. Room is made under the page for it, or the page ends early and its last scroll
    // pushes the header and ribbon off the top while the rail stays put.
    { const dash = $("#v-farm"), side = $(".dash-side");
      const roomForSide = () => { dash.style.paddingBottom = "";
        if (dash.hidden || !matchMedia("(min-width: 1000px)").matches || !side.lastElementChild) return;
        const over = side.lastElementChild.getBoundingClientRect().bottom - (dash.getBoundingClientRect().bottom - parseFloat(getComputedStyle(dash).paddingBottom));
        if (over > 0) dash.style.paddingBottom = Math.ceil(over + 28) + "px"; };
      const ro = new ResizeObserver(() => requestAnimationFrame(roomForSide)), watch = () => { ro.disconnect(); ro.observe(dash); for (const c of side.children) ro.observe(c); };
      new MutationObserver(watch).observe(side, { childList: true }); watch(); addEventListener("resize", roomForSide); }
    farm = await api("farm").catch(() => null);
    if (farm) $("#sub").textContent = "My Farm";
    go(location.hash.slice(1) || "map");
    $("#title").focus({ preventScroll: true });   // after logging in, a screen reader starts at the app's name, not lost on the page
    document.addEventListener("langchange", () => { const v = location.hash.slice(1); if (["farm", "advice", "alerts"].includes(v)) go(v); });
  }
  function go(v) {
    if (!views.includes(v)) v = "map";
    views.forEach((x) => { $("#v-" + x).hidden = x !== v; });
    $$("#tabs button").forEach((b) => (b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    history.replaceState(null, "", "#" + v);
    if (v !== "farm" && isleWhere === "dash") isle?.pause();                 // the dashboard's island rests while another page shows
    $("#v-" + v).querySelector(".load-err")?.remove();
    ({ map: openMap, farm: loadFarm, advice: loadAdvice, alerts: loadAlerts, chat: openChat })[v]().catch((e) => {
      console.error("view " + v, e);
      if (e.message === "login") return;
      // the placeholders stay; a short line above them says what happened and offers to try again
      const box = el("div", "load-err"); box.setAttribute("role", "alert");
      box.append(stk(navigator.onLine ? "oops" : "offline"));
      const again = el("button", "", "Try again"); again.type = "button"; again.onclick = () => go(v);
      box.append(el("span", "", navigator.onLine ? "This page did not load." : "No connection, so this page could not load."), again);
      $("#v-" + v).prepend(box);
    });
    if (v !== "map" && v !== "chat") window.scrollTo({ top: 0 });
  }
  $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) go(b.dataset.v); });
  $("#out").onclick = async () => { await api("logout", {}).catch(() => {}); chatOpened = false; $("#log").replaceChildren(); toLogin(); };
  $("#see-map").onclick = () => { go("map"); setTimeout(flyHome, 400); };

  // ---------- the map: the public Liwa dashboard, with the owner's farm in brass ----------
  let map = null, ml = null;
  const centroid = (g) => { const r = g.coordinates[0]; let x = 0, y = 0; r.forEach(([a, b]) => { x += a; y += b; }); return [x / r.length, y / r.length]; };
  const farmBounds = () => {
    let w = 180, s = 90, e = -180, n = -90;
    const walk = (c) => typeof c[0] === "number" ? (w = Math.min(w, c[0]), e = Math.max(e, c[0]), s = Math.min(s, c[1]), n = Math.max(n, c[1])) : c.forEach(walk);
    (farm?.fields || []).forEach((f) => f.geometry && walk(f.geometry.coordinates));   // Polygon or MultiPolygon
    return w < e ? [[w, s], [e, n]] : null;
  };
  function flyHome() {
    const b = farmBounds(); if (!map || !b) return;
    map.fitBounds(b, { padding: { top: 110, bottom: 240, left: 40, right: 40 }, maxZoom: 16.4, duration: still ? 0 : 2400, essential: true });
    setTimeout(showFarmSheet, still ? 0 : 1800);
  }
  // the same views, colours and pictures as the website dashboard (site/assets/dash/watch.js)
// The farm pin: glossy red enamel, lit from the upper left. A radial body gradient for the curve, a see-through
// hole with a bevelled rim, a long soft highlight down the left shoulder and a small glint on the right.
const PIN_SVG = '<svg viewBox="0 0 40 52" aria-hidden="true"><defs>'
  + '<radialGradient id="pin-body" cx=".34" cy=".26" r=".9"><stop offset="0" stop-color="#FF8A7A"/><stop offset=".32" stop-color="#D7262B"/><stop offset=".72" stop-color="#9A1015"/><stop offset="1" stop-color="#5A060A"/></radialGradient>'
  + '<linearGradient id="pin-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#420407"/><stop offset=".55" stop-color="#A8151B"/><stop offset="1" stop-color="#FFA092"/></linearGradient>'
  + '<linearGradient id="pin-hl" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
  + '<mask id="pin-hole"><rect width="40" height="52" fill="#fff"/><circle cx="20" cy="19" r="6.4" fill="#000"/></mask></defs>'
  + '<g mask="url(#pin-hole)"><path d="M20 51C20 51 38 31.5 38 19A18 18 0 0 0 2 19C2 31.5 20 51 20 51Z" fill="url(#pin-body)" stroke="#4A0508" stroke-width=".55"/>'
  + '<path d="M5.2 17.5C5.6 10.5 11 5 17.6 4.3C12.6 6.6 8.9 11.6 8.3 18.6C8 22.4 8.8 26 10.2 29.2C7.2 26 5 21.9 5.2 17.5Z" fill="url(#pin-hl)"/>'
  + '<ellipse cx="30.6" cy="10.6" rx="2.6" ry="1.4" transform="rotate(38 30.6 10.6)" fill="#fff" opacity=".7"/>'
  + '<path d="M14 38.5C16 42.5 18.4 45.6 20 47.6" fill="none" stroke="#FFA092" stroke-opacity=".4" stroke-width="1.1" stroke-linecap="round"/></g>'
  + '<circle cx="20" cy="19" r="6.9" fill="none" stroke="url(#pin-rim)" stroke-width="1.3"/></svg>';

let compass = null;
// field colour: solid enough to read the pattern from afar, faint up close so the owner sees his own palm crowns through it
const FILL_OP = ["interpolate", ["linear"], ["zoom"], 13, 0.55, 16.5, 0.16];
// the box around every public planted area (each carries its centre as lon/lat); trims the far 1% each side so a stray field
// does not shrink the view
function plantedBounds(fc) {
  const lo = [], la = []; fc.features.forEach((f) => { lo.push(f.properties.lon); la.push(f.properties.lat); });
  if (!lo.length) return [[53.45, 22.95], [54.05, 23.3]];
  const q = (a, p) => { a.sort((x, y) => x - y); return a[Math.floor(p * (a.length - 1))]; };
  return [[q(lo, .01), q(la, .01)], [q(lo, .99), q(la, .99)]];
}
// The first time a touch screen opens the map: a small two-finger card that says how to move about. Gone at the first
// touch or after a few seconds, and never shown again on this device.
function pinchHint() {
  if (!matchMedia("(pointer: coarse)").matches || localStorage.getItem("liwa-pinch-seen")) return;
  const h = el("div", "pinch"); h.setAttribute("role", "status");
  h.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><g class="f1"><circle cx="25" cy="29" r="8.5"/></g><g class="f2"><circle cx="39" cy="35" r="8.5"/></g>'
    + '<path d="M14 20l-5-5m0 0v5m0-5h5M50 44l5 5m0 0v-5m0 5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    + '<span>Pinch to zoom<small>Drag to move around</small></span>';
  $("#v-map").appendChild(h);
  const done = () => { localStorage.setItem("liwa-pinch-seen", "1"); h.classList.add("out"); setTimeout(() => h.remove(), 400); };
  $("#v-map").addEventListener("pointerdown", done, { once: true, passive: true }); setTimeout(done, 5000);
}
const COL = { flag: "#e34948", watch: "#f0a824", normal: "#199e70", crop: "#3987e5", gone: "#d9d2c4", unknown: "#7d8a90" };
  const RAMP = {
    risk: [[0, "#243b40"], [0.1, "#5b4a52"], [0.25, "#a3514c"], [0.5, "#e34948"], [0.8, "#ffb3a7"]],
    year: [[0, "#f4ead2"], [0.25, "#d8cf8a"], [0.5, "#86b65a"], [0.75, "#2f8a4d"], [1, "#0c5a3a"]],
    trend: [[-8, "#e34948"], [-3, "#f2a08f"], [0, "#8f9a96"], [3, "#9cc5e8"], [8, "#2a78d6"]],
    hot: [[-3, "#2a78d6"], [-1, "#9cc5e8"], [0, "#8f9a96"], [1, "#f2a08f"], [3, "#e34948"]],
    gi: [[-4, "#e34948"], [-1.96, "#f2a08f"], [0, "#8f9a96"], [1.96, "#9cc5e8"], [4, "#2a78d6"]],
  };
  const LEG = { risk: ["Chance of losing a third of its green within 12 months", "0%", "80%"], year: ["Green compared with the field's best year, {y}", "0%", "100%"],
    trend: ["Change per year since 2017. Faded: no clear trend", "−8%", "+8%"], hot: ["Hotter or cooler than fields that are equally green. Hot: may be short of water", "−3 °C", "+3 °C"],
    gi: ["Groups of weak fields close together (2.5 km)", "weak group", "strong group"] };
  const PIC = { esri: "Imagery © Esri, Maxar, Earthstar Geographics", sat: "Contains modified Copernicus Sentinel-2 data", latest: "Contains modified Copernicus Sentinel-2 data" };
  let FJ = null, AN = null, mview = "status", yi = 9, fieldById = new Map();
  const rampX = (prop, stops) => ["case", ["==", ["typeof", ["get", prop]], "number"], ["interpolate", ["linear"], ["get", prop], ...stops.flat()], COL.unknown];
  const byStatus = ["match", ["get", "status"], ...Object.entries(COL).flat(), COL.unknown];
  const colourX = () => (mview === "status" || mview === "inside" ? byStatus : mview === "year" ? rampX("y0", RAMP.year) : rampX(mview, RAMP[mview]));
  function paintFields() {
    if (!map || !map.getLayer("f-fill")) return;
    map.setPaintProperty("f-fill", "fill-color", colourX()); map.setPaintProperty("f-line", "line-color", colourX());
    map.setPaintProperty("f-fill", "fill-opacity", mview === "inside" ? 0 : FILL_OP);
    (AN?.inside?.parts || []).forEach((_, i) => map.setLayoutProperty("in" + i, "visibility", mview === "inside" ? "visible" : "none"));
    $("#l-year").hidden = mview !== "year";
    drawLegend();
  }
  function setYear(i) {
    yi = i; $("#l-yr").value = i; $("#l-yo").textContent = AN?.years?.[i]?.y ?? "";
    FJ.features.forEach((f) => { const v = (f.properties.yr || [])[i]; if (v == null || f.properties.status === "unknown") delete f.properties.y0; else f.properties.y0 = v; });
    map.getSource("fields").setData(FJ); drawLegend();
  }
  function drawLegend() {
    const box = $("#map-legend"), bar = (stops, a, b) => { const r = el("div", "ramp"), i = el("i"); i.style.background = `linear-gradient(90deg, ${stops.map((x) => x[1]).join(",")})`; r.append(el("span", "", a), i, el("span", "", b)); return r; };
    const kids = [];
    if (mview === "status" || mview === "inside") {
      if (mview === "inside") kids.push(el("p", "", "Change inside each field against the last three years, 20 m squares"));
      const key = el("p", "key");
      ["flag", "watch", "gone", "normal", "crop", "unknown"].filter((k) => !AN || AN.counts[k]).forEach((k) => { const sp = el("span"), d = el("i"); d.style.background = COL[k]; sp.append(d, STATUS[k][0]); key.append(sp); });
      if (mview === "inside" && AN?.inside?.steps) { const r = el("div", "ramp steps"); r.append(el("span", "", "less green")); AN.inside.steps.forEach((st) => { const i = el("i"); i.style.background = st.c; r.append(i); }); r.append(el("span", "", "greener")); kids.push(r); }
      else kids.push(key);
    } else { const [t, a, b] = LEG[mview]; kids.push(el("p", "", t.replace("{y}", AN?.years?.[yi]?.y ?? "")), bar(RAMP[mview], a, b)); }
    const mine = el("p", "key mine-key"), sw = el("i", "sw-mine"); mine.append(sw, "Your farm"); kids.push(mine);
    kids.push(el("p", "src", "Outlines are traced from 10 m satellite pictures: a guide to what is planted, not a legal boundary."));
    kids.push(el("p", "src", "Picture: " + PIC[$("#l-pic [aria-checked=true]").dataset.p]));
    box.replaceChildren(...kids);
  }
  function setPicture(pk) {
    ["esri", "sat", "latest"].forEach((k) => map.setLayoutProperty(k, "visibility", k === pk ? "visible" : "none"));
    drawLegend();
  }
  const radio = (group, btn) => $$(group + " [role=radio]").forEach((x) => x.setAttribute("aria-checked", String(x === btn)));
  $("#l-show").addEventListener("click", (e) => { const b = e.target.closest("[data-l]"); if (!b || !map) return; radio("#l-show", b); mview = b.dataset.l; if (mview === "year") setYear(yi); paintFields(); });
  $("#l-pic").addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (!b || !map) return; radio("#l-pic", b); setPicture(b.dataset.p); });
  $("#l-yr").addEventListener("input", (e) => setYear(+e.target.value));
  $("#l-hill").addEventListener("change", (e) => map && map.setLayoutProperty("hill", "visibility", e.target.checked ? "visible" : "none"));
  $("#l-3d").addEventListener("change", (e) => {
    if (!map) return;
    if (e.target.checked) map.addControl(compass, "bottom-left"); else if (compass._map) map.removeControl(compass);
    if (e.target.checked) { map.setTerrain({ source: "dem-t", exaggeration: 1.6 }); map.dragRotate.enable(); map.touchPitch.enable(); map.easeTo({ pitch: 58, bearing: -12, duration: still ? 0 : 1200 }); }
    else { map.setTerrain(null); map.easeTo({ pitch: 0, bearing: 0, duration: still ? 0 : 900 }); map.dragRotate.disable(); map.touchPitch.disable(); }
  });
  // the layer choices and the key fold away; one open at a time, so the map stays clear
  const panels = { "layers-btn": "layers", "key-btn": "map-legend" };
  const togglePanel = (btn, force) => {
    const open = force ?? $("#" + panels[btn]).hidden;
    Object.entries(panels).forEach(([b, p]) => { const on = b === btn && open; $("#" + p).hidden = !on; $("#" + b).setAttribute("aria-expanded", String(on)); });
  };
  Object.keys(panels).forEach((b) => $("#" + b).addEventListener("click", () => togglePanel(b)));

  async function openMap() {
    if (map) { map.resize(); return; }
    const css = el("link"); css.rel = "stylesheet"; css.href = PUB.vendor + "maplibre-gl.css"; document.head.append(css);
    const [lib, meta, fj, an] = await Promise.all([import(PUB.vendor + "maplibre-gl.mjs"), fetch(PUB.maps + "meta.json").then((r) => r.json()),
      fetch(PUB.dash + "fields.json", { cache: "force-cache" }).then((r) => r.json()), fetch(PUB.dash + "analytics.json", { cache: "force-cache" }).then((r) => r.json()).catch(() => null)]);
    ml = lib; FJ = fj; AN = an; FJ.features.forEach((f) => fieldById.set(f.properties.id, f.properties));
    // say how old each picture is: the Sentinel-2 mosaic's own dates, the latest picture's date; Esri's photo dates vary by place
    const mon = (iso) => new Date(iso + "T12:00:00").toLocaleDateString(LOC(), { day: "numeric", month: "short", year: "numeric" });
    if (meta.now?.dates?.length) PIC.sat += ` · taken ${mon(meta.now.dates[0])} to ${mon(meta.now.dates[meta.now.dates.length - 1])}`;
    PIC.esri += " · photo dates vary by area";
    fetch(PUB.dash + "meta.json").then((r) => r.json()).then((d) => { if (d?.satellite?.dates) { PIC.latest += " · taken " + mon(String(d.satellite.dates).slice(0, 10)); drawLegend(); } }).catch(() => {});
    yi = (AN?.years?.length || 10) - 1; $("#l-yr").max = yi;
    const [w, s, e, n] = meta.bbox, abs = PUB.maps, B = [w, s, e, n];
    const mine = { type: "FeatureCollection", features: (farm?.fields || []).filter((f) => f.geometry).map((f) => ({ type: "Feature", geometry: f.geometry, properties: { field: f.field } })) };
    const parts = AN?.inside?.parts || [];
    const zoomed = (far, near) => ["interpolate", ["linear"], ["zoom"], 9, far, 14, near];
    map = new ml.Map({
      container: "map", attributionControl: false, maxBounds: [[51.2, 21], [56.6, 25.2]],
      // open on the owner's own neighbourhood (his pin in view, the planted areas around it readable); without a farm,
      // on the whole planted belt
      ...(farmBounds() ? { center: farmBounds().reduce((a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), zoom: 12.4 }
        : { bounds: plantedBounds(FJ), fitBoundsOptions: { padding: { top: 90, bottom: 70, left: 20, right: 20 } } }), minZoom: 6, maxZoom: 17.5, maxPitch: 70, dragRotate: false, pitchWithRotate: false,
      style: { version: 8, sources: {
        esri: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 17, attribution: "Powered by Esri · Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community" },
        sat: { type: "raster", tiles: [abs + "satellite/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: 8, maxzoom: 13, bounds: B, attribution: "Contains modified Copernicus Sentinel-2 data" },
        latest: { type: "raster", tiles: [abs + "latest/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: 11, maxzoom: 14, bounds: B, attribution: "Contains modified Copernicus Sentinel-2 data" },
        "dem-h": { type: "raster-dem", tiles: [abs + "terrain/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, minzoom: 8, maxzoom: 11, bounds: B },
        "dem-t": { type: "raster-dem", tiles: [abs + "terrain/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, minzoom: 8, maxzoom: 11, bounds: B },
        fields: { type: "geojson", data: FJ }, mine: { type: "geojson", data: mine },
        ...Object.fromEntries(parts.map((q, i) => ["in" + i, { type: "image", url: PUB.dash + q.file, coordinates: q.corners }])) },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#c9ab7c" } },
          { id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } },
          { id: "esri", type: "raster", source: "esri", paint: { "raster-saturation": -0.35, "raster-brightness-max": 0.82 } },
          { id: "latest", type: "raster", source: "latest", minzoom: 10, layout: { visibility: "none" } },
          // terrain shading covers only the area our elevation tiles span; zoomed out, its edge showed as a box on the
          // photo, so it fades in only from zoom 11, where that edge is always off screen
          { id: "hill", type: "hillshade", source: "dem-h", paint: { "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 10.6, 0, 11.8, 0.35], "hillshade-shadow-color": "#2A1D10", "hillshade-highlight-color": "#FFF3D6" } },
          ...parts.map((_, i) => ({ id: "in" + i, type: "raster", source: "in" + i, layout: { visibility: "none" }, paint: { "raster-resampling": "nearest", "raster-opacity": 0.92 } })),
          { id: "f-fill", type: "fill", source: "fields", paint: { "fill-color": byStatus, "fill-opacity": FILL_OP } },
          // weak and at-risk fields get a heavier edge, so the warning does not rest on red against green alone
          { id: "f-line", type: "line", source: "fields", filter: ["!=", ["get", "status"], "gone"], paint: { "line-color": byStatus,
            "line-width": ["interpolate", ["linear"], ["zoom"], 9, ["case", ["in", ["get", "status"], ["literal", ["flag", "watch"]]], 1.2, 0.5], 14, ["case", ["in", ["get", "status"], ["literal", ["flag", "watch"]]], 3.2, 2]] } },
          { id: "m-fill", type: "fill", source: "mine", paint: { "fill-color": "#ECD7A0", "fill-opacity": 0.3 } },
          { id: "m-case", type: "line", source: "mine", layout: { "line-join": "round" }, paint: { "line-color": "#08120B", "line-opacity": .65, "line-blur": .6, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3.5, 15, 7] } },
          { id: "m-line", type: "line", source: "mine", layout: { "line-join": "round" }, paint: { "line-color": "#F2D58E", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.5, 15, 3.5] } },
        ] },
    });
    map.dragRotate.disable(); map.touchPitch.disable();
    // phones and tablets pinch to zoom, so they get no buttons; a mouse gets small zoom buttons. No scale bar: an owner
    // reads the map by his farm, not by kilometres. The compass appears only in 3D, where the map can turn.
    if (matchMedia("(pointer: fine)").matches) map.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-left");
    compass = new ml.NavigationControl({ showZoom: false, visualizePitch: true });
    map.addControl(new ml.AttributionControl({ compact: true }), "bottom-right");
    map.on("error", () => {});
    map.on("load", () => {
      $("#map-count").textContent = FJ.features.length.toLocaleString("en") + " planted areas";
      const at = document.querySelector(".v-map .maplibregl-ctrl-attrib"); if (at) at.classList.remove("maplibregl-compact-show");   // credits folded until tapped
      drawLegend(); if (matchMedia("(min-width: 1000px)").matches) togglePanel("key-btn", true);
      pinchHint();   // laptops: key open; phones: one tap away
      const b = farmBounds();
      if (b) {
        // a map pin, as on everyday map apps, in glossy red: stands on the middle of the farm; a tap opens the farm card
        const pin = el("button", "farm-pin"); pin.type = "button"; pin.setAttribute("aria-label", "Your farm");
        pin.innerHTML = PIN_SVG;
        pin.onclick = (e) => { e.stopPropagation(); dive(); };
        new ml.Marker({ element: pin, anchor: "bottom" }).setLngLat([(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2]).addTo(map);
        // fetch and parse the 3D farm while the map sits still, so the dive's flight never stutters on it
        // and build it, paused, so the tap opens a farm that is already there (the build is the one heavy moment, so it happens while nothing moves)
        map.once("idle", () => (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => loadIsle().then(() => {
          if (isle || isleWhere) return;
          // built at full size inside the 3D view, laid out but invisible (and untouchable), so the camera and its first frame are the real ones
          const box = $("#isle"), was = box.hidden; if (was) { box.style.visibility = "hidden"; box.hidden = false; }
          return ensureIsle().then(() => { if (!isleWhere) { isle.pause(); return isle.warm?.(); } })
            .finally(() => { if (was && isleWhere !== "overlay") box.hidden = true; box.style.visibility = ""; });
        }).catch(() => {}), { timeout: 4000 }));
      }
    });
    map.on("click", (ev) => {
      const pad = 6, box = [[ev.point.x - pad, ev.point.y - pad], [ev.point.x + pad, ev.point.y + pad]];
      if (map.queryRenderedFeatures(box, { layers: ["m-fill"] }).length) return showFarmSheet();
      const f = map.queryRenderedFeatures(box, { layers: ["f-fill"] })[0];
      if (f) showFieldSheet(fieldById.get(f.properties.id) || f.properties); else closeSheet();
      if (!$("#layers").hidden) togglePanel("layers-btn", false);
    });
    ["f-fill", "m-fill"].forEach((l) => { map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer")); map.on("mouseleave", l, () => (map.getCanvas().style.cursor = "")); });
  }
  const sheet = $("#sheet"), sbody = $("#sheet-body");
  const closeSheet = () => { sheet.hidden = true; };
  $("#sheet-x").onclick = closeSheet;
  const spark = (yr, color) => {
    const v = (typeof yr === "string" ? JSON.parse(yr) : yr || []).filter((x) => x != null);
    const s = svgEl("svg", { class: "spark", viewBox: "0 0 200 46", preserveAspectRatio: "none", role: "img", "aria-label": "Green, year by year" });
    if (v.length < 2) return s;
    const lo = Math.min(...v), hi = Math.max(...v) || 1, X = (i) => 4 + (i * 192) / (v.length - 1), Y = (x) => 40 - ((x - lo) / (hi - lo || 1)) * 32;
    s.append(svgEl("path", { d: v.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(x).toFixed(1)).join(" "), fill: "none", stroke: color, "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    s.append(svgEl("circle", { cx: X(v.length - 1), cy: Y(v[v.length - 1]), r: 3.5, fill: color }));
    return s;
  };
  const stats = (rows) => { const d = el("div", "stats"); rows.forEach(([b, s]) => { const c = el("div"); c.append(el("b", "", b), el("span", "", s)); d.append(c); }); return d; };
  function showFieldSheet(p) {
    const [label, desc, color] = STATUS[p.status] || STATUS.unknown;
    const badge = el("span", "badge"); const dot = el("i"); dot.style.background = color; badge.append(dot, label);
    sbody.replaceChildren(el("p", "eyebrow", "Public planted area"), el("h3", "", (+p.ha).toFixed(1) + " hectares"), badge, el("p", "note", desc),
      el("p", "eyebrow", "Green, year by year"), spark(p.yr, color), el("p", "note", "From free satellite pictures, compared only with its own past. Open to everyone."));
    sheet.hidden = false;
  }
  function showFarmSheet() {
    if (!farm) return;
    const last = farm.readings[farm.readings.length - 1], ha = farm.fields.reduce((a, f) => a + (f.ha || 0), 0), weak = farm.fields.filter((f) => f.weak).length;
    const btn = el("button", "btn-gold", "My dashboard"); btn.type = "button"; btn.onclick = () => go("farm");
    const b3 = el("button", "btn-ghost-d", "Your farm in 3D"); b3.type = "button"; b3.onclick = () => dive();
    const yr = farm.fields.find((f) => f.yr)?.yr;
    sbody.replaceChildren(el("p", "eyebrow", "Your farm · example data"), el("h3", "", farm.farm === "demo" ? "Demo farm" : "Farm " + farm.farm),
      el("p", "note", `${farm.fields.length} fields · ${ha.toFixed(1)} hectares · ${weak ? weak + " to check" : "all looking normal"}`),
      stats([[last ? last.ec.toFixed(1) : "–", "salt, dS/m"], [farm.people.workers, "workers"], [farm.usual_minutes ?? "–", "min / valve"]]),
      el("p", "eyebrow", "Green, year by year"), spark(yr, "#B8913A"), btn, b3);
    sheet.hidden = false;
  }
  $("#go-farm").onclick = () => dive();

  // ---------- the farm in 3D: the signature moment ----------
  // Tap the farm pin: the map dives toward the farm, then the farm rises as a floating island. Tap any part of it
  // (or its chip, for keyboard and screen readers) for its numbers. Water and satellite figures are the farm's own;
  // plant and animal counts come from the farm profile, marked as an example until the farm's real counts are entered.
  const ICON = {
    palms: '<path d="M12 22V11M12 11c-2-3-6-3-8-1 3-1 5 0 8 1zm0 0c2-3 6-3 8-1-3-1-5 0-8 1zm0 0c-1-3-4-6-7-6 2 1 5 3 7 6zm0 0c1-3 4-6 7-6-2 1-5 3-7 6z"/>',
    vegetables: '<circle cx="12" cy="14.5" r="6.5"/><path d="M12 8V4.5M12 8c-1.6-1.9-3.8-2.1-5.4-1.4M12 8c1.6-1.9 3.8-2.1 5.4-1.4M12 8l-2.2 1.6M12 8l2.2 1.6"/>',
    papaya: '<path d="M12 21V9M12 9C9 6 5 6 3 8M12 9c3-3 7-3 9-1M12 9c-1-3-3-5-6-6M12 9c1-3 3-5 6-6"/><ellipse cx="10.4" cy="12.4" rx="1.3" ry="2"/><ellipse cx="13.6" cy="12.4" rx="1.3" ry="2"/>',
    fodder: '<path d="M4 21c1-5 1-9 0-13M8 21c0-6 1-10 3-14M12 21c0-5 0-9-1-12M16 21c0-6-1-10-3-14M20 21c-1-5-1-9 0-13"/>',
    greenhouses: '<path d="M2.5 20.5h19M4.2 20.5v-8.3a7.8 7.8 0 0 1 15.6 0v8.3" stroke-width="1.8"/><path d="M12 20.5v-6" stroke-width="1.7"/><path fill="currentColor" stroke="none" d="M12 15.6c-.3-2.6-2.4-4.2-5-4 .1 2.5 2.2 4.1 5 4zM12 14.2c.3-2.6 2.4-4.2 5-4-.1 2.5-2.2 4.1-5 4z"/>',
    cows: '<rect x="3.4" y="8.2" width="13.2" height="7.3" rx="2.6" fill="currentColor" stroke="none"/><path fill="currentColor" stroke="none" d="M15.6 9.4l2.7-2.2h1.7c.5 0 .9.3 1 .8l1.1 4.4c.2.7-.3 1.3-1 1.3h-1.6c-.4 0-.8-.2-1-.6l-1.3-1.9z"/><path d="M18.6 7.3c-.4-1.1 0-2 .9-2.4M20.4 7.3c.4-.8 1.2-1.1 2-.9M17.9 8.2l-2-.7M5.3 15v5.4M7.9 15v5.4M13.3 15v5.4M15.6 15v5.4M3.6 9.1c-1.1 1-1.4 3.1-1 5.6" stroke-width="1.8"/><ellipse cx="10.6" cy="15.9" rx="1.5" ry="1.2" fill="currentColor" stroke="none"/>',
    goats: '<rect x="4.4" y="9.4" width="10.8" height="5.3" rx="2.4" fill="currentColor" stroke="none"/><path fill="currentColor" stroke="none" d="M13.9 10.6l2.6-4h2.1c.4 0 .7.2.9.5l2 2.6c.3.4.2.9-.2 1.2l-.5.3c-.4.2-.8.1-1.1-.2l-1.3-1.1-1.7 2.2z"/><path d="M17.3 6.6c-.4-2-1.8-3.1-3.6-3.3M16.8 7.5l-2.3 1M19.7 10.6l.2 2.4M6.1 14.4v5.9M8.4 14.4v5.9M12.3 14.4v5.9M14.4 14.4v5.9M4.8 10l-1.6-2.4" stroke-width="1.6"/>',
    water: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    home: '<path d="M3 11l9-7 9 7v9H3zM9 20v-6h6v6"/>' };
  const svgIc = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  const n0 = (x) => (x == null ? "–" : Number(x).toLocaleString("en"));
  let isleMod = null, isle = null, isleFrom = null, isleAdvice = null;
  const loadIsle = () => (isleMod ||= import(U("island/island.js?v=27")));
  function isleZones() {
    const P = farm?.profile || {}, last = farm?.readings?.[farm.readings.length - 1], ha = (farm?.fields || []).reduce((a, f) => a + (f.ha || 0), 0);
    const weak = (farm?.fields || []).filter((f) => f.weak).length, mins = isleAdvice?.[0] ? minutesIn(isleAdvice[0]) : farm?.usual_minutes, W = P.water || {};
    const gh = P.greenhouses || [], SC = P.season?.crops || [];
    // each part's crops from the season, so a tap on the tomatoes says when they will be picked
    const sea = (f) => SC.filter(f);
    return [
      { id: "palms", name: "Date palms", big: n0(P.palms?.count), rows: [["Producing", n0(P.palms?.producing)], ["Young", n0(P.palms?.young)],
        ...(P.palms?.varieties || []).map(([v, c]) => [v, n0(c)]), ["Planted area", ha.toFixed(1) + " ha", 1], ["Fields to check", weak ? String(weak) : "None", 1]],
        note: "Fields to check come from the satellite: weaker than their own last three years, in two pictures in a row.", sea: sea((c) => c.crop === "Date palms") },
      { id: "vegetables", name: "Vegetables", big: n0((P.vegetables || []).reduce((a, [, n]) => a + n, 0)) + " plants",
        rows: sea((c) => c.where === "Open field").length ? [] : (P.vegetables || []).map(([c, n]) => [c, n0(n)]), sea: sea((c) => c.where === "Open field") },
      { id: "papaya", name: "Papaya", big: n0(P.papaya?.count), rows: [["Fruiting", n0(P.papaya?.fruiting)]] },
      { id: "fodder", name: "Fodder", big: (P.fodder?.ha ?? "–") + " ha", rows: [["Crop", P.fodder?.crop || "–"]], sea: sea((c) => !!c.cuts) },
      { id: "greenhouses", name: "Greenhouses", big: String(gh.length),
        rows: [...(sea((c) => /^Greenhouse/.test(c.where)).length ? [] : gh.map((g, i) => ["Greenhouse " + (i + 1), g.crop])), ["Size of each", gh[0] ? n0(gh[0].m2) + " m²" : "–"],
          ["Cooling", P.greenhouse_cooling === "fan_pad" ? "Fans and wet pad" : "–"], ["Set to", (P.greenhouse_target_c ?? "–") + " °C"]], sea: sea((c) => /^Greenhouse/.test(c.where)) },
      { id: "cows", name: "Cows", big: n0(P.cows?.count), rows: [["Calves", n0(P.cows?.calves)]] },
      { id: "goats", name: "Goats", big: n0(P.goats?.count), rows: [["Kids", n0(P.goats?.kids)]] },
      { id: "water", name: "Water", big: last ? last.ec.toFixed(1) + " dS/m" : "–", rows: [["Water salt, latest", last ? last.ec.toFixed(1) + " dS/m" : "–", 1],
        ["Valve time this week", mins ? mins + " min" : "–", 1], ["Wells", n0(W.wells)], ["Well depth", n0(W.well_depth_m) + " m"], ["Pump", (W.pump_kw ?? "–") + " kW"],
        ["Water treatment (RO)", n0(W.ro_m3_day) + " m³ a day"], ["Tanks", n0(W.tanks) + " × " + n0(W.tank_l) + " L"], ["Reservoir", n0(W.reservoir_m3) + " m³"]],
        note: "Water salt is from your workers' meter readings; valve time is from this week's advice." },
      { id: "home", name: "House and workers", big: n0(farm?.people?.workers), rows: [["Workers", n0(farm?.people?.workers), 1], ["Cats (mother and kittens)", "4"]],
        note: "Jamal sends each worker the advice in their own language." }];
  }
  function isleCard(id) {
    const z = isleZones().find((q) => q.id === id); if (!z) return;
    $("#ic-ic").innerHTML = svgIc(id); $("#ic-h").textContent = z.name; $("#ic-big").textContent = z.big;
    const now = new Date(); now.setHours(12, 0, 0, 0); const win = (a, b) => dshort(a) + " – " + dshort(b);
    $("#ic-sea").replaceChildren(...(z.sea || []).map((c) => {
      const [st, tone] = cropStatus(c, now), kg = cropKg(c), li = el("li"), gn = /^Greenhouse (\w+)/.exec(c.where || ""); li.style.setProperty("--c", CROPC[c.crop] || "#8a6a2c");
      const nm = el("p", "ic-cn"); nm.append(el("i", "sea-dot"), el("b", "", c.crop)); if (gn) nm.append(el("span", "", "House " + gn[1]));
      const sub = [];
      if (c.plants && c.crop !== "Date palms") sub.push(c.crop === "Fig" ? `${c.plants} trees` : `${c.plants} plants`);
      if (c.pollination) sub.push("Pollination " + win(...c.pollination));
      cyc(c).forEach((y) => sub.push("Harvest " + win(...y.harvest)));
      if (c.cuts) sub.push("Cuts this year: " + c.cuts.length);
      const subP = el("p", "ic-cw"); sub.forEach((t) => subP.append(el("span", "", t)));
      li.append(nm, el("span", "ic-ck", kg ? kgText(kg) : ""), el("p", "ir-cs " + tone, st), subP); return li; }));
    $("#ic-sea").hidden = !(z.sea || []).length;
    $("#ic-rows").replaceChildren(...z.rows.flatMap(([k, v, live]) => { const dt = el("dt", "", k), dd = el("dd", live ? "live" : "", v); return [dt, dd]; }));
    $("#ic-rows").hidden = !z.rows.length;
    $("#ic-note").textContent = z.note || ""; $("#ic-note").hidden = !z.note;
    $("#isle-card").hidden = false; $$(".isle-chips button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.z === id)));
    $("#isle").classList.add("has-card"); if (!railsBeside()) railShow(null, true);
  }
  function isleUncard() { $("#isle-card").hidden = true; $("#isle").classList.remove("has-card"); $$(".isle-chips button").forEach((b) => b.setAttribute("aria-pressed", "false")); }
  // ---------- the numbers round the island ----------
  // Left: this week (the advice and four readings). Right: the season, crop by crop, and the land year by year, each one
  // folding away. On a phone there is no room beside the island, so the dock opens one at a time, where the part card goes.
  // Nothing here is new: it is the dashboard's own numbers, fewer of them, and the dock's "Farm dashboard" has the rest.
  let isleAl = null;
  const railsBeside = () => matchMedia("(min-width: 1100px) and (min-height: 640px)").matches;
  // where the island may sit in the explorer: between the rails when they are there, else the whole screen
  const isleRect = () => (railsBeside() ? { x: 344, y: 70, w: Math.max(200, innerWidth - 688), h: Math.max(200, innerHeight - 70 - 92) } : null);
  async function isleRails() {
    const P = farm?.profile || {}, now = new Date(); now.setHours(12, 0, 0, 0);
    const [adv, al] = await Promise.all([isleAdvice || api("advice?lang=en").catch(() => ({ advice: [] })), isleAl || api("alerts?lang=" + LANG).catch(() => ({ coming: [] }))]);
    isleAdvice = adv; isleAl = al;
    const list = (adv.advice || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1)), a0 = list[0];
    // this week's advice: what to do, the valve time against usual, and the way to the words themselves
    const mins = a0 ? minutesIn(a0) : farm?.usual_minutes, usual = farm?.usual_minutes || mins, extra = usual && mins > usual ? Math.round((mins / usual - 1) * 100) : 0;
    const ad = $("#ir-adv");
    if (a0) {
      const more = el("button", "ir-link", "Read the advice"); more.type = "button"; more.onclick = () => { closeIsle(); setTimeout(() => go("advice"), still ? 0 : 480); };
      const vt = el("p", "ir-v"); vt.append(el("b", "", String(mins)), el("span", "", "min a valve"), el("span", "chip " + (extra ? "gold" : "ok"), extra ? `+${extra}%` : "Usual"));
      ad.replaceChildren(el("p", "eyebrow", "This week's advice · " + dshort(a0.date)), el("h4", "", HEAD[a0.code] || "This week's advice"), vt, more); ad.hidden = false;
    } else ad.hidden = true;
    // four readings, in the dashboard's words
    const rs = farm?.readings || [], last = rs[rs.length - 1], weak = (farm?.fields || []).filter((f) => f.weak).length, nf = (farm?.fields || []).length;
    const nx = (al.coming || [])[0], days = nx ? Math.round((new Date(nx.day + "T12:00:00") - new Date()) / 864e5) : 0;
    const m = (k, v, u, c, tone) => { const d = el("div", "ir-mi"); d.append(el("span", "", k)); const b = el("b", "", String(v)); if (u) b.append(el("small", "", u)); d.append(b); if (c) d.append(el("em", tone || "", c)); return d; };
    $("#ir-m").replaceChildren(
      m("Water salt", last ? last.ec.toFixed(1) : "–", last ? UNIT[farm.meter_unit] || "dS/m" : "", last ? (last.ec > 2.7 ? "Above 2.7" : "Safe") : "", last && last.ec > 2.7 ? "warn" : "ok"),
      m("Valve time", mins ?? "–", "min", extra ? `+${extra}%` : "Usual", extra ? "gold" : "ok"),
      nx ? m("Weather ahead", KNAME[nx.kind] || "Warning", "", days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`, nx.kind === "rain" ? "" : "warn") : m("Weather ahead", "Calm", "", "No warnings", "ok"),
      m("Fields looking normal", nf - weak, "of " + nf, weak ? `${weak} to check` : "All well", weak ? "warn" : "ok"));
    // the season: each crop, what it is doing now and what it should bring
    const S = P.season, sea = $("#ir-sea");
    if (S?.crops?.length) {
      const order = (c) => { if (c.cuts) return 999; const cs = cyc(c); if (cs.some((y) => daysTo(y.harvest[0], now) <= 0 && daysTo(y.harvest[1], now) >= 0)) return -1;
        const up = cs.map((y) => daysTo(y.harvest[0], now)).filter((d) => d > 0); return up.length ? Math.min(...up) : 2000; };
      const crops = S.crops.slice().sort((p, q) => order(p) - order(q)), picking = crops.filter((c) => order(c) === -1).length;
      $("#ir-sea-s").textContent = picking === 1 ? "1 crop picking" : `${picking} crops picking`;
      $("#ir-crops").replaceChildren(...crops.map((c) => {
        const [st, tone] = cropStatus(c, now), kg = cropKg(c), li = el("li"); li.style.setProperty("--c", CROPC[c.crop] || "#c9b98f");
        const gn = /^Greenhouse (\w+)/.exec(c.where || ""), nm = el("p", "ir-cn"); nm.append(el("i", "sea-dot"), el("b", "", c.crop)); if (gn) nm.append(el("span", "", "House " + gn[1]));
        li.append(nm, el("span", "ir-ck", kg ? kgText(kg) : ""), el("p", "ir-cs " + tone, st)); return li; }));
      sea.hidden = false;
    } else sea.hidden = true;
    // the land, year by year: the whole farm's green each year against its best (the dashboard's year-by-year grid, in one row)
    const yrBox = $("#ir-yr"), fs = (farm?.fields || []).filter((f) => f.area && f.yr);
    try { landAN = landAN || await fetch(PUB.dash + "analytics.json", { cache: "force-cache" }).then((r) => r.json()); } catch { landAN = null; }
    if (!fs.length || !landAN) { yrBox.hidden = true; return; }
    const years = landAN.years.map((y) => y.y);
    const fy = years.map((_, i) => { let t = 0, w = 0; fs.forEach((f) => { const v = f.yr[i]; if (v != null) { t += v * (f.ha || 1); w += f.ha || 1; } }); return w ? t / w : null; });
    const bi = fy.reduce((b, v, i) => (v != null && (b < 0 || v > fy[b]) ? i : b), -1), li2 = fy.length - 1, svg = $("#ir-bars"); svg.replaceChildren();
    const W = 300, H = 92, B = 16, T = 14, bw = W / years.length, top = fy[bi] || 1;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    fy.forEach((v, i) => { const x = i * bw + bw * 0.18, w = bw * 0.64, h = v == null ? 0 : Math.max(3, (v / top) * (H - B - T)), pct = v == null ? null : Math.round((v / top) * 100);
      const r = svgEl("rect", { x, y: H - B - h, width: w, height: h, rx: Math.min(4, w / 2), fill: i === li2 ? "#2f8a4d" : i === bi ? "#86b65a" : "rgba(47,138,77,.32)" });
      r.dataset.tip = String(years[i]); r.dataset.tipB = pct == null ? "No clear picture" : pct === 100 ? "Greenest year" : pct + "% of the greenest year"; svg.append(r);
      if (i === li2 || i === bi) { const t = svgEl("text", { x: x + w / 2, y: H - B - h - 4, "text-anchor": "middle", class: "ir-bv" }); t.textContent = pct + "%"; svg.append(t); }
      if (i % 3 === 0 || i === li2) { const t = svgEl("text", { x: x + w / 2, y: H - 3, "text-anchor": "middle", class: "ir-bl" }); t.textContent = "'" + String(years[i]).slice(2); svg.append(t); } });
    $("#ir-yr-s").textContent = "Since " + years[0];
    const pl = fy[li2] != null && fy[bi] ? Math.round((fy[li2] / fy[bi]) * 100) : null;
    const say = bi === li2 ? `Your land is as green as it has been since ${years[0]}.` : pl == null ? "" : `Your land was greenest in ${years[bi]}. In ${years[li2]} it was at ${pl}% of that.`;
    $("#ir-yr-p").textContent = say; svg.setAttribute("aria-label", say || "Year by year"); yrBox.hidden = false;
  }
  // on a phone: the dock's "This week" and "Season" open one rail at a time, in the card's place
  function railShow(k, keepCard) {
    const box = $("#isle"); box.classList.toggle("show-l", k === "l"); box.classList.toggle("show-r", k === "r");
    $$(".ir-tog").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.rail === k)));
    if (k && !keepCard) isleUncard();
  }
  $$(".ir-tog").forEach((b) => (b.onclick = () => railShow(b.getAttribute("aria-expanded") === "true" ? null : b.dataset.rail)));
  addEventListener("resize", () => { if (isle && isleWhere === "overlay" && !$("#isle").hidden && !$("#isle").classList.contains("to-dash")) isle.frame(isleRect(), 0, "keep"); });

  // ---------- one live island, three places ----------
  // The same 3D farm (one canvas, mounted once) moves between: the explorer (#isle, full screen, studio cream), the farm dashboard's
  // backdrop (#farm-3d, behind the panels, deep green), and nowhere (paused). Moving the canvas keeps it running, so the change from
  // explorer to dashboard is one continuous move: the explorer's controls fade, the backdrop deepens, the island glides into the open
  // space between the panels, the header and side rail slide back in, and the panels rise in around the island.
  let isleWhere = null, isleEntry = "map", isleBusy = false;
  let farmMode = localStorage.getItem("liwa-farm-mode") === "sat" ? "sat" : "3d";
  const wait = (ms) => new Promise((r) => setTimeout(r, still ? 0 : ms));
  const frame2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // the open space of the dashboard, in #farm-3d's own pixels: the satellite fit's padding, but on a wide screen the island may also
  // float up beside the title
  function farmOpen() {
    const box = $("#farm-3d"), r = box.getBoundingClientRect(), p = farmPad(box);
    if (desk()) {   // beside the title, not under its buttons: the frame starts part way across the title block (from its side in Arabic)
      const t = $(".dash-title").getBoundingClientRect(), titleLeft = t.left + t.width / 2 < r.left + r.width / 2;
      if (titleLeft) p.left = Math.max(p.left, Math.round(t.left - r.left + t.width * 0.3)); else p.right = Math.max(p.right, Math.round(r.right - t.right + t.width * 0.3));
      p.top = 20; }
    else p.bottom = Math.max(p.bottom, 0);
    return { x: p.left, y: p.top, w: Math.max(120, r.width - p.left - p.right), h: Math.max(120, r.height - p.top - p.bottom) };
  }
  const pickZone = (id) => { if (isleWhere === "dash") explore(id); else { isle?.focus(id); isleCard(id); } };
  function isleUI() {
    const zones = isleZones(); railShow(null, true); isleRails().catch((e) => console.error("rails", e));
    $("#isle-h").textContent = farm?.farm === "demo" ? "Demo farm" : "Farm " + (farm?.farm || "");
    $("#isle-note").textContent = farm?.profile?.example ? "Example layout and counts. Water and satellite figures are your farm's own." : "Water and satellite figures are live.";
    $("#isle-chips").replaceChildren(...zones.map((z) => { const b = el("button", "isle-chip"); b.type = "button"; b.dataset.z = z.id; b.setAttribute("aria-pressed", "false");
      b.innerHTML = svgIc(z.id); b.append(el("span", "", z.name), el("b", "", z.big)); b.onclick = () => { isle?.focus(z.id); isleCard(z.id); }; return b; }));
    $("#isle-labels").replaceChildren(...zones.map((z) => { const b = el("button", "isle-lab"); b.type = "button"; b.tabIndex = -1; b.dataset.z = z.id;
      b.innerHTML = `<i>${svgIc(z.id)}</i>`; b.append(el("span", "", z.name), el("b", "", z.big)); b.onclick = () => pickZone(z.id); return b; }));
  }
  // the island itself, mounted once into #isle-stage wherever that is now
  // one build only, even when the quiet pre-build and a tap overlap; isleSeen: shown at least once (the first showing opens with the slide-in)
  let islePr = null, isleSeen = false;
  function ensureIsle() { return isle ? Promise.resolve(isle) : (islePr ||= buildIsle().catch((e) => { islePr = null; throw e; })); }
  async function buildIsle() {
    const { mount } = await loadIsle();
    const P = farm?.profile || {};
    isle = await mount($("#isle-stage"), { reduced: still, lite: lowEnd(), onLevel: (n) => document.documentElement.classList.toggle("lowfx", n >= 2), counts: { cows: P.cows?.count, calves: P.cows?.calves, goats: P.goats?.count, kids: P.goats?.kids },
      onPick: (id) => (isleWhere === "dash" ? explore(id) : isleCard(id)),
      // labels never pile up: one that would cover a label already placed waits (as on the farm map); the chips list every part
      onFrame: (sc) => { const placed = [];
        for (const b of $("#isle-labels").children) { const p = sc[b.dataset.z]; if (!p) continue; b.style.transform = `translate(${p.x}px, ${p.y}px)`;
          const w = (b._w ||= b.offsetWidth), h = (b._h ||= b.offsetHeight), r = { l: p.x - w / 2, r: p.x + w / 2, t: p.y - h - 16, b: p.y };
          const hit = placed.some((q) => r.l < q.r + 6 && r.r > q.l - 6 && r.t < q.b + 4 && r.b > q.t - 4);
          const on = p.on && !hit; if (on) placed.push(r); b.classList.toggle("on", on); } } });
    return isle;
  }
  const chromeIn = (box, ms = 0) => { box.classList.add("chrome-off"); setTimeout(() => box.classList.remove("chrome-off"), still ? 0 : ms); };
  const clipTo = (box, r, ms) => { box.style.transition = ms ? `clip-path ${ms}ms cubic-bezier(.65,0,.25,1)` : "none";
    box.style.clipPath = r ? `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px)` : "inset(0px 0px 0px 0px)"; };

  // from the map: the explorer opens as a circle growing from the farm pin
  async function openIsle(origin) {
    const box = $("#isle"); isleFrom = document.activeElement; isleEntry = "map"; isleUI(); isleUncard();
    box.style.clipPath = ""; box.style.transition = "";
    box.prepend($("#isle-world")); isleWhere = "overlay";
    box.style.setProperty("--ox", (origin?.x ?? innerWidth / 2) + "px"); box.style.setProperty("--oy", (origin?.y ?? innerHeight / 2) + "px");
    box.hidden = false; box.classList.remove("ready", "no3d", "to-dash"); requestAnimationFrame(() => box.classList.add("open"));
    document.body.classList.add("isle-on"); $("#isle-x").focus({ preventScroll: true });
    api("advice?lang=en").then((a) => { isleAdvice = a; }).catch(() => {});
    try {
      const fresh = !isle || !isleSeen; isleSeen = true; await ensureIsle(); if (box.hidden) return;
      isle.resize(); isle.mode("explore"); isle.dark(false, 0);
      isle.resume(); if (!fresh) isle.frame(isleRect(), 1600); else isle.frame(isleRect(), 0, "slide");
      box.classList.add("ready");
    } catch (e) { console.error("3D farm:", e); box.classList.add("no3d"); $("#isle-wait").textContent = "The 3D farm needs a newer browser. All the numbers are below."; }
  }
  function closeIsle() {
    const box = $("#isle"); if (box.hidden || isleBusy) return;
    if (isleEntry === "dash" && farmMode === "3d" && isle) return toDash();
    box.classList.remove("open", "ready"); document.body.classList.remove("isle-on");
    setTimeout(() => { if (isleWhere === "overlay") { isle?.pause(); isleWhere = null; } box.hidden = true; box.classList.remove("no3d"); $("#isle-wait").textContent = "Building your farm…"; }, still ? 0 : 450);
    isleFrom?.focus?.({ preventScroll: true });
  }
  // explorer → dashboard: one continuous move, the canvas never stops
  async function toDash() {
    const box = $("#isle"); if (isleBusy || !isle || box.hidden) { closeIsle(); go("farm"); return; }   // the explorer is not open (the farm may be built, paused, behind the map): just show the page
    isleBusy = true; isleUncard();
    setFarmMode("3d", true);
    go("farm"); await frame2();                                   // the dashboard lays itself out under the explorer
    const fr = $("#farm-3d").getBoundingClientRect(), o = farmOpen();
    box.classList.add("to-dash"); isle.mode("dash"); isle.dark(false, 0);
    isle.frame({ x: fr.left + o.x, y: fr.top + o.y, w: o.w, h: o.h }, 1300);
    clipTo(box, null, 0); box.offsetWidth; clipTo(box, fr, 900);     // the header and the side rail slide back in round it
    await wait(1250);
    // hand the canvas to the dashboard's backdrop: it stays exactly where it is on screen
    $("#farm-3d").append($("#isle-world")); isle.resize(true); isle.frame(farmOpen(), 0, "keep"); isleWhere = "dash";
    const v = $("#v-farm"); v.classList.remove("arrive"); v.offsetWidth; v.classList.add("arrive"); setTimeout(() => v.classList.remove("arrive"), 1800);
    box.hidden = true; box.classList.remove("open", "ready", "to-dash"); box.style.clipPath = ""; box.style.transition = "";
    document.body.classList.remove("isle-on"); isleBusy = false;
    $("#title")?.focus({ preventScroll: true });
  }
  // dashboard → explorer: the canvas lifts out of the backdrop and grows to full screen, the backdrop turns back to cream
  async function explore(zone) {
    if (isleBusy) return;
    const box = $("#isle"); isleBusy = true; isleFrom = document.activeElement; isleEntry = "dash"; isleUI(); isleUncard();
    try { await ensureIsle(); } catch (e) { isleBusy = false; return openIsle(); }
    const fr = $("#farm-3d").getBoundingClientRect(), o = farmOpen();
    box.classList.remove("ready", "no3d", "to-dash"); box.classList.add("open", "chrome-off"); clipTo(box, fr, 0); box.hidden = false;
    box.prepend($("#isle-world")); isle.resize(true); isle.frame({ x: fr.left + o.x, y: fr.top + o.y, w: o.w, h: o.h }, 0, "keep"); isleWhere = "overlay";
    document.body.classList.add("isle-on");
    box.offsetWidth; clipTo(box, null, 900);
    isle.mode("explore"); isle.dark(false, 600); isle.frame(isleRect(), 1300, zone ? "slide" : "home");
    if (zone) { isle.focus(zone); isleCard(zone); }
    box.classList.add("ready"); chromeIn(box, 650); $("#isle-x").focus({ preventScroll: true });
    await wait(950); isleBusy = false;
  }
  // the dashboard's own island: placed behind the panels whenever the farm page shows in 3D
  async function dashIsle(anim = true) {
    if (isleBusy || farmMode !== "3d" || $("#v-farm").hidden) return;
    const holder = $("#farm-3d");
    if ($("#isle-world").parentElement !== holder) holder.append($("#isle-world"));
    if (!$("#isle-labels").children.length) isleUI();
    const fresh = !isle || !isleSeen, cold = !isle; isleSeen = true;
    // opened straight on the farm (the installed app): the panels paint first, then the farm is built and its shaders compiled
    // off the main thread (warm), so the first frame of the fly-in does not stall the page
    if (cold) await new Promise((r) => requestAnimationFrame(() => (window.requestIdleCallback || setTimeout)(r, { timeout: 400 })));
    try { await ensureIsle(); if (cold) { isle.pause(); await isle.warm?.(holder.clientWidth, holder.clientHeight); } } catch (e) { console.error("3D farm:", e); setFarmMode("sat"); return; }
    if (farmMode !== "3d" || $("#v-farm").hidden) return;
    isleWhere = "dash"; isle.resize(); isle.mode("dash"); isle.dark(false, 0); isle.resume();
    isle.frame(farmOpen(), fresh ? 2600 : anim ? 1200 : 0, fresh || anim ? "home" : "keep");
  }
  // 3D farm or the satellite picture behind the dashboard (remembered); drawing the boundary needs the satellite picture
  function setFarmMode(m, quiet) {
    farmMode = m; localStorage.setItem("liwa-farm-mode", m);
    $("#v-farm").classList.toggle("is3d", m === "3d");
    $$(".farm-mode button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === m)));
    if (m === "sat") { if (isleWhere === "dash") { isle?.pause(); isleWhere = null; } if (farm && !$("#v-farm").hidden) farmBackdrop().catch((e) => console.error("backdrop", e)); }
    else if (!quiet) dashIsle();
  }
  $$(".farm-mode button").forEach((b) => (b.onclick = () => setFarmMode(b.dataset.m)));
  setFarmMode(farmMode, true);
  addEventListener("resize", () => { if (isleWhere === "dash" && !isleBusy) isle?.frame(farmOpen(), 300, "slide"); });

  // the dive: the map swoops down and tilts toward the farm; the island opens from the pin as the camera arrives
  async function dive() {
    const b = farmBounds(); loadIsle().catch(() => {});
    if (!map || !b) return openIsle();
    closeSheet(); const c = [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];
    if (!still) { map.flyTo({ center: c, zoom: 17.4, pitch: 62, bearing: map.getBearing() - 28, duration: 2300, curve: 1.6, essential: true }); await new Promise((r) => setTimeout(r, 1700)); }
    const r = map.getContainer().getBoundingClientRect(), p = map.project(c);
    openIsle({ x: r.left + p.x, y: r.top + p.y });
    if (!still) setTimeout(() => map.easeTo({ pitch: 0, bearing: 0, zoom: 15.6, duration: 0 }), 1200);   // ready for when the owner comes back
  }
  $("#isle-x").onclick = closeIsle; $("#isle-back").onclick = () => { isleUncard(); isle?.overview(); $$(".isle-chips button")[0]?.focus({ preventScroll: true }); };
  $("#isle-go").onclick = () => toDash();
  $("#isle-open").onclick = () => explore();
  document.addEventListener("keydown", (e) => { if (e.key !== "Escape" || $("#isle").hidden) return; e.preventDefault(); if (!$("#isle-card").hidden) $("#isle-back").click(); else closeIsle(); });
  // keep keyboard focus inside the 3D farm while it is open
  $("#isle").addEventListener("keydown", (e) => { if (e.key !== "Tab") return; const f = [...$$("#isle button:not([tabindex='-1'])")].filter((b) => b.offsetParent);
    if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } });

  // ---------- the farm: an overview over its own land (dark glass panels on the satellite picture) ----------
  let bgMap = null, bgPins = [], bgBounds = null, bgLib = null;
  const desk = () => matchMedia("(min-width: 1000px)").matches;
  const dshort = (iso) => new Date(iso + "T12:00:00").toLocaleDateString(LOC(), { day: "numeric", month: "short" });
  const mid = (g) => {                      // a label point: the middle of the field's biggest outline
    const polys = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates];
    const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
    let x = 0, y = 0; ring.forEach(([a, b]) => { x += a; y += b; }); return [x / ring.length, y / ring.length];
  };
  // the open part of the picture, not under a panel: the farm is fitted there
  function farmPad(box) {
    const r = box.getBoundingClientRect(), R = (q) => $(q).getBoundingClientRect(), pad = { top: 46, left: 40, right: 40, bottom: 40 };
    if (desk()) {
      pad.top = Math.round(R(".dash-title").bottom - r.top + 40); const sd = R(".dash-side"); if (sd.left + sd.width / 2 < r.left + r.width / 2) pad.left = Math.round(sd.right - r.left + 50); else pad.right = Math.round(r.right - sd.left + 50); pad.bottom = Math.round(r.bottom - R(".dash-bottom").top + 34);
    } else { pad.left = pad.right = 10; pad.top = 40; pad.bottom = Math.round(r.bottom - (R(".dash-title").top + scrollY) + 18); }   // phone: the island runs edge to edge and stops just above the title (on the light page nothing hides an overlap)
    pad.bottom = Math.min(pad.bottom, r.height - pad.top - 80); pad.right = Math.min(pad.right, r.width - pad.left - 120); pad.left = Math.min(pad.left, r.width - pad.right - 120);
    return pad;
  }
  // the farm map is live: zoom with the buttons, a pinch (two fingers) or Ctrl/⌘ + wheel; one finger and the plain wheel still scroll
  // the page. Once the owner has moved it, it stays where they put it (a phone's address bar resizing the page does not refit it).
  let bgMoved = false;
  const fitFarm = (anim) => { if (bgMap && bgBounds) bgMap.fitBounds(bgBounds, { padding: farmPad($("#farm-bg")), maxZoom: 17, duration: anim && !still ? 900 : 0 }); };
  addEventListener("resize", () => { if (bgMap && !$("#v-farm").hidden) { bgMap.resize(); if (!bgMoved) fitFarm(); } });
  $$(".farm-zoom button").forEach((b) => (b.onclick = () => {
    if (!bgMap) return;
    if (b.dataset.z === "home") { bgMoved = false; fitFarm(true); return; }
    bgMoved = true; b.dataset.z === "in" ? bgMap.zoomIn({ duration: still ? 0 : 300 }) : bgMap.zoomOut({ duration: still ? 0 : 300 });
  }));
  async function farmBackdrop() {
    if (bgMap) { bgMap.resize(); if (!bgMoved) fitFarm(); return; }
    bgBounds = farmBounds(); if (!bgBounds) return;
    const [lib, meta] = await Promise.all([import(PUB.vendor + "maplibre-gl.mjs"), fetch(PUB.maps + "meta.json").then((r) => r.json())]);
    bgLib = lib;
    if (!document.querySelector('link[href$="maplibre-gl.css"]')) { const css = el("link"); css.rel = "stylesheet"; css.href = PUB.vendor + "maplibre-gl.css"; document.head.append(css); }
    const [w, s, e, n] = meta.bbox, abs = PUB.maps;
    const mine = { type: "FeatureCollection", features: farm.fields.filter((f) => f.geometry).map((f) => ({ type: "Feature", geometry: f.geometry, properties: { weak: !!f.weak } })) };
    const b = bgBounds;
    bgMap = new lib.Map({ container: "farm-bg", attributionControl: false, fadeDuration: 0, cooperativeGestures: true,
      minZoom: 11, maxZoom: 19, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxBounds: [[w - .3, s - .3], [e + .3, n + .3]],
      center: [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2], zoom: 14.6,
      style: { version: 8, sources: {
        esri: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 18, attribution: "Powered by Esri · Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community" },
        sat: { type: "raster", tiles: [abs + "satellite/{z}/{x}/{y}.webp"], tileSize: 256, minzoom: meta.zoom[0], maxzoom: meta.zoom[1], bounds: [w, s, e, n] },
        mine: { type: "geojson", data: mine } },
        layers: [{ id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.2, "raster-contrast": 0.08 } },
          { id: "esri", type: "raster", source: "esri", paint: { "raster-saturation": -0.15, "raster-contrast": 0.06 } },
          { id: "tint", type: "fill", source: "mine", paint: { "fill-color": ["case", ["get", "weak"], "#ECD7A0", "#F3EFE3"], "fill-opacity": ["case", ["get", "weak"], .2, .06] } },
          { id: "glow", type: "line", source: "mine", paint: { "line-color": "#ECD7A0", "line-width": ["case", ["get", "weak"], 9, 0], "line-opacity": .3, "line-blur": 5 } },
          // each field's outline drawn twice: a dark edge under a bright line, so it reads on pale sand and dark palms alike
          { id: "edge-case", type: "line", source: "mine", layout: { "line-join": "round" }, paint: { "line-color": "#08120B", "line-opacity": .7,
            "line-width": ["interpolate", ["linear"], ["zoom"], 13, ["case", ["get", "weak"], 5, 4], 18, ["case", ["get", "weak"], 8, 6.5]], "line-blur": .6 } },
          { id: "edge", type: "line", source: "mine", layout: { "line-join": "round" }, paint: { "line-color": ["case", ["get", "weak"], "#F6D47E", "#FFFFFF"], "line-opacity": 1,
            "line-width": ["interpolate", ["linear"], ["zoom"], 13, ["case", ["get", "weak"], 2.6, 2], 18, ["case", ["get", "weak"], 4, 3.2]] } }] } });
    bgMap.on("load", () => {
      fitFarm();
      bgMap.on("movestart", (e) => { if (e.originalEvent) bgMoved = true; });
      bdLayers();
      bgMap.touchZoomRotate.disableRotation();
      farm.fields.filter((f) => f.geometry).forEach((f) => {
        // a small numbered badge on each field; the field to check gets the words. Badges never pile up: see declutter
        const pin = el("div", "f-pin" + (f.weak ? " weak" : "")); pin.title = "Field " + f.field;
        pin.append(el("b", "", String(f.field)), f.weak ? el("span", "", "Check this week") : "");
        bgPins.push(new lib.Marker({ element: pin, anchor: "left", offset: [-13, 0] }).setLngLat(mid(f.geometry)).addTo(bgMap));
      });
      // the field to check is placed first; any other badge that would overlap one already placed waits until zoomed in
      const declutter = () => {
        const placed = [];
        [...bgPins].sort((a, b) => b.getElement().classList.contains("weak") - a.getElement().classList.contains("weak")).forEach((m) => {
          const e = m.getElement(); e.classList.remove("hid"); const r = e.getBoundingClientRect();
          const hit = placed.some((q) => r.left < q.right + 4 && r.right > q.left - 4 && r.top < q.bottom + 4 && r.bottom > q.top - 4);
          if (hit) e.classList.add("hid"); else placed.push(r);
        });
      };
      bgMap.on("moveend", declutter); bgMap.on("resize", declutter); bgMap.once("idle", declutter);
    });
  }

  // ---- Draw my boundary: the owner taps the corners of the farm on the live map, and the line is saved with the farm ----
  // Same way of working as the website's tool (site/assets/dash/draw.js): tap to add a corner, drag one to move it, a small dot
  // between two corners adds one there, a selected corner can be removed (button, Delete key) or nudged with the arrow keys.
  // The server checks it again (store.check_ring). The saved line is drawn on the farm map in gold over a dark edge.
  let bd = [], bdSel = -1, bdOn = false, bdMarks = [];
  const BD_EMPTY = { type: "FeatureCollection", features: [] };
  const bdKX = 111320, bdKY = 110700;
  const bdHa = (pts) => { if (pts.length < 3) return 0; const la = pts.reduce((t, p) => t + p[1], 0) / pts.length, c = Math.cos(la * Math.PI / 180) * bdKX;
    const q = pts.map(([x, y]) => [(x - pts[0][0]) * c, (y - pts[0][1]) * bdKY]); let a = 0; q.forEach(([x, y], i) => { const [u, v] = q[(i + 1) % q.length]; a += x * v - u * y; }); return Math.abs(a) / 2e4; };
  const bdCross = (pts) => { const n = pts.length, side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[(j + 1) % n];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true; } return false; };
  // the line round all the traced fields (their convex hull): a quick start the owner then corrects
  const bdHull = () => { const p = farm.fields.filter((f) => f.geometry).flatMap((f) => (f.geometry.type === "MultiPolygon" ? f.geometry.coordinates.flat(2) : f.geometry.coordinates.flat()))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (p.length < 3) return [];
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (const q of p.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return bdThin(lo.slice(0, -1).concat(up.slice(0, -1))).map(([x, y]) => [+x.toFixed(7), +y.toFixed(7)]); };
  // fewer corners, same shape: drop the corner closest to the straight line between its neighbours while that is under 8 m
  const bdThin = (pts) => {
    const la = pts.reduce((t, p) => t + p[1], 0) / (pts.length || 1), c = Math.cos(la * Math.PI / 180) * bdKX, q = pts.map(([x, y]) => [x * c, y * bdKY]);
    const off = (i) => { const n = q.length, [ax, ay] = q[(i - 1 + n) % n], [bx, by] = q[i], [cx, cy] = q[(i + 1) % n], L = Math.hypot(cx - ax, cy - ay) || 1e-9; return Math.abs((cx - ax) * (ay - by) - (ax - bx) * (cy - ay)) / L; };
    while (q.length > 4) { let k = 0, m = Infinity; for (let i = 0; i < q.length; i++) { const d = off(i); if (d < m) { m = d; k = i; } } if (m >= 8) break; q.splice(k, 1); pts = pts.slice(); pts.splice(k, 1); }
    return pts;
  };
  const bdGeo = (pts, closed) => pts.length < 2 ? BD_EMPTY : { type: "FeatureCollection", features: [
    ...(closed && pts.length >= 3 ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...pts, pts[0]]] } }] : []),
    { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: closed && pts.length >= 3 ? [...pts, pts[0]] : pts } }] };
  function bdLayers() {
    bgMap.addSource("bd", { type: "geojson", data: farm.boundary ? bdGeo(farm.boundary.ring, true) : BD_EMPTY });
    bgMap.addLayer({ id: "bd-fill", type: "fill", source: "bd", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#F6D47E", "fill-opacity": .1 } });
    bgMap.addLayer({ id: "bd-case", type: "line", source: "bd", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#08120B", "line-opacity": .75, "line-blur": .5, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 6, 18, 10] } });
    bgMap.addLayer({ id: "bd-line", type: "line", source: "bd", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#FFC94D", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 3, 18, 5] } });
    bgMap.on("click", (e) => { if (!bdOn) return; bd.push([+e.lngLat.lng.toFixed(7), +e.lngLat.lat.toFixed(7)]); bdSel = bd.length - 1; bdPaint(); });
    bdPanel();
  }
  function bdPaint() {
    if (!bgMap) return;
    bgMap.getSource("bd").setData(bdOn ? bdGeo(bd, bd.length >= 3) : farm.boundary ? bdGeo(farm.boundary.ring, true) : BD_EMPTY);
    bdMarks.forEach((m) => m.remove()); bdMarks = [];
    if (!bdOn) return;
    bd.forEach((p, i) => {
      const b = el("button", "bd-c" + (i === bdSel ? " sel" : "")); b.type = "button"; b.setAttribute("aria-label", `Corner ${i + 1} of ${bd.length}` + (i === bdSel ? ", selected" : ""));
      const m = new bgLib.Marker({ element: b, draggable: true }).setLngLat(p).addTo(bgMap);
      b.addEventListener("click", (e) => { e.stopPropagation(); bdSel = i; bdPaint(); bdMarks[i]?.getElement().focus({ preventScroll: true }); });
      m.on("dragstart", () => { bdSel = i; b.classList.add("sel"); });
      m.on("drag", () => { const q = m.getLngLat(); bd[i] = [+q.lng.toFixed(7), +q.lat.toFixed(7)]; bgMap.getSource("bd").setData(bdGeo(bd, bd.length >= 3)); bdStatus(); });
      m.on("dragend", () => bdPaint());
      bdMarks.push(m);
    });
    // a small dot half way along each side adds a corner there
    if (bd.length >= 2) (bd.length >= 3 ? bd : bd.slice(0, 1)).forEach((p, i) => {
      const q = bd[(i + 1) % bd.length], b = el("button", "bd-m"); b.type = "button"; b.setAttribute("aria-label", `Add a corner between corners ${i + 1} and ${(i + 1) % bd.length + 1}`);
      b.addEventListener("click", (e) => { e.stopPropagation(); bd.splice(i + 1, 0, [+((p[0] + q[0]) / 2).toFixed(7), +((p[1] + q[1]) / 2).toFixed(7)]); bdSel = i + 1; bdPaint(); });
      bdMarks.push(new bgLib.Marker({ element: b }).setLngLat([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]).addTo(bgMap));
    });
    bdStatus();
  }
  function bdStatus() {
    const n = bd.length, bad = n >= 3 && bdCross(bd), ha = bdHa(bd);
    $("#bd-tip").textContent = n === 0 ? "Tap each corner of your farm on the map, going round it once. Pinch or use + and − to zoom in close."
      : n < 3 ? `Corner ${n} placed. Keep tapping round the farm.` : bad ? "Two sides cross. Drag a corner so the line goes round the farm once."
      : "Drag a corner to move it. Tap a small dot between two corners to add one there.";
    $("#bd-tip").classList.toggle("warn", bad);
    $("#bd-stat").textContent = n ? `${n} corner${n === 1 ? "" : "s"}${n >= 3 ? " · " + ha.toFixed(1) + " ha" : ""}` : "";
    $("#bd-save").disabled = n < 3 || bad; $("#bd-undo").disabled = !n; $("#bd-del").hidden = bdSel < 0 || bdSel >= n || n <= 3;
  }
  function bdPanel() {
    const b = farm.boundary, box = $("#bd-row");
    box.replaceChildren();
    const t = el("div", "bd-txt");
    t.append(el("b", "", b ? `Your boundary · ${b.ha.toFixed(1)} ha` : "Your boundary"), el("span", "", b ? `Saved ${dshort(b.saved)}. You can change it at any time.` : "Not drawn yet. Draw the line round your farm, so we watch exactly your land."));
    if (b && b.overlap_ha > 0) t.append(el("span", "bd-flag", `About ${b.overlap_ha} ha of it is also inside another farm's line. Our team will check both lines with you.`));
    const go = el("button", "bd-go", b ? "Edit boundary" : "Draw my boundary"); go.type = "button"; go.onclick = bdStart;
    box.append(t, go, infoBtn("boundary"));
  }
  // drawing needs the satellite picture: from the 3D farm, switch to it first and start once its map is ready
  // Cancelling puts back the picture the owner had (the 3D farm); after a save the satellite stays, so they see their new line.
  let bdBack = null;
  async function bdStart() {
    if (farmMode === "3d") { bdBack = "3d"; setFarmMode("sat"); for (let i = 0; i < 100 && !(bgMap && bgMap.getSource("bd")); i++) await new Promise((r) => setTimeout(r, 100)); if (!bgMap?.getSource("bd")) return; }
    bdStart0();
  }
  function bdStart0() {
    if (!bgMap) return;
    bd = farm.boundary ? farm.boundary.ring.map((p) => p.slice()) : []; bdSel = -1; bdOn = true;
    document.body.classList.add("drawing"); scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    bgMap.cooperativeGestures.disable(); bgMap.scrollZoom.enable(); bgMap.getCanvas().style.cursor = "crosshair";
    bgPins.forEach((m) => m.getElement().classList.add("dim"));
    $("#bd-sheet").hidden = false; $("#bd-from").hidden = !bdHull().length;
    setTimeout(() => { bgMap.resize(); bdFit(); }, 60);
    bdPaint(); $("#bd-sheet h3").focus?.();
  }
  function bdStop(saved) {
    const back = bdBack; bdBack = null;
    if (back && !saved) setTimeout(() => setFarmMode(back), 0);
    bdOn = false; bdSel = -1; document.body.classList.remove("drawing");
    bgMap.cooperativeGestures.enable(); bgMap.getCanvas().style.cursor = "";
    bgPins.forEach((m) => m.getElement().classList.remove("dim"));
    $("#bd-sheet").hidden = true; $("#bd-err").textContent = ""; $("#bd-warn").hidden = true; setTimeout(() => { bgMap.resize(); }, 50);
    bdPaint(); bdPanel();
  }
  $("#bd-undo").onclick = () => { bd.pop(); bdSel = bd.length - 1; bdPaint(); };
  $("#bd-clear").onclick = () => { bd = []; bdSel = -1; bdPaint(); };
  $("#bd-from").onclick = () => { bd = bdHull(); bdSel = -1; bdPaint(); bdFit(); };
  // the line fitted into the part of the map the sheet leaves open (beside it on wide screens, above it on phones)
  function bdFit() {
    const pts = bd.length ? bd : bdHull(); if (!pts.length) return;
    const m = $("#farm-bg").getBoundingClientRect(), sh = $("#bd-sheet").getBoundingClientRect(), side = sh.width < m.width * .6, pad = { top: 40, left: 40, right: 40, bottom: 40 };
    if (side && sh.right < m.right - 200) pad.left = Math.round(sh.right - m.left + 30); else pad.bottom = Math.round(m.bottom - sh.top + 30);
    pad.bottom = Math.min(pad.bottom, m.height - 140);
    bgMap.fitBounds(pts.reduce((B, p) => [[Math.min(B[0][0], p[0]), Math.min(B[0][1], p[1])], [Math.max(B[1][0], p[0]), Math.max(B[1][1], p[1])]], [[180, 90], [-180, -90]]),
      { padding: pad, maxZoom: 17.5, duration: still ? 0 : 600 });
  }
  $("#bd-del").onclick = () => { if (bdSel >= 0 && bd.length > 3) { bd.splice(bdSel, 1); bdSel = -1; bdPaint(); } };
  $("#bd-cancel").onclick = () => bdStop();
  // saving: if the line covers land another owner has already marked, the server says so first (409) and the owner
  // chooses to check the corners or save anyway (then our team looks at both lines)
  async function bdSave(confirm) {
    const btn = $("#bd-save"); btn.disabled = true; btn.textContent = "Saving…"; $("#bd-err").textContent = ""; $("#bd-warn").hidden = true;
    try {
      const r = DEMO ? await (await demo()).fetch("boundary", { ring: bd, confirm })
        : await fetch(API + "boundary", { method: "POST", headers: { "content-type": "application/json", "x-owner": "1" }, body: JSON.stringify({ ring: bd, confirm }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409) { $("#bd-warn-t").textContent = j.detail?.message || "Your line covers land another owner has marked."; $("#bd-warn").hidden = false; $("#bd-fix").focus(); return; }
      if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : "Could not save. Check your connection and try again.");
      farm.boundary = j; bdStop(true);
    } catch (e) { $("#bd-err").textContent = e.message; }
    finally { btn.textContent = "Save boundary"; if (bdOn) bdStatus(); }
  }
  $("#bd-save").onclick = () => bdSave(false);
  $("#bd-anyway").onclick = () => bdSave(true);
  $("#bd-fix").onclick = () => { $("#bd-warn").hidden = true; bdMarks[0]?.getElement().focus({ preventScroll: true }); };
  addEventListener("keydown", (e) => {
    if (!bdOn) return;
    if (e.key === "Escape") { bdStop(); return; }
    if (bdSel < 0 || !bd[bdSel] || e.target.closest?.("input, textarea")) return;
    if ((e.key === "Delete" || e.key === "Backspace") && bd.length > 3) { e.preventDefault(); bd.splice(bdSel, 1); bdSel = -1; bdPaint(); return; }
    const st = 0.00001 * (e.shiftKey ? 10 : 2), mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[e.key];
    if (mv) { e.preventDefault(); bd[bdSel] = [+(bd[bdSel][0] + mv[0]).toFixed(7), +(bd[bdSel][1] + mv[1]).toFixed(7)]; bdPaint(); bdMarks[bdSel]?.getElement().focus({ preventScroll: true }); }
  });

  // ---- "How to read" notes: every chart has a small i button that opens one of these ----
  // Three short parts each: what the chart shows, how to read it, what to do about it. Facts only from the data and methods behind it.
  const sw = (c) => `<i class="sw ${c}"></i>`;
  const INFO = {
    salt: ["Water salt", [
      ["What it shows", "How salty your well water is, from the meter readings your workers send each week. The last 12 readings, oldest on the left."],
      ["How to read it", `A taller bar means saltier water. ${sw("s-gold")} The gold bar is the newest reading. The green dashed line is 2.7 dS/m: below it, salt does not reduce the date harvest (FAO Paper 29). The higher above it, the bigger the loss.`],
      ["What to do", "Nothing extra: when the water is above 2.7, Jamal's weekly advice adds water to wash the salt below the roots. If the water ever reaches 12, Jamal will say it is time for an expert visit."]]],
    tsalt: ["Water salt, latest", [
      ["What it shows", "The newest meter reading from your workers, with the small line showing how it moved over recent weeks."],
      ["How to read it", `The big number is the salt in dS/m. The chip says <b>Safe</b> below 2.7 and <b>Above 2.7</b> when it is higher. ${sw("s-sage-l")} The faint green line on the small chart is 2.7.`],
      ["What to do", "Open the Water salt chart below for the full picture."]]],
    valve: ["Valve time", [
      ["What it shows", "How many minutes to open each valve, as Jamal advised each week. The last 8 weeks, oldest on the left."],
      ["How to read it", `${sw("s-gold")} The gold dot is this week. The dashed line is your usual time. A dot above the line means extra water that week, for heat or to wash out salt. The chip shows how much more than usual, in percent.`],
      ["What to do", "Check your workers are watering for the advised time. The full message is on the Advice page."]]],
    weather: ["Weather ahead", [
      ["What it shows", "The next weather warning for your farm: extreme heat, heat for animals, rain, a locust bulletin or a palm check reminder. The same warning your workers get."],
      ["How to read it", "The chip says when: today, tomorrow or in a few days. <b>Calm</b> means no warning is coming."],
      ["What to do", "Read the full warning on the Alerts page. It says what to do, such as watering early morning or evening on very hot days."]]],
    gauge: ["Fields looking normal", [
      ["What it shows", "How many of your fields look as green as usual in the latest satellite pictures."],
      ["How to read it", "The arc fills with the share that look normal. A field is marked <b>to check</b> when it is clearly weaker than its own last three years at this time of year, in two pictures in a row."],
      ["What to do", "Walk to any field marked <b>Check this week</b> on the map above and look at the palms and the drippers."]]],
    advice: ["This week's advice", [
      ["What it shows", "The main point of this week's message from Jamal, and one block for each of the last six weeks, oldest on the left."],
      ["How to read it", `${sw("s-gold")} Gold: extra water (heat or salt). ${sw("s-sage")} Green: the usual watering. ${sw("s-rust")} Orange: one field needs a look. A row of gold means a hot or salty spell.`],
      ["What to do", "Tap <b>Read it word for word</b> to see exactly what your workers were sent."]]],
    fields: ["Your fields", [
      ["What it shows", "How big each of your fields is, in hectares. The whole ring is your whole planted area; the number in the middle is the total."],
      ["How to read it", "A bigger slice is a bigger field. Each colour is one field, named in the list beside it. A field marked <b>check</b> looks weaker than usual from space."],
      ["Good to know", "The outlines are traced from satellite pictures, not official parcel maps, so a hectare or two either way is normal."]]],
    seasons: ["Green through the seasons", [
      ["What it shows", "How green your palms have looked from space in every clear picture since 2017 (Sentinel-2 satellite)."],
      ["How to read it", `Up means greener. The scale is NDVI, a standard measure of living leaves: ${sw("s-sand")} bare sand is about 0.10 and ${sw("s-band")} half of Liwa's planted areas sit between 0.14 and 0.26. ${sw("s-gold")} The gold line is your whole farm; ${sw("s-faint")} the faint lines are your fields one by one. The line rises and falls with the seasons, so compare the same months across years.`],
      ["What to do", "Watch the trend over years, not single dips: one low picture is often haze or dust. Touch the chart to see the value on any date."]]],
    boundary: ["Your boundary", [
      ["What it is", "The line round your whole farm, drawn by you on the satellite map. The numbered fields inside were traced from satellite pictures and can miss a corner or take in a neighbour's palms."],
      ["Why it matters", "It tells us exactly which land is yours, so our team can check the traced fields against it and watch your farm, not the land next to it."],
      ["How to draw it", "Zoom in close. Tap each corner of the farm, going round once; drag a corner to move it; tap a small dot between two corners to add one. <b>Start from my fields</b> puts a first line round all your fields for you to correct. Then tap <b>Save boundary</b>."]]],
    months: ["This year, month by month", [
      ["What it shows", "Each month of this year next to the same month in every earlier year since 2017, for your whole farm. Months still to come show only the earlier years."],
      ["How to read it", `Up means greener (NDVI, as in the chart above). ${sw("s-gold-dot")} The gold dot is this year. ${sw("s-usual")} The white tick is the usual for that month (the middle of the earlier years) and ${sw("s-range")} the pale bar runs from their lowest to their highest. A dot above the tick is a greener month than usual; a dot below the bar is the least green that month has been since 2017.`],
      ["What to do", "One low month is often haze, dust or pruning. Several months in a row below the tick are worth a walk round the fields. Touch a month to see its numbers."]]],
    years: ["Year by year", [
      ["What it shows", "Each row is one field and each square one year, from the October to December pictures."],
      ["How to read it", `${sw("s-ramp")} Dark green means as green as that field's best year; pale means it had lost green. An empty square means no clear picture that year. Each field is compared only with itself, so a small young field and a big old one can both reach dark green.`],
      ["What to do", "A row that fades towards the right is a field losing green over the years: worth a closer look on the ground."]]],
    table: ["What the map measures", [
      ["Trend / yr", "How much greener (+) or less green (−) the field has become each year since 2017, in percent of its best."],
      ["Risk 12 mo", "The chance the field loses a third of its green within the next year. Tested by replaying 2024 and 2025 and checking against what really happened."],
      ["Thirsty?", "How much hotter (+) or cooler (−) the field is than other fields just as green, from Landsat heat pictures. Well-watered palms keep cooler, so a hot field may be short of water. A dash means too few clear heat pictures."]]],
  };
  const pop = $("#info-pop"), canPop = typeof pop.showPopover === "function";
  let popFrom = null;
  function placePop() {
    if (!popFrom) return;
    const r = popFrom.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
    const left = Math.max(10, Math.min(r.left + r.width / 2 - w / 2, vw - w - 10));
    // below the button, or above it; never over the header and the ribbon (when neither side has room, it scrolls inside)
    const ceil = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-px")) || 0) + 8;
    pop.style.maxHeight = ""; let top;
    if (r.bottom + 10 + h <= vh - 10) top = r.bottom + 10;
    else if (r.top - 10 - h >= ceil) top = r.top - 10 - h;
    else if (vh - r.bottom > r.top - ceil) { top = r.bottom + 10; pop.style.maxHeight = vh - top - 10 + "px"; }
    else { top = ceil; pop.style.maxHeight = r.top - 10 - ceil + "px"; }
    pop.style.left = left + "px"; pop.style.top = top + "px";
  }
  function openInfo(btn) {
    const [title, parts] = INFO[btn.dataset.info] || [];
    if (!title) return;
    if (popFrom === btn && (canPop ? pop.matches(":popover-open") : !pop.hidden)) { closeInfo(); return; }
    popFrom?.setAttribute("aria-expanded", "false");
    $("#ip-h").textContent = tr(title);
    $("#ip-body").replaceChildren(...parts.map(([h, html]) => { const s = el("section"); s.append(el("h5", "", tr(h))); const p = el("p"); p.innerHTML = tr(html); s.append(p); return s; }));   // static, written above, and its translation from our own files
    popFrom = btn; btn.setAttribute("aria-expanded", "true");
    if (canPop) { if (!pop.matches(":popover-open")) pop.showPopover(); } else pop.hidden = false;
    placePop(); pop.querySelector(".ip-x").focus({ preventScroll: true });
  }
  function closeInfo() { if (canPop) { if (pop.matches(":popover-open")) pop.hidePopover(); } else { pop.hidden = true; pop.dispatchEvent(new Event("toggle")); } }
  pop.addEventListener("toggle", () => {
    if (canPop && pop.matches(":popover-open")) return;
    if (popFrom) { popFrom.setAttribute("aria-expanded", "false"); if (pop.contains(document.activeElement) || document.activeElement === document.body) popFrom.focus({ preventScroll: true }); }
    popFrom = null;
  });
  if (!canPop) { pop.hidden = true; pop.querySelector(".ip-x").onclick = closeInfo; addEventListener("keydown", (e) => e.key === "Escape" && closeInfo()); }
  document.addEventListener("click", (e) => { const b = e.target.closest(".info"); if (b) { e.stopPropagation(); openInfo(b); } });
  addEventListener("resize", placePop); addEventListener("scroll", () => popFrom && placePop(), { passive: true, capture: true });
  const infoBtn = (k) => { const b = el("button", "info"); b.type = "button"; b.dataset.info = k; b.setAttribute("aria-label", "How to read: " + INFO[k][0]); b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-controls", "info-pop"); return b; };

  // ---- the hover note on charts: the value under the finger or the pointer (the same values are in the table and the labels) ----
  const tipEl = $("#tip");
  function showTip(x, y, head, body) {
    tipEl.replaceChildren(el("b", "", head), ...(body ? [el("span", "", body)] : [])); tipEl.hidden = false;
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    tipEl.style.left = Math.max(8, Math.min(x - w / 2, innerWidth - w - 8)) + "px";
    tipEl.style.top = (y - h - 14 < 8 ? y + 18 : y - h - 14) + "px";
  }
  const hideTip = () => { tipEl.hidden = true; };
  addEventListener("scroll", hideTip, { passive: true, capture: true });
  // any element with data-tip / data-tip-b shows them on hover and touch
  document.addEventListener("pointerover", (e) => { const t = e.target.closest?.("[data-tip]"); if (!t) return; const r = t.getBoundingClientRect(); showTip(r.left + r.width / 2, r.top, t.dataset.tip, t.dataset.tipB); });
  document.addEventListener("pointerout", (e) => { if (e.target.closest?.("[data-tip]")) hideTip(); });

  // small charts, drawn in SVG
  let gid = 0;
  const grad = (svg, a, b, o1 = 1, o2 = 1) => { const id = "g" + ++gid, g = svgEl("linearGradient", { id, x1: 0, x2: 0, y1: 0, y2: 1 });
    g.append(svgEl("stop", { offset: 0, "stop-color": a, "stop-opacity": o1 }), svgEl("stop", { offset: 1, "stop-color": b, "stop-opacity": o2 }));
    let d = svg.querySelector("defs"); if (!d) { d = svgEl("defs", {}); svg.prepend(d); } d.append(g); return `url(#${id})`; };
  function sparkArea(vals, safe) {
    const svg = svgEl("svg", { viewBox: "0 0 140 46", preserveAspectRatio: "none", "aria-hidden": "true" });
    if (vals.length < 2) return svg;
    const lo = Math.min(...vals, safe ?? Infinity) - .2, hi = Math.max(...vals, safe ?? -Infinity), x = (i) => (i * 140) / (vals.length - 1), y = (v) => 40 - ((v - lo) / (hi - lo || 1)) * 34;
    const d = vals.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
    svg.append(svgEl("path", { d: d + " L140 46 L0 46 Z", fill: grad(svg, "#ECD7A0", "#ECD7A0", .35, 0) }),
      svgEl("path", { d, fill: "none", stroke: "#ECD7A0", "stroke-width": 1.8, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }));
    if (safe != null) svg.append(svgEl("line", { x1: 0, x2: 140, y1: y(safe), y2: y(safe), stroke: "#A3B58E", "stroke-opacity": .8, "stroke-dasharray": "3 3", "stroke-width": 1, "vector-effect": "non-scaling-stroke" }));
    return svg;
  }
  function lollipops(vals, usual) {
    const svg = svgEl("svg", { viewBox: "0 0 140 46", "aria-hidden": "true" }), hi = Math.max(...vals, usual) * 1.05, lo = Math.min(...vals, usual) * .8;
    const y = (v) => 42 - ((v - lo) / (hi - lo || 1)) * 34, step = 140 / Math.max(vals.length, 1);
    svg.append(svgEl("line", { x1: 0, x2: 140, y1: y(usual), y2: y(usual), stroke: "rgba(243,239,227,.25)", "stroke-dasharray": "2 3" }));
    vals.forEach((v, i) => { const cx = step * i + step / 2, last = i === vals.length - 1;
      svg.append(svgEl("line", { x1: cx, x2: cx, y1: 46, y2: y(v), stroke: last ? "#ECD7A0" : "rgba(243,239,227,.45)", "stroke-width": 1.4 }),
        svgEl("circle", { cx, cy: y(v), r: last ? 3.6 : 2.6, fill: last ? "#ECD7A0" : "#F3EFE3" })); });
    return svg;
  }
  function gauge(pct, label) {
    const svg = svgEl("svg", { viewBox: "0 0 120 72", class: "gauge", "aria-hidden": "true" }), arc = "M14 64 A46 46 0 0 1 106 64", L = Math.PI * 46;
    svg.append(svgEl("path", { d: arc, fill: "none", stroke: "rgba(255,255,255,.1)", "stroke-width": 9, "stroke-linecap": "round" }),
      svgEl("path", { d: arc, fill: "none", stroke: grad(svg, "#F1DDA6", "#C7A257"), "stroke-width": 9, "stroke-linecap": "round", "stroke-dasharray": `${(L * pct) / 100} ${L}` }));
    const t = svgEl("text", { x: 60, y: 58, "text-anchor": "middle", fill: "#F3EFE3", style: "font: 400 24px var(--serif)" }); t.textContent = pct + "%";
    const u = svgEl("text", { x: 60, y: 71, "text-anchor": "middle", fill: "rgba(243,239,227,.6)", style: "font: 500 8.5px var(--sans)" }); u.textContent = label;
    svg.append(t, u); return svg;
  }
  const tile = (title, chip, value, unit, foot, info) => {
    const t = el("article", "tile"), h = el("div", "tile-h"), n = el("span", "tile-n"); n.append(el("span", "", title)); if (info) n.append(infoBtn(info)); h.append(n);
    if (chip) h.append(el("span", "chip " + (chip[1] || ""), chip[0]));
    t.append(h);
    if (value != null) { const v = el("div", "tile-v", String(value)); if (unit) v.append(el("small", "", unit)); t.append(v); }
    if (foot) t.append(foot);
    return t;
  };
  const firstLine = (txt) => (txt || "").split("\n")[0].replace(/^[^\p{L}\p{N}]+/u, "").trim();
  // every language's dose line starts with ➡️ and gives the new minutes first ("➡️ دقائق كل صمام: 48 بدلاً من 40")
  const minutesIn = (a) => { const m = /➡️\D*?(\d+)/u.exec(a.text || ""); return m ? +m[1] : farm.usual_minutes; };
  const HEAD = { LEACH: "Wash the salt below the roots", STRESS_SALT: "Wash the salt below the roots", HEAT_UP: "A little more water for the heat", HEAT_DOWN: "Back to the usual watering",
    STEADY: "Keep the usual watering", STRESS_CHECK: "One field needs a look", DRAIN: "Check the drainage", REFER: "Time for an expert visit", ASK_READING: "A new water reading is due" };
  const KNAME = { heat: "Extreme heat", animals: "Heat for animals", rain: "Rain", locust: "Locusts", pest: "Pests" };

  // ---------- this season: planting, harvest windows, jobs coming up and the farm's records ----------
  // What a farm tells us at onboarding and as the season goes, in one place. Crops are grouped by where they grow; each is a
  // lane on a shared year: a thin hatched line while it grows, a solid bar for its harvest window, a dashed outline for palm
  // pollination, dots for fodder cuts, and a line for today. Each crop keeps one colour (CROPC: the order inside a group is
  // fixed so no two neighbouring lanes are hard to tell apart, checked for colour-blind readers), and every lane also says it
  // in words: the crop's name, where, its status, plants and the expected amount. Nothing rests on colour.
  const DAY = 864e5, dt = (iso) => new Date(iso + "T12:00:00");
  const daysTo = (iso, now) => Math.round((dt(iso) - now) / DAY);
  const inDays = (n) => (n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`);
  const mshort = (d) => d.toLocaleDateString(LOC(), { month: "short" });
  const kgText = (kg) => (kg >= 1000 ? `${+(kg / 1000).toFixed(1)} t` : `${kg} kg`);
  const CROPC = { Cucumber: "#0aac23", Fig: "#338ced", Tomato: "#eb6263", Aubergine: "#9887ef", "Bell pepper": "#d28e05", "Rhodes grass": "#00a888", "Date palms": "#e76624" };
  const GROUPS = [["Greenhouses", (c) => /^Greenhouse/.test(c.where), ["Cucumber", "Fig", "Tomato"]],
    ["Open field", (c) => c.where === "Open field", ["Tomato", "Aubergine", "Bell pepper"]],
    ["Palms and fodder", () => true, ["Rhodes grass", "Date palms"]]];
  // a crop grown in more than one go (cucumbers: two short crops a season) has cycles; the rest have one
  const cyc = (c) => c.cycles || (c.harvest ? [{ planted: c.planted, harvest: c.harvest, kg: c.kg }] : []);
  const cropKg = (c) => cyc(c).reduce((a, y) => a + (y.kg || 0), 0);
  // where a crop is in its season: [words, tone]
  function cropStatus(c, now) {
      if (c.cuts) { const n = c.cuts.find((d) => daysTo(d, now) >= 0); return n ? ["Next cut " + dshort(n), ""] : ["Cutting done", ""]; }
      const cs = cyc(c), on = cs.find((y) => daysTo(y.harvest[0], now) <= 0 && daysTo(y.harvest[1], now) >= 0);
      if (on) return ["Picking until " + dshort(on.harvest[1]), "ok"];
      const up = cs.find((y) => daysTo(y.harvest[0], now) > 0);
      if (!up) return ["Harvest done", ""];
      if (c.pollination && daysTo(c.pollination[0], now) > 0) return ["Pollination from " + mshort(dt(c.pollination[0])), ""];
      const a = daysTo(up.harvest[0], now);
      return a <= 60 ? [a <= 0 ? "First pick today" : a === 1 ? "First pick tomorrow" : "First pick " + dshort(up.harvest[0]), "gold"] : ["Harvest from " + mshort(dt(up.harvest[0])), ""];
  }
  function renderSeason(P) {
    const S = P.season, box = $("#season"); if (!S?.crops?.length) { box.hidden = true; return; }
    box.hidden = false; $("#sea-chip").hidden = !P.example;
    const now = new Date(); now.setHours(12, 0, 0, 0);
    const t0 = new Date(now.getFullYear(), now.getMonth() - 3, 1), t1 = new Date(t0.getFullYear() + 1, t0.getMonth(), 1);   // a year, from three months back
    const X = (iso) => Math.max(0, Math.min(100, ((dt(iso) - t0) / (t1 - t0)) * 100)), today = ((now - t0) / (t1 - t0)) * 100;
    const seg = (cls, a, b, tip) => { const i = el("i", cls); i.style.insetInlineStart = X(a) + "%"; i.style.width = Math.max(0.8, X(b) - X(a)) + "%";
      i.dataset.tip = tip; i.dataset.tipB = dshort(a) + " – " + dshort(b); return i; };
    const status = (c) => cropStatus(c, now);
    const next = (c) => { if (c.cuts) return 999; const cs = cyc(c);
      if (cs.some((y) => daysTo(y.harvest[0], now) <= 0 && daysTo(y.harvest[1], now) >= 0)) return -1;
      const up = cs.map((y) => daysTo(y.harvest[0], now)).filter((d) => d > 0); return up.length ? Math.min(...up) : 2000; };
    const lane = (c) => {
      const li = el("li", "sea-row"), col = CROPC[c.crop] || "#c9b98f", nm = el("div", "sea-n"), st = status(c), kg = cropKg(c);
      li.style.setProperty("--c", col);
      const t = el("p", "sea-name"); t.append(el("i", "sea-dot"), el("b", "", c.crop));
      const gn = /^Greenhouse (\w+)/.exec(c.where || ""); if (gn) t.append(el("span", "sea-w", "House " + gn[1]));
      nm.append(t, el("p", "sea-st " + st[1], st[0]));
      const tr = el("div", "sea-t");
      if (c.cuts) c.cuts.forEach((d) => { const X0 = X(d); if (X0 <= 0 || X0 >= 100) return; const i = el("i", "cut"); i.style.insetInlineStart = X0 + "%"; i.dataset.tip = "Cut"; i.dataset.tipB = dshort(d); tr.append(i); });
      else {
        if (c.pollination) tr.append(seg("pol", c.pollination[0], c.pollination[1], "Pollination"));
        cyc(c).forEach((y) => { if (y.planted && y.harvest[0] > y.planted) tr.append(seg("grow", y.planted, y.harvest[0], "Growing"));
          tr.append(seg("pick", y.harvest[0], y.harvest[1], "Harvest")); });
      }
      const tl = el("b", "today"); tl.style.insetInlineStart = today + "%"; tr.append(tl);
      const nCuts = c.cuts ? c.cuts.filter((d) => X(d) > 0 && X(d) < 100).length : 0;
      const num = el("div", "sea-k"); num.append(el("b", "", kg ? kgText(kg) : c.cuts ? String(nCuts) : "–")); if (c.cuts) num.append(el("small", "", "cuts a year"));
      if (c.plants) num.append(el("small", "", c.crop === "Date palms" ? `${c.plants} producing` : c.crop === "Fig" ? `${c.plants} trees` : `${c.plants} plants`));
      // one sentence for a screen reader, in place of the marks
      const cs = cyc(c), say = [c.crop, c.where, c.plants ? (c.crop === "Date palms" ? `${c.plants} producing` : `${c.plants} plants`) : "", st[0]];
      if (c.cuts) say.push("Cuts this year: " + nCuts);
      cs.forEach((y) => { if (y.planted && dt(y.planted) > new Date(now - 400 * DAY)) say.push("Planted " + dshort(y.planted)); say.push("Harvest " + dshort(y.harvest[0]) + " – " + dshort(y.harvest[1])); });
      if (kg) say.push("About " + kgText(kg));
      li.setAttribute("aria-label", say.filter(Boolean).join(". ")); tr.setAttribute("aria-hidden", "true");
      li.append(nm, tr, num); return li; };
    const rows = [], left = S.crops.slice();
    GROUPS.forEach(([g, test, order]) => {
      const here = left.filter(test).sort((p, q) => ((order.indexOf(p.crop) + 1 || 99) - (order.indexOf(q.crop) + 1 || 99)) || (p.where < q.where ? -1 : 1));
      here.forEach((c) => left.splice(left.indexOf(c), 1)); if (!here.length) return;
      const h = el("li", "sea-g"); h.append(el("span", "", g)); if (g === "Greenhouses") h.append(el("small", "", here.length === 1 ? "1 house" : `${here.length} houses`));
      rows.push(h, ...here.map(lane)); });
    // the month axis, under the lanes: a tick each month, a name every third, and today's label
    const ax = el("li", "sea-ax"); ax.setAttribute("aria-hidden", "true"); const at = el("div", "sea-axt");
    for (let m = 0; m <= 12; m++) { const d = new Date(t0.getFullYear(), t0.getMonth() + m, 1), x = ((d - t0) / (t1 - t0)) * 100, t = el("span", m % 3 ? "tk" : "tk lb"); t.style.insetInlineStart = x + "%";
      if (!(m % 3) && m < 12) t.textContent = mshort(d); at.append(t); }
    ax.append(el("span"), at, el("span"));
    $("#sea-rows").replaceChildren(...rows, ax);
    $("#sea-rows").setAttribute("aria-label", "Each crop's season, from " + mshort(t0) + " " + t0.getFullYear() + " for a year");
    // three numbers at the top
    const crops = S.crops.slice().sort((p, q) => next(p) - next(q));
    const picking = S.crops.filter((c) => !c.cuts && next(c) === -1), up = crops.find((c) => !c.cuts && next(c) >= 0 && next(c) < 2000);
    const kg = S.crops.reduce((a, c) => a + cropKg(c), 0);
    const stat = (k, v, sub) => { const d = el("div", "sea-s"); d.append(el("span", "", k), el("b", "", v));
      if (Array.isArray(sub)) { const sm = el("small", "list"); sub.forEach((t) => sm.append(el("span", "", t))); d.append(sm); } else if (sub) d.append(el("small", "", sub)); return d; };
    $("#sea-stats").replaceChildren(stat("Harvesting now", picking.length === 1 ? "1 crop" : `${picking.length} crops`, picking.map((c) => c.crop).filter((v, i, a) => a.indexOf(v) === i)),
      up ? stat("Next harvest", up.crop, inDays(next(up))) : stat("Next harvest", "–"), stat("Expected this season", `${+(kg / 1000).toFixed(1)} t`, "All crops, owner's estimate"));
    // the jobs ahead, with first picks mixed in
    const jobs = (S.jobs || []).map(([d, t]) => [d, t]).concat(S.crops.flatMap((c) => cyc(c).filter((y) => daysTo(y.harvest[0], now) > 0).map((y) => [y.harvest[0], "First pick: " + c.crop])));
    $("#sea-jobs").replaceChildren(...jobs.filter(([d]) => daysTo(d, now) >= 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 6).map(([d, t]) => {
      const li = el("li"), w = el("time", "", dshort(d)); w.dateTime = d; li.append(w, el("span", "", t), el("span", "in", inDays(daysTo(d, now)))); return li; }));
    $("#sea-rec").replaceChildren(...(S.records || []).flatMap(([k, d]) => [el("dt", "", k), el("dd", "", dshort(d))]));
    $("#sea-note").textContent = P.example ? "Example season. Planting dates and expected harvests are entered with the owner when the farm joins, and kept up as the season goes." : "Entered with you; tell Jamal when something changes.";
  }
  async function loadFarm() {
    farm = await api("farm");
    const [adv, al] = await Promise.all([api("advice?lang=" + LANG).catch(() => ({ advice: [] })), api("alerts?lang=" + LANG).catch(() => ({ coming: [], sent: [] }))]);
    const advice = (adv.advice || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));   // newest first
    if (farmMode === "sat") farmBackdrop().catch((e) => console.error("backdrop", e)); else { bdPanel(); dashIsle(); }
    const ha = farm.fields.reduce((a, f) => a + (f.ha || 0), 0), weak = farm.fields.filter((f) => f.weak).length;
    const how = { drip: "Drip", bubbler: "Bubblers", flood: "Flood", basin: "Basin" }[farm.method] || "Drip";
    $("#fname").textContent = farm.farm === "demo" ? "Demo farm" : "Farm " + farm.farm;
    $("#fsub").textContent = `${how} watering · ${farm.fields.length} fields · ${ha.toFixed(1)} ha`;
    const rs = farm.readings, last = rs[rs.length - 1];
    $("#ov-note").textContent = last ? "Updated " + dshort(last.date) : "";
    renderSeason(farm.profile || {});

    // the four tiles: salt, valve time, the weather ahead, the fields
    const now = advice[0], mins = now ? minutesIn(now) : farm.usual_minutes, usual = farm.usual_minutes || mins;
    const extra = usual && mins > usual ? Math.round((mins / usual - 1) * 100) : 0;
    const next = (al.coming || [])[0];
    const days = next ? Math.round((new Date(next.day + "T12:00:00") - new Date()) / 864e5) : 0;
    const ok = farm.fields.length - weak, pct = farm.fields.length ? Math.round((ok / farm.fields.length) * 100) : 0;
    $("#tiles").replaceChildren(
      tile("Water salt", last ? (last.ec > 2.7 ? ["Above 2.7", "warn"] : ["Safe", "ok"]) : null, last ? last.ec.toFixed(1) : "–", UNIT[farm.meter_unit] || "dS/m", sparkArea(rs.map((r) => r.ec), 2.7), "tsalt"),
      tile("Valve time", [extra ? `+${extra}%` : "Usual", extra ? "" : "ok"], mins ?? "–", "min", lollipops(advice.slice(0, 8).reverse().map(minutesIn), usual), "valve"),
      next ? tile("Weather ahead", [days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`, next.kind === "rain" ? "" : "warn"], KNAME[next.kind] || "Warning", null, el("p", "tile-t", firstLine(next.text) || dshort(next.day)), "weather")
           : tile("Weather ahead", ["Calm", "ok"], "No warnings", null, el("p", "tile-t", "We will tell you and your workers if anything is coming."), "weather"),
      tile("Fields looking normal", weak ? [`${weak} to check`, "warn"] : ["All well", "ok"], null, null, gauge(pct, `${ok} of ${farm.fields.length} fields`), "gauge"));

    // this week's advice, as a short order with the last six weeks beside it
    const card = $("#adv-card");
    if (now) {
      const segs = el("div", "segs"), wk = advice.slice(0, 6).reverse();
      wk.forEach((a) => { const i = el("i", ["LEACH", "STRESS_SALT", "HEAT_UP"].includes(a.code) ? "x" : a.code === "STRESS_CHECK" ? "c" : "s"); i.dataset.tip = HEAD[a.code] || a.code; i.dataset.tipB = "Week of " + dshort(a.date); segs.append(i); });
      const key = el("div", "seg-key"); [["s-gold", "Extra water"], ["s-sage", "Usual"], ["s-rust", "Check a field"]].forEach(([c, t]) => { const k = el("span"); k.append(el("i", "sw " + c), t); key.append(k); });
      const top = el("div", "adv-top"); top.append(el("p", "eyebrow", "This week's advice · " + dshort(now.date)), infoBtn("advice"));
      const more = wk.filter((a) => ["LEACH", "STRESS_SALT", "HEAT_UP"].includes(a.code)).length;
      const row = el("div", "adv-row"); row.append(el("span", "", "Last " + wk.length + " weeks"), el("span", "", more ? `${more} with extra water` : "Usual watering"));
      const btn = el("button", "adv-btn", "Read it word for word"); btn.type = "button"; btn.onclick = () => go("advice");
      card.replaceChildren(top, el("h3", "", HEAD[now.code] || "This week's advice"),
        el("p", "ph-note", `${mins} minutes a valve${extra ? ` instead of ${usual}` : ""}. Sent to your ${farm.people.workers} worker${farm.people.workers === 1 ? "" : "s"} in their own language.`), row, segs, key, btn);
    } else card.replaceChildren(el("p", "eyebrow", "This week's advice"), el("h3", "", "Your first advice is on its way"), el("p", "ph-note", "It follows your workers' first water reading."));

    // latest messages: Jamal's advice and the weather warnings, newest first
    const jamal = () => { const a = el("span", "av"); const im = el("img"); im.src = "hello.webp"; im.alt = ""; a.append(im); return a; };
    const rows = [];
    advice.slice(0, 2).forEach((a) => rows.push({ av: jamal(), who: a.worker ? "Jamal · to Worker " + a.worker : "Jamal · advice", when: dshort(a.date), text: firstLine(a.text) }));
    (al.coming || []).slice(0, 2).forEach((w) => rows.push({ av: el("span", "av w", "W"), who: "Weather · " + (KNAME[w.kind] || w.kind), when: dshort(w.day), text: firstLine(w.text) || "A warning for your farm." }));
    rows.sort((a, b) => (a.av.classList.contains("w") ? -1 : 0) - (b.av.classList.contains("w") ? -1 : 0));
    $("#msgs").replaceChildren(...(rows.length ? rows.slice(0, 4).map((r) => { const li = el("li"), m = el("div", "msg"), b = el("b", "", r.who);
      b.append(el("time", "", r.when)); m.append(b, el("p", "", r.text)); li.append(r.av, m); return li; }) : [el("li", "ph-note", "Messages to your farm will appear here.")]));

    drawDonut(ha); drawBars(rs); lastRs = rs; $("#v-farm").classList.remove("sk-wait");
    if (isleWhere === "dash" && !isleBusy) requestAnimationFrame(() => isle?.frame(farmOpen(), 500, "slide"));   // the panels are filled: the open space may have changed
    drawLand().catch((e) => console.error("land", e));
  }
  // ---- the land from space: the farm's fields in the public satellite record (site/dash: series/<k>.json, analytics.json) ----
  const YRAMP = [[0, "#f4ead2"], [0.25, "#d8cf8a"], [0.5, "#86b65a"], [0.75, "#2f8a4d"], [1, "#0c5a3a"]];
  const lerpC = (stops, v) => {
    if (v == null) return "rgba(255,255,255,.06)";
    let i = 1; while (i < stops.length - 1 && v > stops[i][0]) i++;
    const [a, ca] = stops[i - 1], [b, cb] = stops[i], t = Math.max(0, Math.min(1, (v - a) / (b - a))), h = (c, k) => parseInt(c.slice(1 + 2 * k, 3 + 2 * k), 16);
    return "rgb(" + [0, 1, 2].map((k) => Math.round(h(ca, k) + (h(cb, k) - h(ca, k)) * t)).join(",") + ")";
  };
  let landAN = null;
  async function drawLand() {
    const fs = farm.fields.filter((f) => f.area && f.yr), sec = $(".land");
    if (!fs.length) { sec.hidden = true; return; }
    landAN = landAN || await fetch(PUB.dash + "analytics.json", { cache: "force-cache" }).then((r) => r.json());
    const years = landAN.years.map((y) => y.y), dates = landAN.dates;
    const packs = {};
    await Promise.all([...new Set(fs.map((f) => f.k))].map((k) => fetch(PUB.dash + `series/${k}.json`, { cache: "force-cache" }).then((r) => r.json()).then((j) => Object.assign(packs, j)).catch(() => {})));
    const tot = fs.reduce((t, f) => t + (f.ha || 0), 0);
    // one line for the whole farm: each year's green, weighted by field size
    const farmYr = years.map((_, i) => { let s = 0, w = 0; fs.forEach((f) => { const v = f.yr[i]; if (v != null) { s += v * (f.ha || 1); w += f.ha || 1; } }); return w ? s / w : null; });
    const best = farmYr.reduce((b, v, i) => (v != null && (b < 0 || v > farmYr[b]) ? i : b), -1), last = farmYr.length - 1;
    $("#land-sum").textContent = best >= 0 && farmYr[last] != null
      ? (best === last ? `Your land is as green as it has been since ${years[0]}.` : `Your land was greenest in ${years[best]}. In ${years[last]} it was at ${Math.round((farmYr[last] / farmYr[best]) * 100)}% of that.`) : "";

    // green through the seasons: every clear picture since 2017, one faint line per field, the farm in gold.
    // The y axis is NDVI with two marks that give it meaning: bare sand (0.10, the floor the satellite map uses) and the
    // band where half of Liwa's planted areas sit (0.14 to 0.26: the middle half of all 7,204 series' medians, site/dash/series).
    const SAND = 0.10, LIWA = [0.14, 0.26];
    const svg = $("#land-ts"); svg.replaceChildren();
    // as wide and tall as the panel draws it, so the chart fills it at any size without stretching
    const sb = svg.getBoundingClientRect(), W = Math.max(300, Math.round(sb.width) || 360), H = Math.max(120, Math.round(sb.height) || 150);
    const L = 30, R = 6, T = 18, Bm = 18, t0 = Date.parse(dates[0]), t1 = Date.parse(dates[dates.length - 1]);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const X = (iso) => L + ((Date.parse(iso) - t0) / (t1 - t0)) * (W - L - R);
    const series = fs.map((f) => { const p = packs[f.area]; return p ? p.d.map((di, j) => [dates[di], p.v[j] / 1000]) : []; });
    const all = series.flat().map((x) => x[1]); if (!all.length) { sec.hidden = true; return; }
    const step = 0.1, lo = Math.min(Math.floor((Math.min(...all, SAND) - .01) / .05) * .05, SAND - .02), hi = Math.ceil((Math.max(...all) + .01) / .05) * .05;
    const Y = (v) => H - Bm - ((v - lo) / (hi - lo)) * (H - Bm - T);
    // the band where most of Liwa sits, and the sand line
    svg.append(svgEl("rect", { x: L, width: W - L - R, y: Y(LIWA[1]), height: Y(LIWA[0]) - Y(LIWA[1]), fill: "rgba(163,181,142,.10)" }));
    svg.append(svgEl("line", { x1: L, x2: W - R, y1: Y(SAND), y2: Y(SAND), stroke: "#C9A97A", "stroke-opacity": .7, "stroke-dasharray": "3 3" }));
    // the y axis: solid hairlines at each tenth, numbers on the left, the meaning above them
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
      const yy = Y(v); svg.append(svgEl("line", { x1: L, x2: W - R, y1: yy, y2: yy, stroke: "rgba(255,255,255,.07)" }));
      const t = svgEl("text", { x: L - 6, y: yy + 3, "text-anchor": "end", class: "ax" }); t.textContent = v.toFixed(1); svg.append(t);
    }
    const yt = svgEl("text", { x: 0, y: 10, class: "ax-t" }); yt.textContent = "↑ Greener (NDVI)"; svg.append(yt);
    years.forEach((y) => { const x = X(y + "-01-01"); if (x < L || x > W - R) return;
      svg.append(svgEl("line", { x1: x, x2: x, y1: T, y2: H - Bm, stroke: "rgba(255,255,255,.05)" }));
      const t = svgEl("text", { x: x + 2, y: H - 5, class: "ax" }); t.textContent = "'" + String(y).slice(2); svg.append(t); });
    series.forEach((sr, i) => { if (sr.length < 2) return;
      svg.append(svgEl("path", { d: sr.map(([d, v], j) => (j ? "L" : "M") + X(d).toFixed(1) + " " + Y(v).toFixed(1)).join(" "), fill: "none", stroke: FIELD_COL[i % FIELD_COL.length], "stroke-opacity": .3, "stroke-width": .9 })); });
    // the farm: a running mean of the fields' pictures, size-weighted
    const pts = series.flatMap((sr, i) => sr.map(([d, v]) => [Date.parse(d), v, fs[i].ha || 1])).sort((a, b) => a[0] - b[0]);
    const win = 75 * 864e5, smooth = [];
    for (let i = 0; i < pts.length; i += 3) { const c = pts[i][0]; let s = 0, w = 0; for (const [t, v, k] of pts) if (Math.abs(t - c) <= win) { s += v * k; w += k; } smooth.push([c, s / w]); }
    const Xt = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R), d = smooth.map(([t, v], j) => (j ? "L" : "M") + Xt(t).toFixed(1) + " " + Y(v).toFixed(1)).join(" ");
    svg.append(svgEl("path", { d: d + ` L${Xt(smooth[smooth.length - 1][0])} ${H - Bm} L${Xt(smooth[0][0])} ${H - Bm} Z`, fill: grad(svg, "#ECD7A0", "#ECD7A0", .18, 0) }),
      svgEl("path", { d, fill: "none", stroke: "#ECD7A0", "stroke-width": 2, "stroke-linejoin": "round" }));
    // the newest value, labelled at the end of the gold line
    const [tl, vl] = smooth[smooth.length - 1];
    svg.append(svgEl("circle", { cx: Xt(tl), cy: Y(vl), r: 3.5, fill: "#ECD7A0", stroke: "#18231A", "stroke-width": 2 }));
    const lt = svgEl("text", { x: Xt(tl) - 6, y: Y(vl) - 8, "text-anchor": "end", class: "ax-v" }); lt.textContent = vl.toFixed(2); svg.append(lt);
    svg.setAttribute("aria-label", `How green your farm has been since ${years[0]}: now ${vl.toFixed(2)} NDVI, between ${Math.min(...smooth.map((p) => p[1])).toFixed(2)} and ${Math.max(...smooth.map((p) => p[1])).toFixed(2)} over the years. Half of Liwa's planted areas sit between 0.14 and 0.26.`);
    // touch or point anywhere: a hairline finds the nearest date and shows the farm's value there
    const cross = svgEl("line", { y1: T, y2: H - Bm, stroke: "rgba(243,239,227,.55)", "stroke-width": 1, visibility: "hidden" }), dot = svgEl("circle", { r: 4, fill: "#ECD7A0", stroke: "#18231A", "stroke-width": 2, visibility: "hidden" });
    const hit = svgEl("rect", { x: L, y: 0, width: W - L - R, height: H, fill: "transparent", style: "cursor: crosshair; touch-action: pan-y" });
    svg.append(cross, dot, hit);
    const at = (e) => {
      const r = svg.getBoundingClientRect(), sx = ((e.clientX - r.left) / r.width) * W, t = t0 + ((sx - L) / (W - L - R)) * (t1 - t0);
      let k = 0; for (let j = 1; j < smooth.length; j++) if (Math.abs(smooth[j][0] - t) < Math.abs(smooth[k][0] - t)) k = j;
      const [tk, vk] = smooth[k], px = Xt(tk), py = Y(vk);
      cross.setAttribute("x1", px); cross.setAttribute("x2", px); dot.setAttribute("cx", px); dot.setAttribute("cy", py);
      cross.setAttribute("visibility", "visible"); dot.setAttribute("visibility", "visible");
      const where = vk >= LIWA[1] ? "greener than most of Liwa" : vk >= LIWA[0] ? "like most of Liwa" : "less green than most of Liwa";
      showTip(r.left + (px / W) * r.width, r.top + (py / H) * r.height, `${vk.toFixed(2)} · ${new Date(tk).toLocaleDateString(LOC(), { month: "short", year: "numeric" })}`, "Whole farm: " + where);
    };
    const off = () => { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); hideTip(); };
    hit.addEventListener("pointermove", at); hit.addEventListener("pointerdown", at); hit.addEventListener("pointerleave", off);

    drawMonths(series, fs, dates);

    // year by year: each field against its own best year
    const grid = $("#land-yr"); grid.style.setProperty("--n", years.length);
    const head = [el("span", "")].concat(years.map((y) => el("span", "yh", "'" + String(y).slice(2))));
    const rows = fs.flatMap((f, i) => [el("span", "yl", "Field " + f.field)].concat(f.yr.map((v, j) => { const c = el("i"); c.style.background = lerpC(YRAMP, v); if (v == null) c.className = "none"; c.dataset.tip = `Field ${f.field}, ${years[j]}`; c.dataset.tipB = v == null ? "No clear picture" : Math.round(v * 100) + "% of its best year"; return c; })));
    grid.replaceChildren(...head, ...rows);

    // the numbers the public map colours by
    const sg = (v, dgt, u) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(dgt) + u);
    const trow = (cells, tag = "td") => { const r = el("tr"); cells.forEach((c) => { const x = el(tag); x.append(c); r.append(x); }); return r; };
    $("#land-t").replaceChildren(trow([el("span", "sr", "Field"), "Trend / yr", "Risk 12 mo", "Thirsty?"], "th"),
      ...fs.map((f) => trow(["Field " + f.field, sg(f.trend, 1, "%"), f.risk == null ? "–" : Math.round(f.risk * 100) + "%", f.hot == null ? "–" : sg(f.hot, 1, " °C")])));
    sec.classList.remove("sk-wait");
  }
  // ---- this year, month by month: the farm's green each month against the same month in every earlier year ----
  // Farm value for a month = each field's median picture that month, averaged by field size. "Usual" = the median of the
  // earlier years' values for that month; the bar behind it spans their lowest to highest.
  // month names in the chosen language
  const monthName = (m, form) => new Date(2026, m, 15).toLocaleDateString(LOC(), { month: form });
  const FULLMON = new Proxy([], { get: (_, k) => (k === "length" ? 12 : /^\d+$/.test(k) ? monthName(+k, "long") : undefined) });
  const MON = new Proxy([], { get: (_, k) => (k === "length" ? 12 : k === "map" ? (f) => Array.from({ length: 12 }, (_, m) => f(monthName(m, "short"), m)) : /^\d+$/.test(k) ? monthName(+k, "short") : undefined) });
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
  function drawMonths(series, fs, dates) {
    const svg = $("#land-mo"); if (!svg) return; svg.replaceChildren();
    const lastIso = dates[dates.length - 1], Y0 = +lastIso.slice(0, 4), lastM = +lastIso.slice(5, 7) - 1;
    const farmMonth = {};          // "2024-07" -> size-weighted farm value
    const per = series.map((sr) => { const m = {}; sr.forEach(([d, v]) => { (m[d.slice(0, 7)] ||= []).push(v); }); return Object.fromEntries(Object.entries(m).map(([k, a]) => [k, median(a)])); });
    new Set(per.flatMap(Object.keys)).forEach((k) => { let s = 0, w = 0; per.forEach((m, i) => { if (m[k] != null) { s += m[k] * (fs[i].ha || 1); w += fs[i].ha || 1; } }); if (w) farmMonth[k] = s / w; });
    const rows = MON.map((name, m) => {
      const mm = String(m + 1).padStart(2, "0"), past = Object.entries(farmMonth).filter(([k]) => k.endsWith("-" + mm) && +k.slice(0, 4) < Y0).map(([, v]) => v);
      return { name, m, now: farmMonth[Y0 + "-" + mm] ?? null, usual: median(past), lo: past.length ? Math.min(...past) : null, hi: past.length ? Math.max(...past) : null, n: past.length };
    });
    const all = rows.flatMap((r) => [r.now, r.lo, r.hi]).filter((v) => v != null); if (!all.length) { svg.closest(".land-a").querySelectorAll("#land-mo, #mo-sum").forEach((n) => (n.hidden = true)); return; }
    const sb = svg.getBoundingClientRect(), W = Math.max(300, Math.round(sb.width) || 360), H = Math.max(120, Math.round(sb.height) || 150);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const L = 30, R = 6, T = 18, Bm = 18, lo = Math.floor((Math.min(...all) - .01) / .05) * .05, hi = Math.ceil((Math.max(...all) + .01) / .05) * .05;
    const Y = (v) => H - Bm - ((v - lo) / (hi - lo)) * (H - Bm - T), col = (W - L - R) / 12, cx = (m) => L + col * m + col / 2;
    const stepT = hi - lo > .25 ? .1 : .05;
    for (let v = Math.ceil(lo / stepT - 1e-9) * stepT; v <= hi + 1e-9; v += stepT) {
      svg.append(svgEl("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "rgba(255,255,255,.07)" }));
      const t = svgEl("text", { x: L - 6, y: Y(v) + 3, "text-anchor": "end", class: "ax" }); t.textContent = v.toFixed(stepT < .1 ? 2 : 1); svg.append(t);
    }
    const yt = svgEl("text", { x: 0, y: 10, class: "ax-t" }); yt.textContent = "↑ Greener (NDVI)"; svg.append(yt);
    const bw = Math.min(14, col * .5);
    rows.forEach((r) => {
      const x = cx(r.m), future = r.m > lastM;
      if (r.lo != null) svg.append(svgEl("rect", { x: x - bw / 2, y: Y(r.hi), width: bw, height: Math.max(2, Y(r.lo) - Y(r.hi)), rx: Math.min(4, bw / 2), fill: "rgba(163,181,142,.22)" }));
      if (r.usual != null) svg.append(svgEl("line", { x1: x - bw / 2 - 3, x2: x + bw / 2 + 3, y1: Y(r.usual), y2: Y(r.usual), stroke: "rgba(243,239,227,.75)", "stroke-width": 1.5, "stroke-linecap": "round" }));
      if (r.now != null) svg.append(svgEl("circle", { cx: x, cy: Y(r.now), r: 4.5, fill: "#ECD7A0", stroke: "#18231A", "stroke-width": 2 }));
      const t = svgEl("text", { x, y: H - 5, "text-anchor": "middle", class: "ax" + (future ? " ax-f" : "") }); t.textContent = LANG === "ar" ? String(r.m + 1) : r.name.slice(0, col < 26 ? 1 : 3); svg.append(t);
      const h = svgEl("rect", { x: x - col / 2, y: 0, width: col, height: H - Bm, fill: "transparent" });
      const diff = r.now != null && r.usual ? Math.round((r.now / r.usual - 1) * 100) : null;
      h.dataset.tip = r.now != null ? `${r.name} ${Y0}: ${r.now.toFixed(2)}` : `${r.name} ${Y0}: ${future ? "still to come" : "no clear picture"}`;
      h.dataset.tipB = r.usual == null ? "No earlier years to compare" : (diff == null ? "" : (diff === 0 ? "Same as usual · " : `${diff > 0 ? "+" : "−"}${Math.abs(diff)}% against usual · `)) + `usual ${r.usual.toFixed(2)}, range ${r.lo.toFixed(2)}–${r.hi.toFixed(2)}`;
      svg.append(h);
    });
    // one sentence that says what the chart shows
    const cmp = rows.filter((r) => r.now != null && r.usual != null), up = cmp.filter((r) => r.now >= r.usual);
    const worst = cmp.slice().sort((a, b) => a.now / a.usual - b.now / b.usual)[0];
    $("#mo-yr").textContent = String(Y0);
    $("#mo-sum").textContent = !cmp.length ? "" : up.length === cmp.length ? `In ${Y0} your farm was as green as usual or greener in every month so far.`
      : (up.length * 2 >= cmp.length ? `In ${Y0} your farm was as green as usual or greener in ${up.length} of ${cmp.length} months with clear pictures.`
        : `In ${Y0} your farm was less green than usual in ${cmp.length - up.length} of ${cmp.length} months with clear pictures.`)
        + (worst.now >= worst.usual ? "" : ` Furthest below usual: ${FULLMON[worst.m]}, ${Math.round((1 - worst.now / worst.usual) * 100)}% less green.`);
    svg.setAttribute("aria-label", `${Y0} month by month: ${cmp.map((r) => `${r.name} ${r.now.toFixed(2)} against usual ${r.usual.toFixed(2)}`).join("; ")}.`);
  }
  const FIELD_COL = ["#ECD7A0", "#A3B58E", "#C9B98A", "#6F8A5B", "#E0A47C", "#8FA39A"];
  function drawDonut(total) {
    const svg = $("#donut"); svg.replaceChildren(); const C = 2 * Math.PI * 46; let off = 0;
    svg.append(svgEl("circle", { cx: 60, cy: 60, r: 46, fill: "none", stroke: "rgba(255,255,255,.07)", "stroke-width": 12 }));
    farm.fields.forEach((f, i) => { const len = total ? (C * (f.ha || 0)) / total : 0;
      svg.append(svgEl("circle", { cx: 60, cy: 60, r: 46, fill: "none", stroke: FIELD_COL[i % FIELD_COL.length], "stroke-width": 12, "stroke-dasharray": `${Math.max(0, len - 2.5)} ${C}`, "stroke-dashoffset": -off, transform: "rotate(-90 60 60)" }));
      off += len; });
    const t = svgEl("text", { x: 60, y: 62, "text-anchor": "middle", style: "font: 400 26px var(--serif)" }); t.textContent = total.toFixed(1);
    const u = svgEl("text", { x: 60, y: 78, "text-anchor": "middle", fill: "rgba(243,239,227,.6)", style: "font: 600 8px var(--sans); letter-spacing: .14em" }); u.textContent = "HECTARES";
    svg.append(t, u);
    $("#legend").replaceChildren(...farm.fields.map((f, i) => { const li = el("li", f.weak ? "weak" : ""), d = el("i"); d.style.background = FIELD_COL[i % FIELD_COL.length];
      li.append(d, el("span", "", "Field " + f.field), el("b", "", (f.ha || 0).toFixed(1) + " ha")); return li; }));
  }
  let lastRs = null, rsT = 0;
  addEventListener("resize", () => { clearTimeout(rsT); rsT = setTimeout(() => { if (lastRs && !$("#v-farm").hidden) drawBars(lastRs); }, 200); });   // redrawn at its new size
  function drawBars(rs) {
    const svg = $("#bars"); svg.replaceChildren();
    if (rs.length < 2) { $("#clabel").textContent = "Your workers' readings will appear here as they send them."; return; }
    // drawn at the size it is shown (no stretching, so the numbers and the label keep their shape)
    const bb = svg.getBoundingClientRect(), W = Math.round(bb.width) || 440, H = Math.round(bb.height) || 170;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const v = rs.slice(-12), L = 30, B = 20, top = 22, hi = Math.ceil(Math.max(...v.map((r) => r.ec), 3) + .5);
    const y = (e) => H - B - (e / hi) * (H - B - top), step = (W - L) / v.length, bw = Math.min(22, step * .52);
    const gold = grad(svg, "#F1DDA6", "#B8934A"), ivory = grad(svg, "#F3EFE3", "#F3EFE3", .78, .22), hits = [];
    for (let k = 0; k <= hi; k += hi > 6 ? 2 : 1) { const l = svgEl("text", { x: 0, y: y(k) + 3 }); l.textContent = k; svg.append(l); }
    const ut = svgEl("text", { x: 0, y: 9, class: "ax-t" }); ut.textContent = "↑ Saltier (dS/m)"; svg.append(ut);
    v.forEach((r, i) => { const cx = L + step * i + step / 2, lastOne = i === v.length - 1;
      svg.append(svgEl("rect", { x: cx - bw / 2, y: top, width: bw, height: H - B - top, rx: bw / 2, fill: "rgba(255,255,255,.05)" }));
      const bar = svgEl("rect", { x: cx - bw / 2, y: y(r.ec), width: bw, height: H - B - y(r.ec), rx: bw / 2, fill: lastOne ? gold : ivory });
      if (!still) { bar.style.transformOrigin = `${cx}px ${H - B}px`; bar.style.animation = `grow .9s ${i * 45}ms cubic-bezier(.22,1,.36,1) both`; }
      svg.append(bar);
      if (i % 3 === 0 || lastOne) { const t = svgEl("text", { x: cx, y: H - 4, "text-anchor": "middle" }); t.textContent = dshort(r.date); svg.append(t); }
      if (lastOne) { const t = svgEl("text", { x: cx, y: y(r.ec) - 6, "text-anchor": "middle", class: "ax-v" }); t.textContent = r.ec.toFixed(1); svg.append(t); }
      // the whole column is the target, not only the painted bar
      const h = svgEl("rect", { x: cx - step / 2, y: 0, width: step, height: H - B, fill: "transparent" });
      h.dataset.tip = r.ec.toFixed(1) + " dS/m · " + dshort(r.date); h.dataset.tipB = r.ec < 2.7 ? "Below 2.7: safe for the harvest" : "Above 2.7: extra water advised";
      hits.push(h); });
    svg.append(svgEl("line", { x1: L, x2: W, y1: y(2.7), y2: y(2.7), stroke: "#A3B58E", "stroke-dasharray": "4 4", "stroke-width": 1.2 }));
    // the safe level marked on the axis itself, a small sage pill reading 2.7 where the dashed line starts: nothing sits over the bars
    const pg = svgEl("g", {}); pg.append(svgEl("rect", { x: 0, y: y(2.7) - 8, width: 26, height: 16, rx: 8, fill: "#24321F", stroke: "#A3B58E", "stroke-width": 1 }));
    const pt = svgEl("text", { x: 13, y: y(2.7) + 3.5, "text-anchor": "middle", fill: "#D6E3C4", style: "font: 700 9.5px var(--sans)" }); pt.textContent = "2.7"; pg.append(pt); svg.append(pg);
    svg.append(...hits);
    svg.setAttribute("aria-label", `Water salt, last ${v.length} readings: newest ${v[v.length - 1].ec.toFixed(1)} dS/m on ${dshort(v[v.length - 1].date)}, lowest ${Math.min(...v.map((r) => r.ec)).toFixed(1)}, highest ${Math.max(...v.map((r) => r.ec)).toFixed(1)}. Safe level 2.7.`);
    svg.querySelectorAll("text").forEach((t) => { if (t !== pt && t.getAttribute("x") === "0" && Math.abs(+t.getAttribute("y") - 3 - y(2.7)) < 9) t.remove(); });   // the axis number under the pill
    $("#salt-chip").textContent = `Last ${v.length} readings`;
    $("#clabel").textContent = "From your workers' meter readings. Green dashed line: the safe level, 2.7. Below it, salt does not reduce the date harvest.";
  }
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));

  // ---------- the ledger and the weather ----------
  const item = (meta, text, tag) => {
    const d = el("article", "item"), m = el("div", "meta");
    if (tag) m.append(el("span", "tag " + tag, KIND[tag] || tag));
    m.append(meta); d.append(m); if (text) d.append(el("p", "", text)); return d;
  };
  // the advice ledger: every message with the worker who got it ("Worker 2 · reads Urdu"), and chips to see one worker at a time
  const LANGS = { en: "English", ar: "Arabic", hi: "Hindi", ur: "Urdu", bn: "Bengali", ml: "Malayalam", ta: "Tamil", ne: "Nepali", pa: "Punjabi", te: "Telugu", tl: "Filipino" };
  let advWho = 0;
  // the advice ledger, newest first, by month. Each entry leads with what was advised (the headline and the valve time),
  // then who got it; the message itself sits below, word for word, as the worker received it. The dot on the line says
  // what kind of week it was, in the same colours as the dashboard: gold extra water, green usual, orange a field to check.
  const KIND_OF = (code) => (["LEACH", "STRESS_SALT", "HEAT_UP"].includes(code) ? "x" : ["STRESS_CHECK", "DRAIN", "REFER"].includes(code) ? "c" : "s");
  const KIND_NAME = { x: "Extra water", s: "Usual watering", c: "Check a field" };
  async function loadAdvice() {
    const { advice } = await api("advice?lang=" + LANG);
    const box = $("#advice"), bar = $("#adv-who"), sum = $("#adv-sum");
    if (!advice.length) { bar.replaceChildren(); sum.replaceChildren(); return box.replaceChildren(emptyWith("reminder", "No advice yet. It will appear here as soon as one of your workers sends a reading.")); }
    const list = advice.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const people = [...new Map(list.filter((a) => a.worker).map((a) => [a.worker, a.reads])).entries()].sort((a, b) => a[0] - b[0]);
    const chip = (n, label, count) => {
      const b = el("button", "who-chip"); b.type = "button"; b.setAttribute("aria-pressed", String(advWho === n));
      b.append(n ? el("i", "who-av", String(n)) : "", el("span", "", label), el("small", "", String(count)));
      b.onclick = () => { advWho = n; draw(); }; return b;
    };
    const draw = () => {
      const shown = list.filter((a) => !advWho || a.worker === advWho);
      bar.replaceChildren(chip(0, "All workers", list.length), ...people.map(([n]) => chip(n, "Worker " + n, list.filter((a) => a.worker === n).length)));
      // the summary: how many messages, and what kind of weeks they were
      const k = { x: 0, s: 0, c: 0 }; shown.forEach((a) => k[KIND_OF(a.code)]++);
      const oldest = shown[shown.length - 1];
      sum.replaceChildren(el("b", "", `${shown.length} message${shown.length === 1 ? "" : "s"}`), el("span", "", oldest ? `since ${dshort(oldest.date)}` : ""));
      const bars = el("div", "adv-mix"); ["x", "s", "c"].forEach((c) => { if (!k[c]) return; const i = el("i", "k-" + c); i.style.flexGrow = k[c]; bars.append(i); });
      const keys = el("ul", "adv-keys"); ["x", "s", "c"].forEach((c) => { const li = el("li"); li.append(el("i", "sw k-" + c), el("span", "", KIND_NAME[c]), el("b", "", String(k[c]))); keys.append(li); });
      sum.append(bars, keys);
      // the entries, under a heading for each month
      const out = []; let month = "";
      shown.forEach((a) => {
        const m = new Date(a.date + "T12:00:00").toLocaleDateString(LOC(), { month: "long", year: "numeric" });
        if (m !== month) { month = m; out.push(el("h3", "lg-month", m)); }
        const kind = KIND_OF(a.code), d = el("article", "lg-i k-" + kind), head = el("div", "lg-head");
        const mins = /(\d+)\s*minutes per valve/.exec(a.text || ""), usual = farm?.usual_minutes;
        head.append(el("h4", "", HEAD[a.code] || "Advice"), el("time", "", dshort(a.date)));
        const meta = el("div", "lg-meta");
        if (mins) { const extra = usual && +mins[1] > usual ? Math.round((+mins[1] / usual - 1) * 100) : 0; meta.append(el("span", "lg-chip strong", `${mins[1]} min a valve${extra ? ` · +${extra}%` : ""}`)); }
        const to = el("span", "lg-chip"); to.append(el("i", "who-av", a.worker ? String(a.worker) : "·"), a.worker ? `Worker ${a.worker}` : a.to === "owner" ? "You" : "A worker");
        if (a.reads) to.append(el("small", "", " · reads " + (LANGS[a.reads] || a.reads.toUpperCase())));
        meta.append(to);
        const q = el("blockquote", "lg-msg"); q.append(el("span", "lg-msg-h", "The message, as sent"), el("p", "", a.text));
        d.setAttribute("aria-label", `${dshort(a.date)}: ${HEAD[a.code] || "Advice"}, ${KIND_NAME[kind]}`);
        d.append(head, meta, q); out.push(d);
      });
      box.replaceChildren(...out);
    };
    draw();
  }
  // weather: what is coming as a large card (how many days away, the full warning); what was sent as a short timeline,
  // one line each, the full message a tap away
  async function loadAlerts() {
    const a = await api("alerts?lang=" + LANG);
    const day = (d) => new Date(d + "T12:00:00").toLocaleDateString(LOC(), { weekday: "short", day: "numeric", month: "short" });
    const away = (d) => { const n = Math.round((new Date(d + "T12:00:00") - new Date(new Date().toISOString().slice(0, 10) + "T12:00:00")) / 864e5);
      return n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`; };
    $("#coming").replaceChildren(...(a.coming.length ? a.coming.map((x) => {
      const c = el("article", "coming-card"), top = el("div", "cc-top");
      top.append(el("span", "tag " + x.kind, KIND[x.kind] || x.kind), el("span", "cc-away", away(x.day)));
      c.append(top, el("h3", "", day(x.day)), x.text ? el("p", "", x.text) : "");
      return c;
    }) : [el("div", "coming-card calm", "")]));
    if (!a.coming.length) $("#coming .calm").append(stk("allclear"), el("h3", "", "Clear skies ahead"), el("p", "", "Nothing dangerous in the forecast for your farm."));
    $("#sent").replaceChildren(...(a.sent.length ? a.sent.map((x) => {
      const d = el("details", "tl-i"), s = el("summary");
      const meta = el("div", "tl-meta"); meta.append(el("span", "tag " + x.kind, KIND[x.kind] || x.kind), el("span", "", `For ${day(x.day)}`));
      s.append(meta, el("p", "tl-line", (x.text || "").split("\n")[0]), el("small", "", `Sent ${dshort(x.sent)} to ${x.people} ${x.people === 1 ? "person" : "people"}`));
      d.append(s, x.text ? el("p", "tl-full", x.text.split("\n").slice(1).join("\n")) : "");
      return d;
    }) : [el("p", "empty", "No warnings sent yet.")]));
  }

  // ---------- Jamal: the same bot as WhatsApp, for this farm ----------
  const log = $("#log");
  const say = (cls, text) => { const d = el("div", "m " + cls, text); log.append(d); log.scrollTop = log.scrollHeight; return d; };
  async function send(body, shown) {
    log.querySelectorAll(".acts button").forEach((b) => (b.disabled = true));
    if (shown) say("me", shown);
    const dots = el("div", "m bot typing"); dots.append(el("i"), el("i"), el("i")); log.append(dots); log.scrollTop = log.scrollHeight;
    let replies = [];
    try { ({ replies } = await api("chat", { ...body, lang: LANG })); } finally { dots.remove(); }
    for (const m of replies) {
      if (m.type === "sticker") { const i = el("img", "stk"); i.src = m.src; i.alt = ""; log.append(i); continue; }
      if (m.type === "audio") { const au = el("audio"); au.controls = true; au.src = m.src; log.append(au); continue; }
      const said = say("bot", m.body); said.lang = LANG; said.dir = "auto";   // the bot answers in the app's language
      const items = m.buttons || m.rows;
      if (items) {
        const acts = el("div", "acts");
        for (const [id, title] of items) { const b = el("button", "", title); b.type = "button"; b.onclick = () => send({ kind: "button", id, text: title }, title).catch(() => {}); acts.append(b); }
        log.append(acts);
      }
    }
    log.scrollTop = log.scrollHeight;
  }
  let chatOpened = false;
  async function openChat() { if (!chatOpened) { chatOpened = true; await send({ kind: "text", text: "hi" }, null); } }
  // a new language starts the chat again, in that language
  document.addEventListener("langchange", () => { if (!chatOpened) return; chatOpened = false; log.replaceChildren(); if (location.hash === "#chat") openChat().catch(() => {}); });
  $("#cf").onsubmit = (e) => { e.preventDefault(); const t = $("#ct"); const v = t.value.trim(); if (v) { t.value = ""; send({ kind: "text", text: v }, v).catch(() => {}); } };

  // Installed on a phone or computer (opened from its icon): the sign-in form shows straight away, and after signing in the app
  // opens on the farm's dashboard (the manifest starts it at #farm). The website's demo build asks for the demo sign-in at each
  // launch, so it can be shown; a reload in the same window stays signed in. In a browser tab, the invitation and the map dive stay.
  if (INSTALLED && !location.hash) history.replaceState(null, "", "#farm");
  let signedHere = false; try { signedHere = sessionStorage.getItem(SESSION) === "1"; } catch (_) { /* fine */ }
  if (DEMO && INSTALLED && !signedHere) api("logout", {}).catch(() => {}).then(toLogin);
  else api("me").then(enter, toLogin);
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register(U("sw.js"), { scope: APP.pathname }).catch(() => {});
    // hand the worker the files this opening already loaded (on the very first opening they bypassed it), once the page has settled
    navigator.serviceWorker.ready.then((reg) => setTimeout(() => {
      const urls = performance.getEntriesByType("resource").map((r) => r.name.split("#")[0]).filter((u) => u.startsWith(location.origin) && !u.includes("/api/"));
      reg.active?.postMessage({ type: "keep", urls: [...new Set([location.href.split("#")[0], ...urls])] });
    }, 6000)).catch(() => {});
  }
})();
