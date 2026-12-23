"""Build the static website: a short home page and one page per "door", in four languages.

Reads scripts/site/base.html (head, top bar, footer), scripts/site/pages/<page>.html (each
page's body) and site/i18n/{en,hi,ar,ur}.json, and writes:

  site/index.html, site/<page>/index.html            English
  site/hi/..., site/ar/..., site/ur/...               Hindi, Arabic (RTL), Urdu (RTL, Nastaliq)
  site/search-index.json                              text of every page in every language, for the search box
  site/manifest-{en,hi,ar,ur}.webmanifest             PWA manifests, one per language
  site/sw.js                                          service worker: offline copy of the site

Fails if any language is missing a string that another language has, or if a template uses
a key that does not exist. Run:  python3 scripts/build_site.py
"""
from __future__ import annotations

import hashlib
import html
import json
import os
import re
import sys
from datetime import UTC, datetime, timedelta
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_desc  # noqa: E402  (audio descriptions: transcript + player)
from site_art import art_defs, hero_art, scene_band, orion, mascot, ridge, jamal_moods, jamal_webp, JAMAL_ART  # noqa: E402  (drawings, language-free)

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
sys.path.insert(0, str(ROOT / "src"))


def bot_for_site() -> tuple[dict, dict]:
    """The real bot's messages and word lists, for the website's chat demos (use page).
    Read from the bot itself (src/advisor/i18n, flows.py, fao_constants.yaml) so the demos say exactly what the
    bot says. Its stickers are copied to site/assets/bot/. The demo farm matches join code DEMO1 in demo.db."""
    import shutil
    snap = ROOT / "scripts" / "site" / "bot_snapshot.json"
    try:
        from advisor.bot import flows
        from advisor.constants import C
    except ImportError:
        # GitHub's deploy builds with plain python3 (no PyYAML): use the snapshot the last local build wrote.
        texts, cfg = json.loads(snap.read_text("utf-8"))
        return texts, cfg
    out = SITE / "assets" / "bot"
    out.mkdir(parents=True, exist_ok=True)
    for f in (ROOT / "src/advisor/bot/media").glob("*.webp"):
        if not (out / f.name).exists() or (out / f.name).read_bytes() != f.read_bytes():
            shutil.copyfile(f, out / f.name)
    texts = {}
    for l in flows.LANGS:
        t = dict(flows.strings(l))
        t["intro"] = t["intro"].format(url=flows.site_url(l))
        texts[l] = t
    k, m, d = C()["leaching"], C()["meter"], C()["design_parameters"]
    cfg = {"yes": sorted(flows.YES), "no": sorted(flows.NO), "greet": sorted(flows.GREET), "thanks": sorted(flows.THANKS),
           "commands": {c: sorted(w) for c, w in flows.COMMANDS.items()}, "advice_sticker": flows.ADVICE_STICKER,
           "edges": C()["water_bands"]["edges_ecw_ds_m"], "ece_target": k["surface"]["ece_target_ds_m"],
           "max_ece": k["high_frequency"]["max_ece_ds_m"], "cap": d["leach_extra_cap_pct"], "step": d["leach_rounding_pct"],
           "min": m["plausible_min"], "max": m["plausible_max"], "units": m["units"], "max_digits": m["max_digits"],
           "demo_past": flows.DEMO_PAST, "demo_reading": flows.DEMO_READING, "trend_min": d["trend_min_readings"], "trend_pct": d["trend_change_pct"],
           "farm": {"code": flows.DEMO_CODE, "method": "drip", "usual": 40, "flow_lpm": 8 / 60, "emitters": 4}}
    snap.write_text(json.dumps([texts, cfg], ensure_ascii=False, indent=1) + "\n", "utf-8")
    return texts, cfg
TPL = ROOT / "scripts" / "site"
PUBLIC_URL = "https://vegamorningstar.github.io/liwa-palm-advisor/"

# code, text direction, output folder, name shown in the switcher
LANGS = [
    ("en", "ltr", "", "English"),
    ("ar", "rtl", "ar/", "العربية"),
    ("hi", "ltr", "hi/", "हिन्दी"),
    ("ur", "rtl", "ur/", "اردو"),
]
# page id, folder, nav key (None: not in the top menu)
PAGES = [
    ("home", "", None),
    ("mvp", "mvp/", "mvp"),            # the film, then every part to test: the page given to the judges
    ("use", "use/", "use"),            # first-time setup, weekly steps, try a reading, every reply, owners and privacy
    ("dashboard", "dashboard/", "dashboard"),
    ("partners", "partners/", "partners"),
    ("community", "community/", "community"),  # split from partners on 19 Dec
    ("how", "how/", "how"),            # the maths and science of the advice and the alerts
    ("growth", "growth/", "growth"),   # from registration to a real farm, and what comes next
    ("sources", "sources/", "sources"),  # citations, glossary and build status on one page
    ("signin", "signin/", None),       # 23 Dec: the owners' way into their private farm dashboard, and how to install it (top bar button)
]
# The owner app (the farm dashboard, src/advisor/owner): where the sign-in buttons go. The one switch:
#   {"mode": "demo"}   the website's own server-free copy at owner-app/ (scripts/build_owner_demo.py): the demo farm,
#                      login demo / demo, Jamal as the bot's browser copy. The sign-in page says so.
#   {"mode": "server", "url": "https://<the server>/owner/"}   the real app on the bot's server: owners' own logins and data, the real bot.
OWNER_APP = {"mode": "demo"}


