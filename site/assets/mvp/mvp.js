/* MVP & Proof: the film, the bot with ready-made tests in every language, and the live dashboard inside the page.
   The bot is the one of the Use page and the game (app.js, LiwaPhone): nothing it says is written here. */
// The film: pressing play swaps the still picture for YouTube's player. Without JavaScript the link opens YouTube.
{
  const a = document.querySelector(".dv-play");
  // the arrow above the carpet starts it too. "Watch the film" opens YouTube when the film is already in view beside it; where the film is stacked below, it plays here
  const go = [a, document.querySelector(".dv-call"), ...document.querySelectorAll("[data-film]")].filter(Boolean);
  if (a) go.forEach((el) => el.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (el.matches("[data-film]") && matchMedia("(min-width: 1000px)").matches) return;
    const frame = document.querySelector(".dv-frame"), box = frame.getBoundingClientRect();
    e.preventDefault();
    if (box.top < 0 || box.bottom > innerHeight) frame.scrollIntoView({ block: "center" });
    if (!a.isConnected) return;
    const f = document.createElement("iframe");
    f.src = `https://www.youtube-nocookie.com/embed/${a.dataset.video}?autoplay=1&rel=0`;
    f.title = a.dataset.title; f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin";
    a.replaceWith(f); f.focus({ preventScroll: true }); document.querySelector(".dv-call")?.remove();
  }));
}

// The bot: pick a language and a test. Each test starts a fresh chat, so a judge always sees it from the beginning.
{
  const root = document.getElementById("mvp-bot"), ST = JSON.parse(document.getElementById("strings").textContent);
  const $ = (q) => root.querySelector(q), $$ = (q) => [...root.querySelectorAll(q)], btns = [...$$("[data-l]"), ...$$("[data-run]")];
  let lang = ST.lang, test = "advice", api = null, texts = null, busy = false, last = [];
  const o = { chat: $(".chat"), quick: $(".quick"), form: $("form"), input: $("form input"), joined: { lang, unit: "ds_m" }, onReply: (bot, out) => { last = out; } };
  const fill = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => (v[k] == null ? m : v[k]));
  async function ready() {
    if (api) return;
    await window.LiwaPhone.load(); texts = (await fetch(ST.base + "assets/bot/bot.json").then((r) => r.json())).bot; api = window.LiwaPhone.mount(o);
  }
  async function run(which) {
    if (busy) return;
    busy = true; test = which; btns.forEach((b) => { b.disabled = true; });
    $$("[data-run]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.run === which))); $$("[data-l]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.l === lang)));
    try {
      await ready();
      o.joined = which === "join" ? null : { lang, unit: "ds_m" }; api.start();
      const T = texts[lang];
      if (which === "advice") {
        await api.send({ text: "6.2" }, "6.2");
        const yes = last.flatMap((m) => m.buttons || []).find(([id]) => id === "r_yes"); if (yes) await api.send({ id: "r_yes" }, yes[1]);
      } else if (which === "weather") { api.push(api.bot.alert()[1]); if (T.w_heat) api.push({ type: "text", body: fill(T.w_heat, { day: "18/7", v: 48 }) }, null); o.chat.scrollTop = 0; }
      else if (which === "sat") { api.push(api.bot.alert()[0]); o.chat.scrollTop = 0; }
      else { await api.send({ text: "Hi" }, "Hi"); }
    } catch (e) { console.warn("mvp bot:", e); }
    busy = false; btns.forEach((b) => { b.disabled = false; });
  }
  $$("[data-run]").forEach((b) => b.addEventListener("click", () => run(b.dataset.run)));
  $$("[data-l]").forEach((b) => b.addEventListener("click", () => { lang = b.dataset.l; run(test); }));
  new IntersectionObserver((es, io) => { if (es[0].isIntersecting) { io.disconnect(); run("advice"); } }, { threshold: 0.25 }).observe(root);
}

// The dashboard opens inside the page when asked (a map this size should not load for everybody). On a phone it gets the whole screen: its own page.
{
  const box = document.getElementById("mvp-dash"), a = box && box.querySelector("a");
  if (a) a.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || innerWidth < 800) return;
    e.preventDefault();
    const f = document.createElement("iframe"); f.src = box.dataset.src; f.title = box.dataset.title; f.allow = "geolocation; clipboard-write; fullscreen"; a.replaceWith(f); f.focus();
  });
}

// The opening scene fills what is left of the screen under the menu (one or two rows, plus the translation note).
{
  const h = document.querySelector(".mvp-hero"), fit = () => h.style.setProperty("--hero-top", `${Math.round(h.getBoundingClientRect().top + scrollY)}px`);
  if (h) { fit(); addEventListener("resize", fit); addEventListener("load", fit); document.fonts?.ready.then(fit); }
}

// The seven parts tick themselves off once they have been on screen for a moment, so a judge can see what is left. Nothing is stored.
{
  const list = document.getElementById("stops"), line = document.getElementById("mvp-seen"), links = list ? [...list.querySelectorAll("[data-stop]")] : [], seen = new Set(), wait = new Map();
  const mark = (id) => {
    if (seen.has(id)) return; seen.add(id);
    const a = links.find((x) => x.dataset.stop === id); a.classList.add("seen"); a.querySelector("b").textContent = "✓";
    const r = document.querySelector(`.mvp-rail [data-stop="${id}"]`); if (r) { r.classList.add("seen"); r.querySelector("b").textContent = "✓"; }   // the vertical trail too
    line.textContent = list.dataset.seen.replace("{n}", seen.size).replace("{m}", links.length);
  };
  const what = new Map(links.map((a) => [{ game: document.getElementById("ms-app"), onboard: document.getElementById("dd"), bot: document.getElementById("mvp-bot"), video: document.querySelector(".dv-frame") }[a.dataset.stop] || document.getElementById(a.dataset.stop), a.dataset.stop]));
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const id = what.get(e.target); clearTimeout(wait.get(id));
    if (e.isIntersecting) wait.set(id, setTimeout(() => { mark(id); io.unobserve(e.target); }, 1500));
  }), { rootMargin: "-35% 0px -35% 0px" });
  what.forEach((id, n) => n && io.observe(n));
}

// Wide screens: the vertical trail in the left margin (mvp.css) shows once the opening's trail has scrolled away, and hides again above it.
{
  const trail = document.querySelector(".mh-trail"), rail = document.querySelector(".mvp-rail");
  if (trail && rail) new IntersectionObserver(([e]) => document.documentElement.classList.toggle("rail-on", !e.isIntersecting && e.boundingClientRect.top < 0)).observe(trail);
}
