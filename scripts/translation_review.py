"""Print every message the WhatsApp bot can send, in every language, as PDFs for translators to check.

Reads src/advisor/i18n/<lang>.json (all of the bot's words live there). For each language other than English, every
message is shown in that language next to its English original, with a box to tick and room for a correction. The
English file has the English only, for reviewers who check the wording itself. The "thank you" sticker, which has
words drawn in it, is shown in each language's section too.

Writes one PDF per language and one with all of them, into the folder given (default: ~/Desktop/Liwa bot translation
review). Chrome draws the pages, so every script (Arabic, Urdu, Pashto, Devanagari, Bengali, Tamil, Telugu, Malayalam)
is shaped correctly.

    .venv/bin/python scripts/translation_review.py [out_dir]
"""
from __future__ import annotations

import base64
import datetime as dt
import html
import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
I18N = ROOT / "src" / "advisor" / "i18n"
MEDIA = ROOT / "src" / "advisor" / "bot" / "media"
LANGS = ["en", "ar", "hi", "ur", "bn", "ps", "ml", "ne", "ta", "te", "fil"]       # the bot's own order
RTL = {"ar", "ur", "ps"}
EN_NAME = {"en": "English", "ar": "Arabic", "hi": "Hindi", "ur": "Urdu", "bn": "Bengali", "ps": "Pashto", "ml": "Malayalam",
           "ne": "Nepali", "ta": "Tamil", "te": "Telugu", "fil": "Tagalog (Filipino)"}