def owner_url(base: str, code: str) -> str:
    """Where a sign-in button goes from a page whose way to the site root is `base`. The app speaks English and Arabic."""
    url = OWNER_APP["url"] if OWNER_APP["mode"] == "server" else base + "owner-app/"
    return url + ("?lang=ar" if code == "ar" else "")
# Pages merged on 15 Dec: the old address sends visitors (and the part of the page they asked for) to the new one.
REDIRECTS = {"worker/": "use/#weekly", "start/": "use/#try", "owner/": "use/#get",
             "proof/": "mvp/#top",         # 19 Dec: its parts moved, see MOVED
             "citations/": "sources/#refs", "glossary/": "sources/#terms", "status/": "sources/#status"}
# Jamal's questions by topic: (index in mc.faq, where the answer leads, the name of that page in nav)
FAQ = [[(6, "mvp/#features", "mvp"), (7, "mvp/", "mvp"), (8, "use/", "use"), (9, "community/#mission", "community")],
       [(1, "how/#science", "how"), (10, "how/#alerts", "how"), (11, "how/#meter", "how"), (5, "use/#advice", "use")],
       [(3, "community/#involved", "community"), (12, "community/#draw", "community"), (13, "dashboard/", "dashboard"), (2, "community/#data", "community")],
       [(4, "how/#behind", "how"), (14, "partners/#impact", "partners"), (15, "sources/", "sources"), (0, "growth/#next", "growth")]]
# Parts of a redirected page that went somewhere else than the page itself.
MOVED = {"proof/": {"journey": "partners/#journey", "j-": "partners/#j-", "rootzone": "partners/#rootzone", "rz": "partners/#rz", "map": "dashboard/", "lm": "dashboard/"}}
# Extra scripts per page (ES modules). app.js runs on every page.
PAGE_SCRIPTS = {
    "home": ["assets/hero/moon.js"],
    "use": ["assets/start/setup.js", "assets/msgs.js"],
    "dashboard": ["assets/dash/watch.js"],
    "signin": ["assets/signin/signin.js"],
    "partners": ["assets/rz/ui.js", "assets/journey/journey.js"],
    "community": ["assets/mission/mission.js", "assets/draw-demo.js"],
    "mvp": ["assets/hero/moon.js", "assets/mvp/mvp.js", "assets/mission/mission.js", "assets/draw-demo.js"],
}
# Extra stylesheets per page (kept out of style.css so other pages do not download them).
# The film of the live bot on MVP & Proof: the YouTube id (the part after v= or youtu.be/). Empty shows a placeholder.
DEMO_VIDEO = "rxCESQ7iYmc"
PAGE_STYLES = {"home": ["assets/hero/home.css"], "signin": ["assets/signin/signin.css"], "use": ["assets/start/start.css"], "dashboard": ["assets/dash/watch.css"], "community": ["assets/mission/mission.css"],
               "growth": ["assets/mvp/mvp.css"],
               "mvp": ["assets/start/start.css", "assets/mission/mission.css", "assets/mvp/mvp.css"]}
OG_LOCALE = {"en": "en_US", "hi": "hi_IN", "ar": "ar_AE", "ur": "ur_PK"}


