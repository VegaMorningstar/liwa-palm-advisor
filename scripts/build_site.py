"""Build the static website in three languages.

Reads scripts/site_template.html and site/i18n/{en,hi,ar}.json and writes:
  site/index.html     (English)
  site/hi/index.html  (Hindi)
  site/ar/index.html  (Arabic, right-to-left)

Fails if any language is missing a string that another language has, or if the
template uses a key that does not exist. Run:  python3 scripts/build_site.py
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
TEMPLATE = ROOT / "scripts" / "site_template.html"
PUBLIC_URL = "https://vegamorningstar.github.io/liwa-palm-advisor/"

# code, text direction, output folder, name shown in the switcher
LANGS = [
    ("en", "ltr", "", "English"),
    ("hi", "ltr", "hi/", "हिन्दी"),
    ("ar", "rtl", "ar/", "العربية"),
]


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

    template = TEMPLATE.read_text("utf-8")
    chat_all = {code: data[code]["chat"] for code, *_ in LANGS}

    for code, direction, folder, _ in LANGS:
        d = data[code]
        base = "../" if folder else ""
        switch_links = []
        for c2, _, f2, name in LANGS:
            current = ' aria-current="page"' if c2 == code else ""
            href = base + f2 if (base + f2) else "./"
            switch_links.append(f'<a href="{href}" lang="{c2}" hreflang="{c2}"{current}>{name}</a>')
        switcher = f'<nav class="langs" aria-label="{d["ui"]["lang_aria"]}">{"".join(switch_links)}</nav>'
        alternates = "\n".join(
            f'  <link rel="alternate" hreflang="{c2}" href="{PUBLIC_URL}{f2}">' for c2, _, f2, _ in LANGS
        )
        strings = json.dumps({"lang": code, "js": d["js"], "chat": chat_all}, ensure_ascii=False).replace("</", "<\\/")
        special = {"lang": code, "dir": direction, "base": base, "switcher": switcher,
                   "alternates": alternates, "strings_json": strings}

        missing = []

        def sub(m):
            key = m.group(1)
            if key in special:
                return special[key]
            try:
                return lookup(d, key)
            except KeyError:
                missing.append(key)
                return ""

        html = re.sub(r"\{\{\s*([\w.]+)\s*\}\}", sub, template)
        if missing:
            print(f"{code}: template uses unknown keys: {sorted(set(missing))}", file=sys.stderr)
            return 1
        out = SITE / folder / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(html, "utf-8")
        print(f"wrote {out.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