# Where each message shows up, in the order a farmer meets them. (key prefix, section, when it is sent)
SECTIONS = [
    ("Joining", [
        ("lang_name", "The language's own name, shown in the language list"),
        ("pick_lang", "First message: choose a language"),
        ("pick_lang_btn", "Button that opens the language list"),
        ("intro", "Introduction to the project, after the language is chosen"),
        ("consent", "Asks permission to keep the farmer's readings"),
        ("agree", "Button: agree"), ("disagree", "Button: do not agree"),
        ("declined", "Reply when the farmer does not agree"),
        ("ask_role", "Asks what the farmer wants: watering advice only, or advice and alerts"),
        ("role_worker", "Button: watering advice"), ("role_owner", "Button: advice and alerts"),
        ("ask_code", "Asks for the farm's join code"),
        ("bad_code", "Reply when the join code is wrong"),
        ("no_code", "For someone without a code: offers the demo farm"),
        ("try_demo", "Button: try the demo farm"),
        ("ask_method", "Asks how the farm is watered"),
        ("methods.", "Watering methods (buttons)"),
        ("methods_btn", "Button that opens the list of watering methods"),
        ("ask_minutes", "Asks how long one valve usually runs"),
        ("bad_minutes", "Reply when the minutes are not a number"),
        ("ask_pools", "Asks whether water stays on the ground after watering (drainage)"),
        ("ask_animals", "Asks whether the farm keeps animals (for heat warnings)"),
        ("yes", "Button: yes"), ("no", "Button: no"),
        ("joined", "Confirms the farmer has joined, and explains the weekly routine"),
    ]),
    ("Meter unit", [
        ("ask_unit", "Asks which unit the salt meter shows"),
        ("ask_unit_first", "Asks for the unit before reading the first number"),
        ("units.", "Meter units (buttons)"),
        ("unit_saved", "Confirms the unit is saved"),
        ("unit_high", "The number is very high for that unit: asks to check the unit"),
        ("unit_low", "The number is very low for that unit: asks to check the unit"),
    ]),
    ("Sending a water reading", [
        ("remind", "Weekly reminder to test the water"),
        ("confirm", "Repeats the number the farmer sent and asks if it is right"),
        ("maybe_decimal", "The farmer may have left out the decimal point"),
        ("ask_again", "Asks for the number again"),
        ("out_of_range", "The number is too small or too big for a meter"),
        ("reading_zero", "The number is 0"),
        ("not_a_number", "The message has no number in it"),
        ("photo_soon", "The farmer sent a photo of the meter: asks them to type the number"),
        ("voice_soon", "The farmer sent a voice note: asks them to type the number"),
        ("other_kind", "The farmer sent something the bot cannot read"),
        ("ask_photo", "Thanks for a photo, asks what it shows"),
        ("ph_meter", "Button: the photo shows my meter"), ("ph_palm", "Button: the photo shows a sick palm"),
    ]),
    ("The week's advice", [
        ("advice.", "The advice itself, one per situation"),
        ("dose", "How long to run each valve this week"),
        ("dose_litres", "The same in litres per palm"),
        ("also_hot", "Added when it is also a hot week"),
        ("hot_day", "Tip for very hot days"),
        ("test_note", "Added on the demo farm: the numbers are examples"),
        ("btn_why", "Button: why this advice?"),
        ("why_", "The reasons behind the advice, shown after Why?"),
        ("follow", "A week later: did you try the advice?"),
        ("fyes", "Button: yes"), ("fno", "Button: no"), ("fprob", "Button: there was a problem"),
        ("problem_ask", "Asks what the problem was"),
        ("hist", "The farmer's past readings"),
        ("trend_", "Whether the water is getting saltier"),
    ]),
    ("Farm tests", [
        ("flow_start", "Steps for the water flow test"),
        ("flow_done", "Result of the flow test"),
        ("flow_fast", "The flow looks too fast: asks to check"),
        ("flow_saved", "Flow test saved"),
        ("even_start", "Steps for the dripper check"),
        ("even_good", "Result: drippers are even"), ("even_fair", "Result: a little uneven"), ("even_poor", "Result: very uneven"),
        ("soil_start", "Steps for the soil test"),
        ("soil_next", "Asks for the second soil number"),
        ("soil_saved", "Soil test saved"),
        ("cancel_hint", "How to stop a test"),
        ("cancelled", "The test was stopped"),
    ]),
    ("Satellite and farm check", [
        ("alert", "Alert: the satellite sees weaker palms in a field"),
        ("recovered", "Good news: the field looks normal again"),
        ("sat_", "The farm check, one line per field"),
        ("no_fields", "No field is linked to the farm yet"),
        ("field_added", "A field was linked to the farm"),
        ("field_missing", "The field number was not found"),
        ("field_taken", "The field belongs to another farm"),
        ("bnd_ok", "The farm's drawn boundary was saved"),
        ("bnd_bad", "The drawn boundary could not be read"),
        ("alerts_on", "Alerts turned on"), ("alerts_off", "Alerts turned off"),
        ("btn_alerts_on", "Button: turn on alerts"), ("btn_alerts_off", "Button: turn off alerts"),
    ]),
    ("Weather, pests and locusts", [
        ("w_heat", "Warning: extreme heat"),
        ("w_animals", "Warning: dangerous heat for animals"),
        ("w_rain", "Warning: rain is likely"),
        ("w_pest", "Reminder to check palms for red palm weevil"),
        ("w_locust", "Warning: desert locusts"),
        ("pest_start", "Signs of red palm weevil to look for"),
        ("pest_saved", "A sick palm report was saved: what to do now"),
    ]),
    ("Demo farm", [
        ("demo_next", "Demo: tap to send an example reading"),
        ("demo_next2", "Demo: that is the whole weekly job"),
        ("btn_alert", "Button: see an example alert"),
        ("demo_alert", "Demo: explains the example alert"),
    ]),
    ("Menu, help and settings", [
        ("menu_btn", "Button that opens the menu"),
        ("menu.", "Menu rows"),
        ("help", "Help message"),
        ("greet", "Reply to hello from someone who has joined"),
        ("my_farm", "The farm's details"),
        ("no_reading_yet", "Shown in the farm's details before the first reading"),
        ("no_advice_yet", "No advice yet"),
        ("btn_language", "Button: language"), ("btn_units", "Button: meter unit"), ("btn_help", "Button: help"),
        ("lang_changed", "Confirms the new language"),
        ("old_button", "The farmer tapped a button from an old message"),
        ("listen", "Button: listen to the message as a voice note"),
        ("voice_off", "A voice note could not be made"),
        ("thanks", "Reply to thank you"), ("welcome", "Reply to thank you (you're welcome)"),
        ("stopped", "The farmer stopped all messages"),
    ]),
]

# Words in {curly brackets} are filled in by the bot. They must stay exactly as they are.
PLACEHOLDERS = {
    "ec": "salt reading, e.g. 6.2 dS/m", "reading": "the number the farmer sent, with its unit", "raw": "the number as typed",
    "unit": "meter unit, e.g. dS/m", "block": "field number, e.g. f2426", "pct": "a percentage, e.g. 10",
    "minutes": "minutes, e.g. 44", "usual": "usual minutes, e.g. 40", "litres": "litres, e.g. 23", "farm": "farm name or code",
    "method": "watering method", "date": "a date", "flow": "litres per minute", "du": "a percentage", "slow": "dripper numbers",
    "top": "soil number, 0-30 cm", "deep": "soil number, 30-60 cm", "lph": "litres per hour", "lang": "language name",
    "day": "a day, e.g. Tuesday", "v": "a number (°C or mm)", "url": "a web link", "loss": "a share of the harvest, e.g. 10-25%",
    "now": "mm of water this week", "last": "mm of water last week", "list": "a list of readings", "ha": "hectares",
}