def flat_keys(obj, prefix=""):
    """Every leaf path in a JSON object, e.g. 'js.loop[0]'."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from flat_keys(v, f"{prefix}.{k}" if prefix else k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from flat_keys(v, f"{prefix}[{i}]")
    else:
        yield prefix


def lookup(data, dotted):
    cur = data
    for part in dotted.split("."):
        if isinstance(cur, list) and part.isdigit():
            cur = cur[int(part)]
        elif isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            raise KeyError(dotted)
    if not isinstance(cur, str):
        raise KeyError(f"{dotted} is not a string")
    return cur


# The words a hurried reader should catch, per text and language. Kept out of the i18n files, so alt texts, audio and search stay plain.
HIGHLIGHT = json.loads((TPL / "highlight.json").read_text("utf-8"))


def highlighted(key: str, text: str, code: str) -> str:
    """Mark the key phrases of one text. Not inside tags or attributes (the caller checks). A phrase that is gone stops the build."""
    marks = HIGHLIGHT.get(key)
    if not marks:
        return text
    for phrase in marks[code]:
        if phrase not in text:
            raise SystemExit(f"highlight.json: {code} {key}: not in the text any more: {phrase}")
        text = text.replace(phrase, f'<strong class="hl">{phrase}</strong>', 1)
    return f"<span>{text}</span>" if key.startswith(("offer.", "hero.")) else text          # these stand in a flex row: keep them one item


MONTHS = {
    "en": ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    "hi": ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
    "ar": ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
    "ur": ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"],
}


def build_date(code: str) -> str:
    """Today's date in Gulf time (UTC+4), written in the page's language."""
    d = (datetime.now(UTC) + timedelta(hours=4)).date()
    return f"{d.day} {MONTHS[code][d.month - 1]} {d.year}"


def write_atomic(path: Path, text: str) -> None:
    """Write via a temporary file and rename, so the local server never serves half a file
    (a half-written sw.js makes the browser's update check fail)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, "utf-8")
    os.replace(tmp, path)


# ---------------- search index ----------------
class Blocks(HTMLParser):
    """Collects the text of every element marked data-s (a search block) in <main>.
    The block's title is its first heading or summary; its link is its id."""

    VOID = {"br", "img", "input", "hr", "meta", "link", "source", "use", "path", "circle", "rect", "area", "col", "wbr"}
    HEAD = {"h1", "h2", "h3", "h4", "summary"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []        # open tags
        self.blocks = []       # [id, title, text parts]
        self.open = []         # indices into stack where a block starts
        self.skip = 0          # inside svg/script/style/template
        self.head = None       # collecting a title

    def handle_starttag(self, tag, attrs):
        if tag in self.VOID:
            return
        a = dict(attrs)
        self.stack.append(tag)
        if tag in ("svg", "script", "style", "template", "noscript") or "data-s-skip" in a:
            self.skip += 1
            self.stack[-1] = (tag, "skip")
        if "data-s" in a and a.get("id"):
            self.blocks.append([a["id"], "", []])
            self.open.append((len(self.stack), len(self.blocks) - 1))
        if tag in self.HEAD and self.open and not self.blocks[self.open[-1][1]][1]:
            self.head = []

    def handle_endtag(self, tag):
        if tag in self.VOID or not self.stack:
            return
        top = self.stack.pop()
        if isinstance(top, tuple):
            self.skip -= 1
            top = top[0]
        if self.head is not None and top in self.HEAD:
            self.blocks[self.open[-1][1]][1] = " ".join("".join(self.head).split())
            self.head = None
        while self.open and self.open[-1][0] > len(self.stack):
            self.open.pop()

    def handle_data(self, data):
        if self.skip or not self.open:
            return
        if self.head is not None:
            self.head.append(data)
        for _, i in self.open:
            self.blocks[i][2].append(data)


def search_entries(page_html: str, lang: str, url: str):
    p = Blocks()
    p.feed(page_html)
    out = []
    for bid, title, parts in p.blocks:
        text = " ".join(" ".join(parts).split())
        if title and text.startswith(title):
            text = text[len(title):].strip()
        out.append({"l": lang, "u": f"{url}#{bid}", "t": title or text[:60], "x": text[:700]})
    return out


def main() -> int:
    data = {code: json.loads((SITE / "i18n" / f"{code}.json").read_text("utf-8")) for code, *_ in LANGS}

    # 1. Every language must have exactly the same strings as English.
    ref = set(flat_keys(data["en"]))
    errors = []
    for code, *_ in LANGS[1:]:
        keys = set(flat_keys(data[code]))
        errors += [f"{code}: missing {k}" for k in sorted(ref - keys)]
        errors += [f"{code}: extra {k}" for k in sorted(keys - ref)]
    if errors:
        print("Translation keys do not match:\n  " + "\n  ".join(errors), file=sys.stderr)
        return 1

    base_tpl = (TPL / "base.html").read_text("utf-8")
    page_tpl = {pid: (TPL / "pages" / f"{pid}.html").read_text("utf-8") for pid, *_ in PAGES}
    parts = {p.stem: p.read_text("utf-8") for p in (TPL / "parts").glob("*.html")}          # pieces that stand on two pages: {{> name}}
    page_tpl = {k: re.sub(r"\{\{> ([\w-]+)\}\}", lambda m: parts[m.group(1)], t) for k, t in page_tpl.items()}
    base_tpl = base_tpl.replace("{{> jamal}}", parts["jamal"])
    v = asset_version()
    chat_all = {code: data[code]["chat"] for code, *_ in LANGS}
    global BOT_TEXTS, BOT_CFG
    BOT_TEXTS, BOT_CFG = bot_for_site()
    wa_all = {code: data[code]["wa"] for code, *_ in LANGS}
    ad_man = audio_desc.manifest()
    # Jamal's mood pictures (scripts/site/art/jamal-<mood>.png) become small files the page swaps in; the main one is in the page
    jd = SITE / "assets" / "jamal"
    jd.mkdir(exist_ok=True)
    for m in jamal_moods():     # only moods listed in the page are used, so an old file left here does no harm
        (jd / f"{m}.webp").write_bytes(jamal_webp(JAMAL_ART / f"jamal-{m}.png"))
    art = {"art_defs": art_defs(), "hero_art": hero_art(), "scene_band": scene_band(), "orion_svg": orion(), "mascot_svg": mascot(), "mascot_svg2": re.sub(r'((?:id="|#))m-', r"\1m2-", mascot()), "ridge": ridge()}
    # Act I number: read from the satellite map data so the home page and the map always agree.
    _m = json.loads((SITE / "maps/liwa/meta.json").read_text(encoding="utf-8"))
    _dm = json.loads((SITE / "dash/meta.json").read_text(encoding="utf-8"))
    _ch = json.loads((SITE / "dash/analytics.json").read_text(encoding="utf-8"))["change"]
    art["act1_n"] = str(int(round(_ch["less_ha"] / 500.0)) * 5)          # hectares -> km2, to the nearest 5
    _an = json.loads((SITE / "dash/analytics.json").read_text(encoding="utf-8"))
    art["st_fields"] = f"{_dm['blocks'] - _dm['status_counts']['unknown']:,}"      # judged fields only, not the ones too thin to judge
    art["st_still"] = str(round(_an["backtest"]["flags_still_weak"] * 100))
    art["st_times"] = f'{_an["backtest"]["watch"]["times_better_than_chance"]:.1f}'
    art["st_heat"] = "90"      # scripts/farmwatch/weather_check.py: 46 C or more at the two inland stations, two days ahead, share of real days caught
    art["act1_more"] = str(int(round(_ch["more_ha"] / 500.0)) * 5)
    art["act1_year"] = _m["now"]["dates"][0][:4]
    art["act1_year0"] = _m["then"]["dates"][0][:4]
    # The strip of sourced numbers on the home page: all read from the dashboard's own data file, never typed in.
    _dm = json.loads((SITE / "dash/meta.json").read_text(encoding="utf-8"))
    art["st_blocks"] = art["st_fields"]; art["st_flag"] = str(_dm["status_counts"]["flag"]); art["st_risk"] = str(_dm["status_counts"]["flag"] + _dm["status_counts"]["watch"]); art["st_date"] = _dm["satellite"]["dates"].split(",")[-1].strip()
    index = []
    written = []

    import importlib.util            # every bot message, played through the real bot, for the Use page (assets/msgs.js)
    spec = importlib.util.spec_from_file_location("bot_messages", ROOT / "scripts" / "site" / "bot_messages.py"); bm = importlib.util.module_from_spec(spec); spec.loader.exec_module(bm)
    if bm.main():
        raise SystemExit("a bot message is missing from the Use page catalogue (scripts/site/bot_messages.py)")
    write_atomic(SITE / "assets/bot/bot.json", json.dumps({"bot": BOT_TEXTS, "botcfg": BOT_CFG}, ensure_ascii=False, separators=(",", ":")))      # the same texts for the mission, fetched when it starts
    for code, direction, lfolder, _ in LANGS:
        d = data[code]
        d["status"]["updated"] = d["status"]["updated"].replace("{date}", build_date(code))
        glossary = [{"id": t["id"], "t": t["t"], "alt": t["alt"], "d": t["d"]} for t in d["gl"]["terms"]]
        gl_list, gl_links = [], []
        for gid, gname in d["gl"]["groups"].items():
            gl_links.append(f'<a href="#gg-{gid}">{gname}</a>')
            items = "\n".join(f'      <div class="g-item" id="g-{t["id"]}" data-s><dt>{t["t"]}</dt><dd>{t["d"]}</dd></div>'
                              for t in sorted(d["gl"]["terms"], key=lambda t: t["t"].lower()) if t["g"] == gid)
            gl_list.append(f'    <h3 class="g-group" id="gg-{gid}">{gname}</h3>\n    <dl class="gloss">\n{items}\n    </dl>')
        gl_list = "\n".join(gl_list)
        gl_jump = f'<nav class="on-page gl-jump" aria-label="{d["pg"]["glossary"]["title"]}">{"".join(gl_links)}</nav>'
        for pid, pfolder, navkey in PAGES:
            depth = (1 if lfolder else 0) + (1 if pfolder else 0)
            base = "../" * depth                      # to the site root
            root = base + lfolder                     # to this language's home page
            here = lfolder + pfolder                  # this page, from the site root

            switch_links = []
            for c2, _, f2, name in LANGS:
                current = ' aria-current="true"' if c2 == code else ""
                switch_links.append(f'<a href="{base}{f2}{pfolder}" lang="{c2}" hreflang="{c2}"{current}>{name}</a>')
            # Two forms of the same links: the full row of four names (wide screens) and, on
            # phones, a small menu showing the current language (CSS shows one or the other).
            cur_name = next(n for c2, _, _, n in LANGS if c2 == code)
            switcher = (f'<nav class="langs" aria-label="{d["ui"]["lang_aria"]}">{"".join(switch_links)}</nav>'
                        f'<details class="lang-menu"><summary><svg aria-hidden="true"><use href="#i-globe"/></svg>'
                        f'<span class="sr-only">{d["ui"]["lang_aria"]}: </span><span lang="{code}">{cur_name}</span></summary>'
                        f'<nav class="lang-menu-list" aria-label="{d["ui"]["lang_aria"]}">{"".join(switch_links)}</nav></details>')

            nav_links = []
            for p2, f2, k2 in PAGES:
                if not k2:
                    continue
                cur = ' aria-current="page"' if p2 == pid else ""
                nav_links.append(f'<a href="{root}{f2}"{cur}>{d["nav"][k2]}</a>')

            title = d["meta"]["title"] if pid == "home" else f'{d["pg"][pid]["title"]} · {d["meta"]["title"]}'
            desc = d["meta"]["desc"] if pid == "home" else re.sub(r"<[^>]+>", "", d["pg"][pid]["answer"])
            crumbs = ""  # no breadcrumbs: the header nav bar already shows where you are
            alternates = "\n".join(
                [f'  <link rel="alternate" hreflang="{c2}" href="{PUBLIC_URL}{f2}{pfolder}">' for c2, _, f2, _ in LANGS]
                + [f'  <link rel="alternate" hreflang="x-default" href="{PUBLIC_URL}{pfolder}">'])
            og_alt = "\n".join(f'  <meta property="og:locale:alternate" content="{OG_LOCALE[c2]}">' for c2, *_ in LANGS if c2 != code)
            page_strings = {"lang": code, "page": pid, "js": d["js"], "chat": chat_all, "wa": wa_all,
                            "gl": glossary, "mc": {str(i): {**d["mc"]["faq"][i], "u": root + u, "p": d["mc"]["go"].replace("{p}", d["nav"][n])} for g in FAQ for i, u, n in g}, "root": root, "base": base, "mcback": d["mc"]["back"], "mcny": {k: d["mc"][k] for k in ("ny_bubble", "ny_msg", "ny_go")}}
            if pid == "dashboard":
                page_strings["fw"] = d["fw"]       # only this page downloads the dashboard strings
                page_strings["si"] = {**{k: d["si"][k] for k in ("cta_k", "cta_h", "cta_p", "cta_go", "cta_app", "cta_this")}, "url": owner_url(base, code)}   # the owner sign-in cards on the map
            if pid == "signin":
                page_strings["si"] = {k: d["si"][k] for k in ("skip_on", "skip_off", "stepof", "play", "pause")}
            if pid in ("community", "mvp"):
                page_strings["ms"] = d["ms"]           # the farmer mission's strings
            if pid == "use":
                page_strings["setup"] = d["setup"]     # saving the number and opening the chat
                page_strings["bm"] = d["bm"]           # the catalogue of every bot message (assets/msgs.js)
                page_strings["bot"], page_strings["botcfg"] = BOT_TEXTS, BOT_CFG   # the real bot, for both demos
            strings = json.dumps(page_strings, ensure_ascii=False).replace("</", "<\\/")
            scripts = "\n".join(f'<script type="module" src="{base}{s}?v={v}"></script>' for s in PAGE_SCRIPTS.get(pid, []))
            vid = d["vid"]
            film = (f'<a class="dv-play" href="https://www.youtube.com/watch?v={DEMO_VIDEO}" data-video="{DEMO_VIDEO}" data-title="{html.escape(vid["t"], quote=True)}" target="_blank" rel="noopener">'
                    f'<img src="{base}assets/mvp/film.webp?v={v}" alt="" width="1280" height="720">'
                    f'<span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>{vid["play"]}</span></a>') if DEMO_VIDEO else (
                    f'<div class="dv-wait"><svg aria-hidden="true"><use href="#palm"/></svg><p>{vid["soon"]}</p></div>')
            call = (f'<a class="dv-call" href="https://www.youtube.com/watch?v={DEMO_VIDEO}" target="_blank" rel="noopener" aria-label="{html.escape(vid["call"], quote=True)}"><svg viewBox="0 0 48 44" aria-hidden="true"><path d="M17 3h14v18h13L24 41 4 21h13z"/></svg></a>') if DEMO_VIDEO else ""
            video = (f'<section class="demo-video" id="video" aria-labelledby="video-t"><h2 id="video-t">{vid["t"]}</h2><p>{vid["p"]}</p>'
                     f'{call}<div class="dv-frame">{film}</div></section>')
            special = {"video": video, "film_url": f"https://www.youtube.com/watch?v={DEMO_VIDEO}" if DEMO_VIDEO else "#video", "lang": code, "dir": direction, "base": base, "root": root, "page": pid,
                       "owner_url": owner_url(base, code),
                       "mock_url": "…/owner-app/" if OWNER_APP["mode"] == "demo" else "…/owner/",   # the address shown in the install walk-throughs
                       "si_go": d["si"]["go_demo"] if OWNER_APP["mode"] == "demo" else d["si"]["go"],
                       "si_demo": f'<p class="si-demo-note">{html.escape(d["si"]["demo"], quote=False)}</p>' if OWNER_APP["mode"] == "demo" else "",
                       "ow_note": f'<p class="ow-note">{html.escape(d["ow"]["note"], quote=False)}</p>' if OWNER_APP["mode"] == "demo" else "",
                       "signin_cur": ' aria-current="page"' if pid == "signin" else "", "shot_lang": "ar" if code == "ar" else "en", "mock_dir": "rtl" if code == "ar" else "ltr",   # Hindi and Urdu mocks show the English menus they quote
                       "switcher": switcher, "nav_links": "\n    ".join(nav_links), "crumbs": crumbs,
                       "page_title": html.escape(re.sub(r"<[^>]+>", "", title), quote=False),
                       "page_desc": html.escape(desc, quote=True),
                       "alternates": alternates, "strings_json": strings, "v": v,
                       "bot_lang_btns": "".join(f'<button type="button" data-l="{l}" lang="{l}"' + (' dir="rtl"' if l in ("ar", "ur", "ps") else "") + f' aria-pressed="{str(l == code).lower()}">{html.escape(t["lang_name"])}</button>' for l, t in BOT_TEXTS.items()),
                       "mc_topics": "".join(f'<details name="mc-topic"{" open" if t == 0 else ""}><summary>{html.escape(d["mc"]["groups"][t])}</summary><ul>' + "".join(f'<li><button type="button" data-q="{i}">{html.escape(d["mc"]["faq"][i]["q"])}</button></li>' for i, _, _ in g) + "</ul></details>" for t, g in enumerate(FAQ)),
                       "alert_msg": html.escape(BOT_TEXTS[code]["w_animals"].replace("{day}", "18/7").replace("{v}", "46")).replace("\n", "<br>"),
                       "n_bot_langs": str(len(BOT_TEXTS)),
                       "lang_chips": "".join(f'<span class="wk-chip" lang="{l}"' + (' dir="rtl"' if l in ("ar", "ur", "ps") else "") + f'>{html.escape(t["lang_name"])}</span>' for l, t in BOT_TEXTS.items()),
                       "page_url": PUBLIC_URL + here, "og_image": f"{PUBLIC_URL}assets/og/og-{code}.png",
                       "og_locale": OG_LOCALE[code], "og_alt_locales": og_alt, "page_scripts": scripts,
                       "page_styles": "\n".join(f'<link rel="stylesheet" href="{base}{c}?v={v}">' for c in PAGE_STYLES.get(pid, [])), "gl_list": gl_list, "gl_jump": gl_jump, **art,
                       **{f"ad_{t}": audio_desc.player(d, t, code, base, ad_man) for t in audio_desc.TRACKS}}

            missing = []

            def sub(m):
                key = m.group(1)
                if key in special:
                    return special[key]
                try:
                    return highlighted(key, lookup(d, key), code) if m.string.rfind("<", 0, m.start()) <= m.string.rfind(">", 0, m.start()) else lookup(d, key)
                except KeyError:
                    missing.append(key)
                    return ""

            src = base_tpl.replace("{{page_body}}", page_tpl[pid])
            # Two passes: drawings and page bodies may themselves contain {{keys}}.
            out_html = re.sub(r"\{\{\s*([\w.]+)\s*\}\}", sub, re.sub(r"\{\{\s*([\w.]+)\s*\}\}", sub, src))
            if missing:
                print(f"{code}/{pid}: template uses unknown keys: {sorted(set(missing))}", file=sys.stderr)
                return 1
            out = SITE / here / "index.html"
            write_atomic(out, out_html)
            written.append(out)
            index += search_entries(out_html, code, here)

        for old, new in REDIRECTS.items():
            depth = (1 if lfolder else 0) + 1
            target = "../" * depth + lfolder + new
            path_, _, frag = target.partition("#")
            moved = json.dumps({k: "../" * depth + lfolder + t for k, t in MOVED.get(old, {}).items()})
            stub = (f'<!DOCTYPE html><html lang="{code}" dir="{direction}"><head><meta charset="utf-8">'
                    f'<title>{html.escape(d["meta"]["title"])}</title><meta name="robots" content="noindex">'
                    f'<link rel="canonical" href="{PUBLIC_URL}{lfolder}{new.split("#")[0]}">'
                    f'<meta http-equiv="refresh" content="0; url={target}">'
                    f'<script>(function(){{var h=location.hash.slice(1),m={moved},k=Object.keys(m).find(function(k){{return k===h||(k.slice(-1)==="-"&&h.indexOf(k)===0)}});'
                    f'location.replace(k?(k.slice(-1)==="-"?m[k]+h.slice(k.length):m[k]):"{path_}"+(location.hash||"#{frag}"))}})()</script></head>'
                    f'<body><p><a href="{target}">{html.escape(d["meta"]["title"])}</a></p></body></html>\n')
            write_atomic(SITE / lfolder / old / "index.html", stub)

        # PWA manifest for this language. Scope is the whole site so the
        # language switcher stays inside the installed app.
        manifest = {
            "id": f"./?lang={code}",
            "name": d["pwa"]["name"],
            "short_name": d["pwa"]["short"],
            "description": d["meta"]["desc"],
            "lang": code,
            "dir": direction,
            "start_url": f"./{lfolder}",
            "scope": "./",
            "display": "standalone",
            "background_color": "#FCF7EE",
            "theme_color": "#B9773F",
            "icons": [
                {"src": "assets/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
                {"src": "assets/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
                {"src": "assets/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
            ],
        }
        write_atomic(SITE / f"manifest-{code}.webmanifest", json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")

    write_atomic(SITE / "search-index.json", json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {len(written)} pages, search index with {len(index)} entries")
    write_service_worker(v)
    try:   # local review pages for native speakers; skipped on GitHub's deploy, which has no bot packages
        import make_review
        make_review.main()
    except ImportError:
        pass
    return 0


def asset_version() -> str:
    h = hashlib.sha256()
    for f in ("assets/style.css", "assets/app.js"):
        h.update((SITE / f).read_bytes())
    # every script and stylesheet the pages load with ?v= must be in here, or a changed file keeps its old URL
    # and visitors (and the service worker) go on running the old copy
    extra = sorted((SITE / "assets" / "dash").glob("*")) + sorted((SITE / "assets" / "mission").glob("*")) + sorted((SITE / "assets" / "hero").glob("*")) + sorted((SITE / "assets" / "start").glob("*")) + sorted((SITE / "assets" / "mvp").glob("*.*s")) + [SITE / "assets/bot/bot.json", SITE / "assets/draw-demo.js"]
    for f in extra:
        h.update(f.read_bytes())
    for f in sorted((SITE / "assets" / "journey").glob("*.js")) + [SITE / "assets/rz/ui.js", SITE / "assets/rz/fork2d.js", SITE / "assets/rz/model.js", SITE / "assets/map/map.js"]:
        if f.exists():
            h.update(f.read_bytes())
    return h.hexdigest()[:10]


def precache_list(v):
    pages = [f"./{lf}{pf}" for _, _, lf, _ in LANGS for _, pf, _ in PAGES]
    return pages + [
        f"./assets/style.css?v={v}", f"./assets/app.js?v={v}", "./assets/favicon.svg", "./search-index.json",
        # the dashboard and the farmer mission, so they work offline after the first visit.
        # Not cached on purpose: map tiles, the map library, the 3D files and the per-block detail files.
        f"./assets/dash/watch.js?v={v}", "./assets/dash/charts.js", "./assets/dash/report.js", "./assets/dash/draw.js", "./dash/places.json", "./assets/dash/flat.js", f"./assets/dash/watch.css?v={v}", "./dash/blocks.json", "./dash/meta.json",
        f"./assets/hero/moon.js?v={v}", f"./assets/hero/home.css?v={v}", f"./assets/mission/mission.js?v={v}", f"./assets/mission/mission.css?v={v}", "./assets/mission/advise.js",
        f"./assets/mvp/mvp.js?v={v}", f"./assets/mvp/mvp.css?v={v}", "./assets/mvp/dashboard.jpg", f"./assets/mvp/film.webp?v={v}", "./assets/start/carpet.webp", f"./assets/msgs.js?v={v}",
        f"./assets/start/start.css?v={v}", f"./assets/start/setup.js?v={v}", "./assets/bot/bot.json", f"./assets/draw-demo.js?v={v}", "./dash/demo.json",
        f"./assets/signin/signin.css?v={v}", f"./assets/signin/signin.js?v={v}", "./assets/signin/owner-icon.png",
        "./assets/icons/icon-192.png", "./assets/icons/icon-512.png", "./assets/icons/apple-touch-icon.png",
        "./manifest-en.webmanifest", "./manifest-hi.webmanifest", "./manifest-ar.webmanifest", "./manifest-ur.webmanifest",
    ]


def map_precache():
    """What the dashboard map needs to open with no signal: the map library, the overview tiles (zoom 8-11) and the region file.
    Closer tiles, the per-block files and the other layers are kept as they are used (see the fetch handler in the service worker)."""
    out = [f"./assets/map/vendor/{p.name}" for p in sorted((SITE / "assets/map/vendor").glob("*")) if p.is_file()] + ["./dash/fields.json", "./dash/analytics.json"]
    for z in range(8, 12):
        out += [f"./maps/liwa/satellite/{z}/" + p.relative_to(SITE / f"maps/liwa/satellite/{z}").as_posix() for p in sorted((SITE / f"maps/liwa/satellite/{z}").rglob("*.webp"))]
    return out


def map_version():
    h = hashlib.sha256()
    for rel in ("maps/liwa/meta.json", "dash/meta.json", "dash/fields.json", "dash/analytics.json"):
        h.update((SITE / rel).read_bytes())
    return h.hexdigest()[:10]


def write_service_worker(v):
    """Cache name is a hash of the precached files, so every change ships a fresh cache.
    Each file is cached on its own: one file that fails to load no longer fails the whole install."""
    precache = precache_list(v)
    h = hashlib.sha256()
    for rel in precache:
        path = SITE / (rel[2:].split("?")[0] + ("index.html" if rel.endswith("/") else ""))
        h.update(path.read_bytes())
    version = h.hexdigest()[:12]
    sw = f"""/* Generated by scripts/build_site.py. Offline copy of the website. */
const CACHE = "palm-water-{version}";
const PRECACHE = {json.dumps(precache)};
// The map, for use at the farm with no signal: the library and the overview tiles are saved at install; every other tile,
// layer and per-block file is saved the first time it is used. Its name changes only when the map data is rebuilt.
const MAPCACHE = "palm-map-{map_version()}";
const MAPPRE = {json.dumps(map_precache())};
const MAPFILES = /\\/maps\\/liwa\\/(satellite|vegetation|vegetation_then|change)\\/|\\/assets\\/map\\/vendor\\/|\\/dash\\/(series\\/|fields\\.json|analytics\\.json|soil\\.json|inside_)/;

self.addEventListener("install", (e) => {{
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(PRECACHE.map((u) => c.add(new Request(u, {{ cache: "reload" }})))))
      .then(() => caches.open(MAPCACHE))
      .then((c) => Promise.allSettled(MAPPRE.map((u) => c.match(u).then((hit) => hit || c.add(u)))))
      .then(() => self.skipWaiting())
  );
}});

self.addEventListener("activate", (e) => {{
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => (k.startsWith("palm-water-") && k !== CACHE) || (k.startsWith("palm-map-") && k !== MAPCACHE)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
}});

self.addEventListener("fetch", (e) => {{
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  if (MAPFILES.test(new URL(req.url).pathname)) {{
    // Map files: from the saved copy if there is one, otherwise fetch and keep it.
    e.respondWith(caches.open(MAPCACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {{ if (res.ok) c.put(req, res.clone()); return res; }}))));
    return;
  }}
  // The other large files (terrain tiles, the 3D files) are left to the browser's normal cache.
  if (/\\/maps\\/|\\/assets\\/map\\/vendor\\/|\\/assets\\/journey\\/.*\\.(bin|jpg|png|webp)$/.test(new URL(req.url).pathname)) return;
  if (req.mode === "navigate") {{
    // Pages: try the network first so updates show, fall back to the saved copy offline.
    e.respondWith(
      fetch(req)
        .then((res) => {{ const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; }})
        .catch(() => caches.match(req, {{ ignoreSearch: true }}).then((r) => r || caches.match("./")))
    );
    return;
  }}
  // Files: answer from the cache at once, refresh it in the background.
  e.respondWith(
    caches.match(req).then((cached) => {{
      const fresh = fetch(req).then((res) => {{
        if (res.ok) {{ const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }}
        return res;
      }}).catch(() => cached || Response.error());
      return cached || fresh;
    }})
  );
}});
"""
    write_atomic(SITE / "sw.js", sw)
    print(f"wrote site/sw.js (cache {version})")


if __name__ == "__main__":
    sys.exit(main())
