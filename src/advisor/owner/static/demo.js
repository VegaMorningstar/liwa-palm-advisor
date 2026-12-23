/* The owner app with no server: config.js says backend "demo" (the website's copy, site/owner-app/).
   It answers the same questions the server's api/ answers, in the same shapes, so owner.js does not know the difference:
     login / logout / me   the demo login only (demo / demo), remembered on this device
     farm                  the demo farm as the server gave it when the website was built (demo/data.json)
     advice, alerts        the same, in English or Arabic
     boundary              a line drawn round the farm is kept on this device only (nothing is sent anywhere)
     chat                  Jamal: the bot's browser copy (demo/port.js), started as this farm's owner
   Example data only: no real farm, person or phone number. */
const KEY = "liwa-owner-demo";
const reply = (status, body) => new Response(JSON.stringify(body ?? {}), { status, headers: { "Content-Type": "application/json" } });
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: this visit only */ } };

// the area inside a line of [lon, lat] corners, in hectares (flat-earth sum over a few hundred metres: plenty)
function hectares(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  const lat0 = ring.reduce((a, p) => a + p[1], 0) / ring.length, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; s += x1 * kx * y2 * ky - x2 * kx * y1 * ky; }
  return Math.abs(s) / 2 / 10000;
}

export async function start({ U, CFG }) {
  const D = CFG.demo || {};
  const data = await fetch(U(D.data || "demo/data.json"), { cache: "no-cache" }).then((r) => r.json());
  let bot = null, appLang = null;

  async function chat(b) {
    const lang = b.lang === "ar" ? "ar" : "en";
    if (!bot) {
      const [texts, port] = await Promise.all([fetch(U(D.bot)).then((r) => r.json()), import(U(D.port || "demo/port.js"))]);
      const past = (data.farm.readings || []).map((r) => r.ec).slice(-8);
      // the owner of the demo farm: signed up, meter in dS/m, farm alerts on, animals kept, readings so far from the farm's record
      bot = port.create({ bot: texts.bot, botcfg: texts.botcfg }, {},
        { st: { state: "ready", lang, unit: data.farm.meter_unit || "ds_m", alerts: true, animals: !!data.farm.livestock, past, tour: false }, farm: "demo" });
      appLang = lang;
    }
    if (lang !== appLang) { bot.st.lang = lang; appLang = lang; }      // the app's language changed: Jamal follows, as the server's bot does
    const out = bot.reply(b.kind === "button" ? { id: b.id, text: b.text } : { text: b.text || "" });
    return { replies: out.map((m) => (m.type === "sticker" ? { ...m, src: U(D.media || "../assets/bot/") + m.name } : m)) };
  }

  return {
    async fetch(path, body) {
      const [name, query] = path.split("?"), lang = new URLSearchParams(query || "").get("lang") === "ar" ? "ar" : "en", s = load();
      if (name === "login") {
        const ok = String(body?.login || "").trim().toLowerCase() === "demo" && body?.password === "demo";
        if (!ok) return reply(401, { detail: "wrong login" });
        save({ ...s, in: true }); return reply(200, { ok: true });
      }
      if (!s.in) return reply(401, { detail: "login" });
      if (name === "logout") { save({ ...s, in: false }); return reply(200, { ok: true }); }
      if (name === "me") return reply(200, data.me);
      if (name === "farm") return reply(200, { ...data.farm, boundary: s.boundary === undefined ? data.farm.boundary : s.boundary });
      if (name === "advice") return reply(200, data["advice_" + lang]);
      if (name === "alerts") return reply(200, data["alerts_" + lang]);
      if (name === "boundary") {
        if (body === null) { save({ ...s, boundary: null }); return reply(200, {}); }
        const ring = body?.ring, ha = hectares(ring);
        if (!ha) return reply(400, { detail: "Draw at least three corners round your farm." });
        const b = { ring, ha: Math.round(ha * 100) / 100, saved: new Date().toISOString().slice(0, 10), overlap_ha: 0 };
        save({ ...s, boundary: b }); return reply(200, b);
      }
      if (name === "chat") return reply(200, await chat(body || {}));
      return reply(404, { detail: "not in the demo" });
    },
  };
}