def flat(o, p=""):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from flat(v, f"{p}.{k}" if p else k)
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from flat(v, f"{p}[{i}]")
    else:
        yield p, str(o)


def ordered(keys: list[str]) -> list[tuple[str, list[tuple[str, str]]]]:
    """Every key, placed in its section; anything not listed goes into a last section so nothing is ever left out."""
    left, out = list(keys), []
    for title, rules in SECTIONS:
        rows = []
        for pre, when in rules:
            hit = [k for k in left if k == pre or (pre.endswith((".", "_")) and k.startswith(pre))]
            for k in hit:
                rows.append((k, when))
                left.remove(k)
        out.append((title, rows))
    if left:
        out.append(("Other messages", [(k, "") for k in left]))
    return out


def fmt(s: str) -> str:
    """WhatsApp text as it looks on the phone: *bold*, line breaks, and the {filled-in} words marked."""
    s = html.escape(s)
    s = re.sub(r"\*([^*\n]+)\*", r"<b>\1</b>", s)
    s = re.sub(r"\{(\w+)\}", r'<span class="ph" dir="ltr">{\1}</span>', s)
    return s.replace("\n", "<br>")


def sticker(lang: str) -> str:
    f = MEDIA / f"thanks_{lang}.webp"
    if not f.exists():
        return ""
    from PIL import Image
    im = Image.open(f)
    im.seek(min(8, getattr(im, "n_frames", 1) - 1))
    buf = io.BytesIO()
    im.convert("RGBA").resize((220, 220)).save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


CSS = """
@page { size: A4; margin: 14mm 12mm 16mm; }
* { box-sizing: border-box; }
body { font: 10.5pt/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #2A2118; margin: 0; }
h1 { font-size: 22pt; margin: 0 0 4px; color: #23452D; } h2 { font-size: 15pt; margin: 18px 0 6px; color: #23452D; }
h3 { font-size: 11.5pt; margin: 16px 0 6px; padding: 5px 8px; background: #EFE4CF; border-radius: 4px; break-after: avoid; }
.sub { color: #6B5A45; margin: 0 0 14px; }
.cover { break-after: page; }
.how { background: #F7F1E6; border: 1px solid #E3D3B5; border-radius: 6px; padding: 10px 14px; margin: 12px 0; }
.how li { margin: 3px 0; }
.ph { font-family: Menlo, monospace; font-size: 8.6pt; background: #E4EEF7; color: #1D4F7A; padding: 0 3px; border-radius: 3px; white-space: nowrap; }
table { inline-size: 100%; border-collapse: collapse; table-layout: fixed; }
th { text-align: start; font-size: 8.5pt; color: #6B5A45; border-bottom: 1.5px solid #C9B48F; padding: 4px 6px; }
td { vertical-align: top; border-bottom: 1px solid #E6DAC4; padding: 6px; word-wrap: break-word; }
tr { break-inside: avoid; }
.n { inline-size: 30px; color: #8A7A64; font-size: 8.5pt; }
.when { inline-size: 120px; font-size: 8.5pt; color: #5C4D3A; } .when code { display: block; color: #9A8A72; font-size: 7.5pt; margin-top: 2px; word-break: break-all; }
.msg { font-size: 11pt; } .en { color: #3E3428; }
.chk { inline-size: 132px; font-size: 8.5pt; color: #5C4D3A; }
.box { display: inline-block; inline-size: 10px; block-size: 10px; border: 1.2px solid #6B5A45; border-radius: 2px; margin-inline-end: 4px; vertical-align: -1px; }
.line { display: block; border-bottom: 1px solid #BFAF93; block-size: 15px; margin-top: 3px; }
.lang { break-before: page; } .lang:first-of-type { break-before: auto; }
.lang-head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2.5px solid #23452D; padding-bottom: 4px; }
.native { font-size: 20pt; }
.stk { display: flex; gap: 14px; align-items: center; margin: 10px 0 4px; padding: 8px 12px; border: 1px solid #E3D3B5; border-radius: 6px; break-inside: avoid; }
.stk img { inline-size: 90px; block-size: 90px; }
.sign { margin-top: 18px; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 18px; font-size: 9pt; color: #5C4D3A; break-inside: avoid; }
.sign span { display: block; border-bottom: 1px solid #8A7A64; block-size: 22px; }
"""


