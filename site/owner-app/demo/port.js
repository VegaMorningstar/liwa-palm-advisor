/* The bot's browser copy, for the owner app's server-free demo. Written by scripts/build_owner_demo.py from
   site/assets/app.js (between the bot-port marks): do not edit here. */
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xd66, 0xbe6, 0xc66];
const digit = (ch) => { const c = ch.charCodeAt(0), z = ZEROS.find((b) => c >= b && c <= b + 9); return z === undefined ? null : String(c - z); };
export function create(S, J, opts = {}) {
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
  return makeBot(opts);
}
