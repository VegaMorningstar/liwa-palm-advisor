/* Liwa owner app: login, then four views of the owner's own farm. All data comes from /owner/api (session cookie). */
(() => {
  const $ = (s) => document.querySelector(s);
  const api = async (path, body) => {
    const r = await fetch("/owner/api/" + path, body === undefined ? { credentials: "same-origin" }
      : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Owner": "1" }, body: JSON.stringify(body) });
    if (r.status === 401) { show(false); throw new Error("login"); }
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const views = ["farm", "advice", "alerts", "chat"];
  const KIND = { heat: "Heat", animals: "Heat for animals", rain: "Rain", locust: "Locusts", pest: "Pest check" };
  const UNIT = { ds_m: "dS/m", us_cm: "µS/cm", ppm: "ppm" };

  function show(loggedIn) {
    $("#login").hidden = loggedIn; $("#tabs").hidden = !loggedIn; $("#out").hidden = !loggedIn;
    views.forEach((v) => { $("#v-" + v).hidden = true; });
    if (loggedIn) go("farm");
  }
  function go(v) {
    views.forEach((x) => { $("#v-" + x).hidden = x !== v; });
    document.querySelectorAll("#tabs button").forEach((b) => b.toggleAttribute("aria-current", b.dataset.v === v) || b.setAttribute("aria-current", b.dataset.v === v ? "page" : "false"));
    ({ farm: loadFarm, advice: loadAdvice, alerts: loadAlerts, chat: openChat })[v]().catch(() => {});
  }

  async function loadFarm() {
    const f = await api("farm");
    $("#fname").textContent = f.farm === "demo" ? "Demo farm" : "Farm " + f.farm;
    const last = f.readings[f.readings.length - 1];
    $("#kpis").replaceChildren(...[[last ? last.ec.toFixed(1) : "–", "last salt reading (dS/m)"], [f.usual_minutes ?? "–", "usual minutes a valve"],
      [f.people.workers, "workers using the bot"]].map(([b, s]) => { const k = el("div", "kpi"); k.append(el("b", "", b), el("span", "", s)); return k; }));
    drawChart(f.readings);
    $("#fields").replaceChildren(...f.fields.map((x) => el("li", x.weak ? "weak" : "", "Field " + x.field + (x.weak ? " ⚠️" : " ✓"))));
    const how = { drip: "Drip", bubbler: "Bubblers", flood: "Flood", basin: "Basin" }[f.method] || "Drip";
    $("#sub").textContent = how + " watering · meter in " + (UNIT[f.meter_unit] || "dS/m");
  }
  function drawChart(rs) {
    const svg = $("#chart"), NS = "http://www.w3.org/2000/svg"; svg.replaceChildren();
    if (rs.length < 2) { $("#clabel").textContent = "Readings will show here once your workers send them."; return; }
    const v = rs.map((r) => r.ec), lo = Math.min(...v, 2.7) - .4, hi = Math.max(...v) + .4, W = 320, H = 140, P = 8;
    const x = (i) => P + (i * (W - 2 * P)) / (rs.length - 1), y = (e) => H - P - ((e - lo) / (hi - lo)) * (H - 2 * P);
    const ok = document.createElementNS(NS, "line");               // 2.7 dS/m: below it, salt does not cut the date harvest (FAO 29)
    Object.entries({ x1: P, x2: W - P, y1: y(2.7), y2: y(2.7), stroke: "#3E7D4A", "stroke-dasharray": "4 4" }).forEach(([k, a]) => ok.setAttribute(k, a)); svg.append(ok);
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", v.map((e, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(e).toFixed(1)).join(" "));
    Object.entries({ fill: "none", stroke: "#1F6F6A", "stroke-width": 3, "stroke-linejoin": "round", "stroke-linecap": "round" }).forEach(([k, a]) => path.setAttribute(k, a)); svg.append(path);
    const lab = (tx, X, Y, anchor) => { const t = document.createElementNS(NS, "text"); t.textContent = tx; t.setAttribute("x", X); t.setAttribute("y", Y); t.setAttribute("text-anchor", anchor); svg.append(t); };
    lab(v[v.length - 1].toFixed(1), W - P, Math.max(12, y(v[v.length - 1]) - 8), "end");
    lab("2.7", P, y(2.7) - 5, "start");
    $("#clabel").textContent = `${rs[0].date} to ${rs[rs.length - 1].date}. Dashed line: 2.7 dS/m, below which salt does not reduce the date harvest.`;
  }
  async function loadAdvice() {
    const { advice } = await api("advice");
    $("#advice").replaceChildren(...(advice.length ? advice.map((a) => {
      const d = el("div", "item"); d.append(el("div", "meta", `${a.date} · week ${a.week.split("-W")[1]} · sent to a ${a.to}`), el("p", "", a.text)); return d;
    }) : [el("p", "muted", "No advice yet. It shows here as soon as a worker sends a reading.")]));
  }
  async function loadAlerts() {
    const a = await api("alerts");
    const row = (x, meta) => { const d = el("div", "item"), m = el("div", "meta", meta); m.append(el("span", "tag " + x.kind, KIND[x.kind] || x.kind)); d.append(m, el("p", "", x.text)); return d; };
    $("#coming").replaceChildren(...(a.coming.length ? a.coming.map((x) => row(x, x.day)) : [el("p", "muted", "Nothing dangerous in the forecast.")]));
    $("#sent").replaceChildren(...(a.sent.length ? a.sent.map((x) => row(x, `${x.sent} · to ${x.people} ${x.people === 1 ? "person" : "people"}`)) : [el("p", "muted", "No warnings sent yet.")]));
  }

  // chat: the same bot as WhatsApp, for this farm
  const log = $("#log");
  const say = (cls, text) => { const d = el("div", "m " + cls, text); log.append(d); log.scrollTop = log.scrollHeight; };
  async function send(body, shown) {
    log.querySelectorAll(".acts button").forEach((b) => (b.disabled = true));
    say("me", shown);
    const { replies } = await api("chat", body);
    for (const m of replies) {
      if (m.type === "sticker") { const i = el("img", "stk"); i.src = m.src; i.alt = ""; log.append(i); continue; }
      if (m.type === "audio") { const au = el("audio"); au.controls = true; au.src = m.src; log.append(au); continue; }
      say("bot", m.body);
      const items = m.buttons || m.rows;
      if (items) {
        const acts = el("div", "acts");
        for (const [id, title] of items) { const b = el("button", "", title); b.type = "button"; b.onclick = () => send({ kind: "button", id, text: title }, title); acts.append(b); }
        log.append(acts);
      }
    }
    log.scrollTop = log.scrollHeight;
  }
  let opened = false;
  async function openChat() { if (!opened) { opened = true; await send({ kind: "text", text: "hi" }, "hi"); } }
  $("#cf").onsubmit = (e) => { e.preventDefault(); const t = $("#ct"); if (t.value.trim()) { send({ kind: "text", text: t.value.trim() }, t.value.trim()).catch(() => {}); t.value = ""; } };

  $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) go(b.dataset.v); });
  $("#lf").onsubmit = async (e) => {
    e.preventDefault(); $("#lerr").textContent = "";
    try { await api("login", { login: $("#ln").value, password: $("#pw").value }); $("#pw").value = ""; show(true); }
    catch { $("#lerr").textContent = "Login failed. Check the name and password."; }
  };
  $("#out").onclick = async () => { await api("logout", {}).catch(() => {}); opened = false; log.replaceChildren(); show(false); };
  api("me").then(() => show(true), () => {});
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/owner/sw.js", { scope: "/owner/" }).catch(() => {});
})();
