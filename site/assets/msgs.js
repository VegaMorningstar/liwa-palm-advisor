/* Every message the bot sends (Use page, "Every message the bot sends").
   The data is the real bot's output, one file per bot language: assets/bot/msgs-<lang>.json, written by scripts/site/bot_messages.py.
   The language buttons change only this section: the weekly advice rungs get their real message, and every conversation is drawn as a chat. */
const S = JSON.parse(document.getElementById("strings").textContent), T = S.bm;
const root = document.getElementById("advice");
if (root && T && S.bot) init();

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
// WhatsApp's own formatting: *bold*. Built as text nodes, never as HTML.
function rich(text) {
  const f = document.createDocumentFragment();
  String(text).split(/(\*[^*\n]+\*)/).forEach((part) => {
    if (/^\*[^*\n]+\*$/.test(part)) f.append(el("b", "", part.slice(1, -1))); else if (part) f.append(document.createTextNode(part));
  });
  return f;
}

function init() {
  const langs = Object.keys(S.bot), bar = root.querySelector(".bm-langs"), groupsBox = document.getElementById("bm-groups"), count = document.getElementById("bm-count");
  const cache = {}, open = new Set();
  let cur = langs.includes(S.lang) ? S.lang : "en";
  try { const saved = sessionStorage.getItem("bm-lang"); if (langs.includes(saved)) cur = saved; } catch (_) { /* private mode */ }

  langs.forEach((l) => {
    const b = el("button", "bm-l", S.bot[l].lang_name); b.type = "button"; b.lang = l; b.dataset.l = l;
    if (["ar", "ur", "ps"].includes(l)) b.dir = "rtl";
    b.addEventListener("click", () => show(l, true));
    bar.append(b);
  });

  function bubble(m, data) {
    const row = el("div", "bm-row " + (m.who === "bot" ? "bm-in" : "bm-out"));
    const b = el("div", "bm-b");
    if (m.who === "you") {
      if (m.tap) { b.append(el("span", "bm-tapw", T.tap + " "), el("span", "bm-tap", m.tap)); }
      else if (m.media) b.append(el("span", "bm-media", T[m.media === "photo" ? "photo" : m.media === "voice" ? "voice" : "other"]));
      else { b.dir = "auto"; b.textContent = m.text; }
      row.append(b);
      return row;
    }
    const body = el("div", "bm-txt"); body.append(rich(m.body)); body.lang = data.lang; body.dir = data.dir; b.append(body);
    if (m.list) {
      const ul = el("ul", "bm-list"); ul.lang = data.lang; ul.dir = data.dir; ul.setAttribute("aria-label", T.list);
      m.list.forEach((r) => ul.append(el("li", "", r))); b.append(ul);
    }
    if (m.buttons) {
      const q = el("div", "bm-btns"); q.lang = data.lang; q.dir = data.dir;
      m.buttons.forEach((t) => q.append(el("span", "bm-btn", t))); b.append(q);
    }
    if (m.voice) b.append(el("p", "bm-voice", T.listen));
    row.append(b);
    return row;
  }
  const chat = (msgs, data) => { const c = el("div", "bm-chat"); msgs.forEach((m) => c.append(bubble(m, data))); return c; };

  function draw(data) {
    // the weekly advice rungs
    data.weekly.forEach((w) => {
      const slot = root.querySelector(`.bm-wk[data-wk="${w.id}"]`);
      if (!slot) return;
      slot.replaceChildren();
      w.msgs.forEach((m, i) => { slot.append(el("p", "bm-cap", i ? T.wk_why : T.wk_msg), chat([m], data)); });
    });
    // every conversation
    let n = 0, total = 0;
    groupsBox.replaceChildren(...data.groups.map((g, gi) => {
      const [t, p] = T.g[g.id] || [g.id, ""];
      const d = el("details", "bm-g"); d.open = open.has(g.id); d.dataset.g = g.id;
      d.addEventListener("toggle", () => (d.open ? open.add(g.id) : open.delete(g.id)));
      const s = el("summary"), num = el("span", "bm-n", String(gi + 1)), tt = el("span", "bm-gt");
      tt.append(el("b", "", t), el("small", "", p));
      s.append(num, tt); d.append(s);
      const inner = el("div", "bm-paths");
      g.paths.forEach((path, i) => {
        n++; total += path.msgs.filter((m) => m.who === "bot").length;
        const box = el("section", "bm-path" + (i ? "" : " bm-main"));
        if (i === 1) inner.append(el("p", "bm-alt", T.alt));
        const h = el("h4", "", (i ? "" : T.main + ": ") + (T.p[`${g.id}.${path.id}`] || path.id));
        box.append(h, chat(path.msgs, data));
        inner.append(box);
      });
      d.append(inner);
      return d;
    }));
    count.textContent = "· " + T.count.replace("{n}", n).replace("{m}", total);
  }

  function show(l, chosen) {
    cur = l;
    bar.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.l === l)));
    if (chosen) { try { sessionStorage.setItem("bm-lang", l); } catch (_) { /* private mode */ } }
    root.classList.add("bm-busy");
    (cache[l] || (cache[l] = fetch(`${S.base}assets/bot/msgs-${l}.json`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))))
      .then((data) => { if (cur === l) draw(data); })
      .catch(() => { delete cache[l]; })
      .finally(() => root.classList.remove("bm-busy"));
  }
  // the messages load when the section comes near, so they never slow the top of the page
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); show(cur, false); } }, { rootMargin: "600px 0px" });
  io.observe(root);
}