def cover(langs: list[str], n: int, today: str) -> str:
    phs = "".join(f"<li><span class='ph'>{{{k}}}</span> {html.escape(v)}</li>" for k, v in PLACEHOLDERS.items())
    which = ", ".join(EN_NAME[l] for l in langs)
    return f"""<section class="cover">
<h1>Liwa Palm Water Advisor: WhatsApp bot messages</h1>
<p class="sub">Translation review · {html.escape(which)} · {n} messages per language · {today}</p>
<div class="how"><b>What we are asking</b>
<ol>
<li>Read each message in your language next to the English one.</li>
<li>Check that it <b>means the same thing</b> and sounds natural to a farm worker in the UAE.</li>
<li>Tick <span class="box"></span><b>Correct</b> or <span class="box"></span><b>Needs change</b>, and write the better wording on the line.</li>
<li>Technical words may stay as English words written in your script (the Hindi version, for example, writes "सैटेलाइट" for satellite). That is on purpose.</li>
</ol></div>
<div class="how"><b>Please do not change</b>
<ul>
<li>Words in <span class="ph">{{curly brackets}}</span>. The bot fills them in, for example <span class="ph">{{ec}}</span> becomes "6.2 dS/m". They can move within the sentence.</li>
<li>Emoji, numbers, units (dS/m, µS/cm, ppm, °C, mm) and the phone number 800555.</li>
<li>Words in CAPITALS such as HELP, UNITS, CANCEL: farmers type these to the bot. (They may be explained in your language too.)</li>
</ul>
<p style="margin:6px 0 0"><b>Bold</b> text appears bold on WhatsApp. "Button" in the first column means a short label on a button: please keep it short.</p></div>
<div class="how"><b>What the words in curly brackets stand for</b><ul style="columns:2;margin:4px 0 0">{phs}</ul></div>
</section>"""


def section(lang: str, en: dict, tr: dict, groups) -> str:
    rtl = lang in RTL
    head = (f'<div class="lang-head"><h2>{EN_NAME[lang]}</h2><span class="native" dir="{"rtl" if rtl else "ltr"}">{html.escape(tr.get("lang_name", ""))}</span></div>')
    stk = sticker(lang)
    stk_html = (f'<div class="stk"><img src="{stk}" alt=""><div><b>"Thank you" sticker</b><br>Sent after the farmer says thanks. '
                f'It has "thank you" written in {EN_NAME[lang]}. Is it spelled correctly?<br><br><span class="box"></span>Correct &nbsp; '
                f'<span class="box"></span>Needs change<span class="line"></span></div></div>') if stk else ""
    rows, i = [], 0
    body = []
    for title, items in groups:
        if not items:
            continue
        trs = []
        for k, when in items:
            i += 1
            msg = f'<td class="msg" dir="{"rtl" if rtl else "ltr"}" lang="{lang}">{fmt(tr.get(k, "(missing)"))}</td>'
            enc = f'<td class="en" dir="ltr" lang="en">{fmt(en[k])}</td>' if lang != "en" else ""
            trs.append(f'<tr><td class="n">{i}</td><td class="when">{html.escape(when)}<code>{html.escape(k)}</code></td>{msg}{enc}'
                       f'<td class="chk"><span class="box"></span>Correct<br><span class="box"></span>Needs change<span class="line"></span><span class="line"></span></td></tr>')
        cols = ('<col class="n"><col class="when"><col><col><col class="chk">' if lang != "en" else '<col class="n"><col class="when"><col><col class="chk">')
        th = (f'<tr><th>#</th><th>When it is sent</th><th>{EN_NAME[lang]}</th><th>English</th><th>Check</th></tr>' if lang != "en"
              else '<tr><th>#</th><th>When it is sent</th><th>English</th><th>Check</th></tr>')
        body.append(f'<h3>{html.escape(title)}</h3><table><colgroup>{cols}</colgroup><thead>{th}</thead><tbody>{"".join(trs)}</tbody></table>')
    sign = '<div class="sign"><div>Reviewed by<span></span></div><div>Date<span></span></div><div>Signature<span></span></div></div>'
    return f'<section class="lang">{head}{stk_html}{"".join(body)}{sign}</section>'


def page(langs: list[str], data: dict, groups, n: int, today: str) -> str:
    secs = "".join(section(l, data["en"], data[l], groups) for l in langs)
    return f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Bot messages: translation review</title><style>{CSS}</style></head><body>{cover(langs, n, today)}{secs}</body></html>'


