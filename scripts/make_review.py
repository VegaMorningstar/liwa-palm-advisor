"""Local review pages for native speakers: every sentence of the bot and the website, English beside the translation.

Writes review/index.html and one self-contained page per language, review/review-<lang>.html, which can be sent to a
reviewer as a single file. The reviewer marks each line "Good" or "Needs a fix", types a better wording, and sends
the corrections back with one button. Marks stay in the reviewer's own browser.

build_site.py runs this after every local build, so the pages follow each change of a sentence. A line that changed
since the first run shows the date of the change, and a mark given to the old wording no longer counts.
review/ is local only (git-ignored).  Run by hand:  python scripts/make_review.py
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "review"
sys.path.insert(0, str(ROOT / "src"))

NAMES = {"hi": "Hindi", "ar": "Arabic", "ur": "Urdu", "bn": "Bengali", "ps": "Pashto", "ml": "Malayalam", "ne": "Nepali",
         "ta": "Tamil", "te": "Telugu", "fil": "Tagalog"}
RTL = {"ar", "ur", "ps"}
# The messages that tell a worker what to do come first: a mistake there costs the most.
BOT_GROUPS = [
    ("1. Alert and weekly advice (most important)", ("alert", "w_", "recovered", "sat_", "field_", "no_fields", "advice", "dose", "hot_day", "test_note")),
    ("2. Sending a reading", ("confirm", "maybe_decimal", "ask_again", "out_of_range", "not_a_number", "reading_zero", "unit", "ask_unit")),
    ("3. Joining", ("intro", "consent", "yes", "no", "agree", "disagree", "declined", "ask_", "bad_", "method", "joined", "pick_lang", "lang_")),
    ("4. Tests: water flow, drippers, soil", ("flow", "even", "soil")),
    ("5. Other messages", ("",)),
]
SITE_PARTS = {"gl": "Website: glossary", "dash": "Website: farm dashboard", "ms": "Website: farmer mission", "start": "Website: first-time setup",
              "jr": "Website: 3D journey", "ad": "Website: audio descriptions", "cit": "Website: citations", "js": "Website: texts that appear while using it",
              "advice": "Website: the advice list", "use": "Website: weekly steps", "problem": "Website: the problem", "pg": "Website: page titles and introductions"}
# Not sentences to review: matching word lists, and language-neutral ids.
SKIP = re.compile(r"^gl\.terms\.\d+\.(alt|id|g)$|^pick_lang$|^lang_name$")


def walk(obj, path=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from walk(v, f"{path}.{k}" if path else k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from walk(v, f"{path}.{i}")
    elif isinstance(obj, str):
        yield path, obj


def plain(s: str) -> str:
    s = re.sub(r"<br\s*/?>", "\n", s)
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def rows(en: dict, tr: dict, source: str) -> list[dict]:
    t = dict(walk(tr))
    out = []
    for key, text in walk(en):
        if SKIP.match(key) or key not in t:
            continue
        a, b = plain(text), plain(t[key])
        if not re.search(r"[A-Za-z]{2}", a) or (a == b and source == "site"):   # numbers, credits kept in English
            continue
        out.append({"k": f"{source}:{key}", "en": a, "tr": b})
    return out


def group(row: dict) -> str:
    source, key = row["k"].split(":", 1)
    if source == "bot":
        return next(name for name, starts in BOT_GROUPS if key.startswith(starts))
    return SITE_PARTS.get(key.split(".")[0], "Website: everything else")


def main() -> int:
    from advisor.bot import flows
    site = {p.stem: json.loads(p.read_text("utf-8")) for p in (ROOT / "site" / "i18n").glob("*.json")}
    OUT.mkdir(exist_ok=True)
    hist_file = OUT / "history.json"
    hist = json.loads(hist_file.read_text("utf-8")) if hist_file.exists() else {}
    today = (datetime.now(UTC) + timedelta(hours=4)).date().isoformat()
    index = []
    for lang in flows.LANGS:
        if lang == "en":
            continue
        items = rows(flows.strings("en"), flows.strings(lang), "bot")
        if lang in site:
            items += rows(site["en"], site[lang], "site")
        old, new, first = hist.get(lang, {}), {}, lang not in hist
        for r in items:
            r["h"] = hashlib.sha256((r["en"] + "\0" + r["tr"]).encode()).hexdigest()[:10]
            was = old.get(r["k"])
            r["d"] = "" if first else was["d"] if was and was["h"] == r["h"] else today   # "" = unchanged since the first run
            new[r["k"]] = {"h": r["h"], "d": r["d"]}
            r["g"] = group(r)
        hist[lang] = new
        order = list(dict.fromkeys([g for g, _ in BOT_GROUPS] + [*SITE_PARTS.values(), "Website: everything else"]))
        items.sort(key=lambda r: order.index(r["g"]))
        data = json.dumps({"lang": lang, "name": NAMES[lang], "rtl": lang in RTL, "date": today, "rows": items}, ensure_ascii=False).replace("</", "<\\/")
        (OUT / f"review-{lang}.html").write_text(PAGE.replace("__NAME__", NAMES[lang]).replace("__DATA__", data), "utf-8")
        changed = sorted((r["d"] for r in items if r["d"]), reverse=True)
        bot_n = sum(r["k"].startswith("bot:") for r in items)
        index.append((lang, bot_n, len(items) - bot_n, len(changed), changed[0] if changed else "–"))
    hist_file.write_text(json.dumps(hist, ensure_ascii=False, indent=1), "utf-8")
    body = "".join(f'<tr><td><a href="review-{l}.html">{NAMES[l]}</a> <span lang="{l}">{flows.strings(l)["lang_name"]}</span></td><td>{b}</td><td>{s or "–"}</td><td>{c}</td><td>{d}</td></tr>'
                   for l, b, s, c, d in index)
    (OUT / "index.html").write_text(INDEX.replace("__ROWS__", body).replace("__DATE__", today), "utf-8")
    print(f"wrote {len(index)} review pages to {OUT}")
    return 0


STYLE = """<style>
:root{--ink:#241811;--soft:#6b5648;--line:#e3d3bb;--bg:#fcf7ee;--card:#fff;--green:#2f6b3a;--red:#9c2b1c;--teal:#1f6f6a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif}
.w{max-width:1060px;margin:0 auto;padding:20px 16px 60px}h1{font:600 1.7rem/1.25 Georgia,serif;margin:0 0 6px}p{margin:0 0 10px;max-width:70ch}
h2{font:600 1.15rem Georgia,serif;margin:30px 0 10px}.soft{color:var(--soft)}a{color:var(--teal);font-weight:600}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line)}td,th{text-align:start;padding:10px 12px;border-bottom:1px solid var(--line)}
.bar{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 0;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.bar b{margin-inline-end:auto}button{font:600 .92rem "Segoe UI",system-ui,sans-serif;min-height:42px;padding:8px 14px;border-radius:10px;border:1.5px solid var(--line);background:#fff;color:var(--ink);cursor:pointer}
button[aria-pressed=true]{background:var(--ink);color:#fff;border-color:var(--ink)}.main{background:var(--teal);color:#fff;border-color:var(--teal)}
button:focus-visible,textarea:focus-visible{outline:3px solid var(--teal);outline-offset:2px}
.r{display:grid;grid-template-columns:1fr 1fr;gap:6px 22px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:0 0 10px}
.r.ok{border-color:#9cc3a3}.r.fix{border-color:#d9a195}.en,.tr{white-space:pre-wrap;overflow-wrap:anywhere}.tr{font-size:1.1rem;line-height:1.65}.en{color:var(--soft)}
.a{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;align-items:center}.ok .g{background:var(--green);color:#fff;border-color:var(--green)}.fix .n{background:var(--red);color:#fff;border-color:var(--red)}
.tag{font-size:.82rem;font-weight:600;padding:2px 9px;border-radius:99px;background:#fbe7b5}textarea{grid-column:1/-1;width:100%;min-height:84px;font:inherit;padding:10px;border:1.5px solid var(--line);border-radius:10px}
.note{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin:12px 0}.note li{margin:3px 0}
@media(max-width:640px){.r{grid-template-columns:1fr}.bar b{flex-basis:100%}.bar{position:static}}
</style>"""
PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>__NAME__ review · Liwa Palm Water Advisor</title>""" + STYLE + """</head><body><div class="w">
<h1>__NAME__: please check these messages</h1>
<p>A WhatsApp helper sends these to date palm farm workers in Liwa. Many read little, so short, everyday words are best.</p>
<div class="note"><ul><li><b>Good</b>: a farm worker would understand it at once, and it means the same as the English.</li><li><b>Needs a fix</b>: wrong, unclear or unnatural. Type better words in the box.</li>
<li>Leave words in {curly brackets} as they are: the bot fills in a number or name there. Words like STOP and HELP stay in English.</li><li>No time for everything? Part 1 matters most.</li></ul></div>
<div class="bar"><b id="count"></b><button data-f="all" aria-pressed="true">All</button><button data-f="todo" aria-pressed="false">Not checked</button><button data-f="fix" aria-pressed="false">Needs a fix</button><button data-f="new" aria-pressed="false">Changed</button><button class="main" id="copy">Copy my corrections</button><button id="save">Save as a file</button></div>
<p class="soft" id="msg" role="status"></p><div id="list"></div></div>
<script>
const D=__DATA__;
const key=(r)=>"liwa-review:"+D.lang+":"+r.k, mem={};
const get=(r)=>{let v=mem[r.k];if(!v){try{v=JSON.parse(localStorage.getItem(key(r)))}catch(e){}}return v||{}};
const put=(r,v)=>{mem[r.k]=v;try{localStorage.setItem(key(r),JSON.stringify(v))}catch(e){}};
const mark=(r)=>{const v=get(r);return v.h===r.h?v.s:""};
const list=document.getElementById("list"),msg=document.getElementById("msg");let filter="all";
function count(){const n=D.rows.filter(mark).length,f=D.rows.filter(r=>mark(r)==="fix").length;document.getElementById("count").textContent=n+" of "+D.rows.length+" checked, "+f+" to fix"}
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function row(r){
  const d=el("div"),en=el("div","en",r.en),tr=el("div","tr",r.tr),a=el("div","a"),g=el("button","g","Good"),n=el("button","n","Needs a fix"),t=el("textarea");
  en.lang="en";tr.lang=D.lang;tr.dir=t.dir=D.rtl?"rtl":"ltr";t.lang=D.lang;t.setAttribute("aria-label","Better wording for: "+r.en.slice(0,60));t.placeholder="Better wording";
  const v=get(r);t.value=v.t||"";
  const show=()=>{const s=mark(r);d.className="r "+s;t.hidden=s!=="fix";g.setAttribute("aria-pressed",s==="ok");n.setAttribute("aria-pressed",s==="fix");count()};
  const set=(s)=>{put(r,{h:r.h,s:mark(r)===s?"":s,t:t.value});show();if(mark(r)==="fix")t.focus()};
  g.onclick=()=>set("ok");n.onclick=()=>set("fix");t.oninput=()=>put(r,{h:r.h,s:"fix",t:t.value});
  a.append(g,n);if(v.h&&v.h!==r.h)a.append(el("span","tag","Changed since you checked it"));else if(r.d)a.append(el("span","tag","Changed "+r.d));
  d.append(en,tr,a,t);show();return d}
function draw(){list.replaceChildren();let last="";
  D.rows.filter(r=>filter==="all"||(filter==="todo"&&!mark(r))||(filter==="fix"&&mark(r)==="fix")||(filter==="new"&&(r.d||(get(r).h&&get(r).h!==r.h)))).forEach(r=>{if(r.g!==last){list.append(el("h2","",last=r.g))}list.append(row(r))});
  if(!list.children.length)list.append(el("p","soft","Nothing here."));count()}
document.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>{filter=b.dataset.f;document.querySelectorAll("[data-f]").forEach(x=>x.setAttribute("aria-pressed",x===b));draw()});
function report(){const f=D.rows.filter(r=>mark(r)==="fix");return D.name+" review, texts of "+D.date+". "+D.rows.filter(r=>mark(r)==="ok").length+" good, "+f.length+" to fix.\\n\\n"+f.map(r=>"["+r.k+"]\\nEnglish: "+r.en+"\\nNow: "+r.tr+"\\nBetter: "+(get(r).t||"(no suggestion)")).join("\\n\\n")}
document.getElementById("copy").onclick=async()=>{try{await navigator.clipboard.writeText(report());msg.textContent="Copied. Paste it into a message and send it back."}catch(e){msg.textContent="Copying is blocked here. Use Save as a file."}};
document.getElementById("save").onclick=()=>{const a=el("a");a.href=URL.createObjectURL(new Blob(["\\ufeff"+report()],{type:"text/plain"}));a.download="review-"+D.lang+".txt";a.click();msg.textContent="Saved. Send the file back."};
draw();
</script></body></html>"""
INDEX = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Translation review</title>""" + STYLE + """</head><body><div class="w">
<h1>Translation review</h1><p>One page per language. Send a native speaker their file; their corrections come back as text. Last updated __DATE__.</p>
<table><thead><tr><th>Language</th><th>Bot messages</th><th>Website texts</th><th>Changed lines</th><th>Last change</th></tr></thead><tbody>__ROWS__</tbody></table></div></body></html>"""

if __name__ == "__main__":
    sys.exit(main())
