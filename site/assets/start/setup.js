/* Use the bot page: before the chat, the visitor saves the bot's number and opens the chat, on an iPhone or an Android phone.
   The taps follow WhatsApp's own help page (Chats > green plus > New contact > details > Done), with the plus where each phone
   has it: top right on iPhone, bottom right on Android. Nothing is saved anywhere; it is a picture of the real app.
   The page opens on the chat itself (app.js); the setup guide starts from the button under the phone. Strings: ST.setup. */
const ST = JSON.parse(document.getElementById("strings").textContent), S = ST.setup;
const phone = document.querySelector("#try .phone"), screen = phone && phone.querySelector(".ph-screen");
if (phone && S) init();

function init() {
  const NUM = "+1 555 131 0511", NAME = document.querySelector("#try .ph-who b").textContent;
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === "text") n.textContent = v; else if (k === "html") n.innerHTML = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? "" : v); }
    kids.flat().forEach((c) => c != null && n.append(c)); return n;
  };
  const ic = (d, w = 2) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const PLUS = ic("M12 5v14M5 12h14", 2.6), PERSON = ic("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20c1-4 4-6 8-6s7 2 8 6"), ADD = ic("M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 20c1-4 3-6 7-6s6 2 7 6M19 8v6M16 11h6"), BACK = ic("M15 5l-7 7 7 7");
  const LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="11" fill="#25B865"/><path d="M24 11a13 13 0 0 0-11 19.600L11 38l7.600-2A13 13 0 1 0 24 11Z" fill="none" stroke="#fff" stroke-width="3"/><path d="M19 18c0 6 5 11 11 11l2-3-4-2-2 1.500a9 9 0 0 1-3.500-3.500L24 20l-2-4Z" fill="#fff"/></svg>';
  const PALM = '<svg aria-hidden="true"><use href="#palm"/></svg>';
  const os0 = (() => { try { return localStorage.getItem("phone-os"); } catch (_) { return null; } })();
  const st = { os: os0 === "android" || os0 === "iphone" ? os0 : /android/i.test(navigator.userAgent) ? "android" : "iphone", step: 0, name: "", num: "" };
  const STEPS = 6;

  const box = el("div", { class: "su", role: "region", "aria-label": S.title });
  const tip = el("p", { class: "su-tip", role: "status" });
  const osBtns = [["iphone", "iPhone"], ["android", "Android"]].map(([k, t]) => el("button", { type: "button", "data-os": k, "aria-pressed": "false", text: t, lang: "en", onclick: () => setOs(k) }));
  const skip = el("button", { type: "button", class: "su-skip", onclick: () => (st.step < STEPS ? open() : restart()) });
  const head = el("div", { class: "su-head" }, el("div", { class: "su-os", role: "group", "aria-label": S.choose }, el("span", { text: S.choose }), ...osBtns), tip);
  phone.before(head);
  phone.after(skip);
  screen.append(box);

  function setOs(k) {
    st.os = k; phone.dataset.os = k;
    try { localStorage.setItem("phone-os", k); } catch (_) { /* private mode: fine */ }
    osBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.os === k)));
    render();
  }
  const go = (n) => { st.step = n; render(true); };
  const hot = (attrs, ...kids) => el("button", { type: "button", ...attrs, class: "su-hot " + (attrs.class || "") }, ...kids);
  const row = (icon, title, sub, attrs) => (attrs ? hot : el.bind(null, "div"))({ class: "su-row", ...attrs }, el("i", { html: icon }), el("span", {}, el("b", { text: title }), sub ? el("small", { text: sub, dir: "ltr" }) : null));

  // 0 home screen · 1 chats · 2 new chat · 3 new contact · 4 the contact is saved · 5 (the chat)
  const views = [
    () => [el("div", { class: "su-home" }, el("p", { class: "su-clock", "aria-hidden": "true", text: new Date().toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" }) }),
      el("div", { class: "su-apps" }, ...["#e2574c", "#4a86c8", "#f0b03f", "#7d5ba6", "#4ba3a3", "#8b8f98", "#d97b4a"].map((c) => el("i", { "aria-hidden": "true", style: `--c:${c}` })),
        hot({ class: "su-app", onclick: () => go(1) }, el("i", { html: LOGO }), el("span", { text: "WhatsApp", lang: "en" }))))],
    () => { const plus = hot({ class: "su-plus", "aria-label": S.newchat, html: PLUS, onclick: () => go(2) }), ph = [0, 1, 2].map(() => el("div", { class: "su-ghost", "aria-hidden": "true" }));
      return st.os === "iphone" ? [el("div", { class: "su-bar" }, el("span"), plus), el("h4", { class: "su-big", text: S.chats }), ...ph] : [el("div", { class: "su-bar" }, el("b", { class: "su-wa", text: "WhatsApp", lang: "en" })), ...ph, plus]; },
    () => [el("div", { class: "su-bar mid" }, el("b", { text: S.newchat })), row(PERSON, S.newgroup), row(ADD, S.newcontact, null, { onclick: () => go(3) }), el("div", { class: "su-ghost", "aria-hidden": "true" })],
    () => {
      const full = () => st.name && st.num, save = el("button", { type: "button", class: "su-save" + (full() ? " su-hot" : ""), text: st.os === "iphone" ? S.done : S.save, disabled: !full(), onclick: () => go(4) });
      const field = (k, label, v) => el("button", { type: "button", class: "su-field" + (st[k] ? " on" : " su-hot"), onclick: () => { st[k] = v; render(); } }, el("small", { text: label }), el("b", { dir: "auto", text: st[k] || S.tapfill }));
      return [el("div", { class: "su-bar mid" }, st.os === "iphone" ? el("span", { class: "su-cancel", "aria-hidden": "true", text: S.cancel }) : el("span", { html: BACK, "aria-hidden": "true" }), el("b", { text: S.newcontact }), st.os === "iphone" ? save : el("span")),
        field("name", S.f_name, NAME), field("num", S.f_phone, NUM), st.os === "iphone" ? null : save];
    },
    () => [el("div", { class: "su-bar mid" }, el("b", { text: S.newchat })), el("p", { class: "su-ok", text: "✅ " + S.saved }), row(PALM, NAME, NUM, { onclick: open })],
  ];
  function render(focus) {
    if (st.step >= STEPS - 1) return;
    box.hidden = false; box.dataset.step = st.step; phone.classList.add("su-on"); head.classList.remove("su-chat");
    box.replaceChildren(...views[st.step]().filter(Boolean));
    const t = [S.t0, st.os === "iphone" ? S.t1i : S.t1a, S.t2, st.name && st.num ? (st.os === "iphone" ? S.t3i : S.t3a) : S.t3, S.t4][st.step];
    tip.replaceChildren(el("i", { text: `${st.step + 1}/${STEPS}` }), document.createTextNode(" " + t));
    skip.textContent = S.skip;
    if (focus) { const h = box.querySelector(".su-hot"); if (h) h.focus({ preventScroll: true }); }
  }
  let first = true;
  function open() {
    st.step = STEPS; box.hidden = true; phone.classList.remove("su-on");
    tip.replaceChildren(el("i", { text: `${STEPS}/${STEPS}` }), document.createTextNode(" " + S.t5));
    skip.textContent = S.guide || S.again; head.classList.add("su-chat");
    if (!first) { const i = document.getElementById("chat-input"); if (i) i.focus({ preventScroll: true }); }
  }
  function restart() { st.name = st.num = ""; go(0); }
  // once the visitor says Hi, the bot itself explains what to do next
  new MutationObserver(() => { if (st.step === STEPS && document.querySelector("#chat .msg.me")) tip.replaceChildren(document.createTextNode(S.t6)); }).observe(document.getElementById("chat"), { childList: true });
  // the old link "Say Hi" in the page goes straight to the chat
  setOs(st.os);
  // The chat comes first: a judge or a farmer sees the bot at once. The setup guide is one tap away (the button under the phone).
  open(); first = false;
}

// The film: pressing play swaps the still picture for YouTube's player. Without JavaScript the link opens YouTube.
{
  const a = document.querySelector(".dv-play");
  if (a) a.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const f = document.createElement("iframe");
    f.src = `https://www.youtube-nocookie.com/embed/${a.dataset.video}?autoplay=1&rel=0`;
    f.title = a.dataset.title; f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin";
    a.replaceWith(f); f.focus();
  });
}