def fillable(pdf: str) -> None:
    """Make the printed boxes and lines work in a PDF reader: each small square becomes a tick box, each row's pair of
    writing lines (and the sign-off lines) a text box. Chrome prints them as plain drawings, so they are found by their
    colour and size: squares stroked in #6B5A45, writing lines filled #BFAF93, sign-off lines #8A7A64."""
    import pymupdf
    near = lambda c, rgb: c and all(abs(a - b / 255) < 0.01 for a, b in zip(c, rgb))
    doc = pymupdf.open(pdf)
    n = 0
    for pno, pg in enumerate(doc):
        boxes, lines, signs = [], [], []
        for g in pg.get_drawings():
            r = g["rect"]
            if g.get("type") == "s" and near(g.get("color"), (0x6B, 0x5A, 0x45)) and 5 < r.width < 10 and 5 < r.height < 10:
                boxes.append(r)
            elif g.get("type") == "f" and r.height < 2 and r.width > 40:
                if near(g.get("fill"), (0xBF, 0xAF, 0x93)):
                    lines.append(r)
                elif near(g.get("fill"), (0x8A, 0x7A, 0x64)):
                    signs.append(r)
        for r in boxes:
            w = pymupdf.Widget()
            w.field_type = pymupdf.PDF_WIDGET_TYPE_CHECKBOX
            w.field_name = f"tick_{pno + 1}_{n}"; n += 1
            w.rect = pymupdf.Rect(r.x0 - 1, r.y0 - 1, r.x1 + 1, r.y1 + 1)
            w.border_width = 0
            pg.add_widget(w)
        lines.sort(key=lambda r: (round(r.x0), r.y0))
        groups = []
        for r in lines:                                  # a row's two lines, one under the other, make one box
            if groups and abs(groups[-1][-1].x0 - r.x0) < 2 and r.y0 - groups[-1][-1].y0 < 16:
                groups[-1].append(r)
            else:
                groups.append([r])
        for grp in groups:
            top, bot = grp[0], grp[-1]
            w = pymupdf.Widget()
            w.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT
            w.field_name = f"note_{pno + 1}_{n}"; n += 1
            w.rect = pymupdf.Rect(top.x0, top.y0 - 11, bot.x1, bot.y1)
            w.field_flags = pymupdf.PDF_TX_FIELD_IS_MULTILINE if len(grp) > 1 else 0
            w.text_fontsize = 7.5
            w.border_width = 0
            pg.add_widget(w)
        for r in signs:
            w = pymupdf.Widget()
            w.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT
            w.field_name = f"sign_{pno + 1}_{n}"; n += 1
            w.rect = pymupdf.Rect(r.x0, r.y0 - 15, r.x1, r.y1)
            w.text_fontsize = 9
            w.border_width = 0
            pg.add_widget(w)
    doc.save(pdf + ".tmp", garbage=3, deflate=True)
    doc.close()
    Path(pdf + ".tmp").replace(pdf)


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "Desktop" / "Liwa bot translation review"
    out.mkdir(parents=True, exist_ok=True)
    data = {l: dict(flat(json.loads((I18N / f"{l}.json").read_text("utf-8")))) for l in LANGS}
    keys = list(data["en"])
    for l in LANGS:
        missing = set(keys) - set(data[l])
        if missing:
            print(f"warning: {l} is missing {len(missing)} messages: {sorted(missing)[:5]}")
    groups = ordered(keys)
    today = dt.date.today().strftime("%d %B %Y")
    jobs = [(f"{i:02d} {EN_NAME[l].split(' ')[0]}.pdf", [l]) for i, l in enumerate(LANGS)]
    jobs.append(("All languages.pdf", LANGS))
    import tempfile
    html_dir = Path(tempfile.mkdtemp(prefix="bot-review-"))      # the pages Chrome prints; not kept next to the PDFs
    pairs = []
    for name, langs in jobs:
        h = html_dir / (Path(name).stem + ".html")
        h.write_text(page(langs, data, groups, len(keys), today), "utf-8")
        pairs.append((str(h), str(out / name)))
    from playwright.sync_api import sync_playwright
    foot = ('<div style="font:8px -apple-system,Arial,sans-serif;color:#8A7A64;inline-size:100%;padding:0 12mm;display:flex;'
            'justify-content:space-between"><span>Liwa Palm Water Advisor · bot messages · translation review</span>'
            '<span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>')
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome")
        p = b.new_page()
        for h, pdf in pairs:
            p.goto(Path(h).as_uri(), wait_until="load")
            p.pdf(path=pdf, format="A4", print_background=True, display_header_footer=True, header_template="<span></span>",
                  footer_template=foot, margin={"top": "14mm", "bottom": "16mm", "left": "12mm", "right": "12mm"})
            fillable(pdf)
            print("wrote", Path(pdf).name)
        b.close()
    print(f"{len(keys)} messages x {len(LANGS)} languages ->", out)


if __name__ == "__main__":
    main()
