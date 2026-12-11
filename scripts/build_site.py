"""Build the static website in four languages.

Reads scripts/site_template.html and site/i18n/{en,hi,ar,ur}.json and writes:
  site/index.html     (English)
  site/hi/index.html  (Hindi)
  site/ar/index.html  (Arabic, right-to-left)
  site/ur/index.html  (Urdu, right-to-left, Nastaliq font)
  site/manifest-{en,hi,ar,ur}.webmanifest  (PWA manifests, one per language)
  site/sw.js          (service worker: offline copy of the site)

Fails if any language is missing a string that another language has, or if the
template uses a key that does not exist. Run:  python3 scripts/build_site.py
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import UTC, datetime, timedelta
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
    ("ur", "rtl", "ur/", "اردو"),
]
# Open Graph locale for each language (link previews in WhatsApp, X, etc.)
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
    # Version tag for CSS/JS URLs: a new tag whenever either file changes, so browsers
    # never mix a new page with an old cached stylesheet or script.
    v = asset_version()
    chat_all = {code: data[code]["chat"] for code, *_ in LANGS}
    wa_all = {code: data[code]["wa"] for code, *_ in LANGS}

    for code, direction, folder, _ in LANGS:
        d = data[code]
        # "Last updated" in Build status is the build date.
        d["status"]["updated"] = d["status"]["updated"].replace("{date}", build_date(code))
        base = "../" if folder else ""
        switch_links = []
        for c2, _, f2, name in LANGS:
            current = ' aria-current="page"' if c2 == code else ""
            href = base + f2 if (base + f2) else "./"
            switch_links.append(f'<a href="{href}" lang="{c2}" hreflang="{c2}"{current}>{name}</a>')
        switcher = f'<nav class="langs" aria-label="{d["ui"]["lang_aria"]}">{"".join(switch_links)}</nav>'
        alternates = "\n".join(
            [f'  <link rel="alternate" hreflang="{c2}" href="{PUBLIC_URL}{f2}">' for c2, _, f2, _ in LANGS]
            + [f'  <link rel="alternate" hreflang="x-default" href="{PUBLIC_URL}">']
        )
        og_alt_locales = "\n".join(
            f'  <meta property="og:locale:alternate" content="{OG_LOCALE[c2]}">' for c2, *_ in LANGS if c2 != code
        )
        strings = json.dumps({"lang": code, "js": d["js"], "chat": chat_all, "wa": wa_all}, ensure_ascii=False).replace("</", "<\\/")
        special = {"lang": code, "dir": direction, "base": base, "switcher": switcher,
                   "alternates": alternates, "strings_json": strings, "v": v,
                   "page_url": PUBLIC_URL + folder, "og_image": f"{PUBLIC_URL}assets/og/og-{code}.png",
                   "og_locale": OG_LOCALE[code], "og_alt_locales": og_alt_locales}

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

        # PWA manifest for this language. Scope is the whole site so the
        # language switcher stays inside the installed app.
        manifest = {
            "id": f"./?lang={code}",
            "name": d["pwa"]["name"],
            "short_name": d["pwa"]["short"],
            "description": d["meta"]["desc"],
            "lang": code,
            "dir": direction,
            "start_url": f"./{folder}",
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
        (SITE / f"manifest-{code}.webmanifest").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", "utf-8")

    write_service_worker(v)
    return 0


def asset_version() -> str:
    h = hashlib.sha256()
    for f in ("assets/style.css", "assets/app.js"):
        h.update((SITE / f).read_bytes())
    return h.hexdigest()[:10]


PRECACHE = [
    "./", "./hi/", "./ar/", "./ur/",
    "./assets/style.css?v={v}", "./assets/app.js?v={v}", "./assets/favicon.svg",
    "./assets/icons/icon-192.png", "./assets/icons/icon-512.png", "./assets/icons/apple-touch-icon.png",
    "./manifest-en.webmanifest", "./manifest-hi.webmanifest", "./manifest-ar.webmanifest", "./manifest-ur.webmanifest",
]


def write_service_worker(v):
    """Cache name is a hash of the precached files, so every change ships a fresh cache."""
    precache = [p.format(v=v) for p in PRECACHE]
    h = hashlib.sha256()
    for rel in precache:
        path = SITE / (rel[2:].split("?")[0] + ("index.html" if rel.endswith("/") else ""))
        h.update(path.read_bytes())
    version = h.hexdigest()[:12]
    sw = f"""/* Generated by scripts/build_site.py. Offline copy of the website. */
const CACHE = "palm-water-{version}";
const PRECACHE = {json.dumps(precache)};

self.addEventListener("install", (e) => {{
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, {{ cache: "reload" }})))).then(() => self.skipWaiting()));
}});

self.addEventListener("activate", (e) => {{
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("palm-water-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
}});

self.addEventListener("fetch", (e) => {{
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  // Map tiles and the map library are large: leave them to the browser's normal cache, not the offline copy.
  if (/\\/maps\\/|\\/assets\\/map\\/vendor\\//.test(new URL(req.url).pathname)) return;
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
      }}).catch(() => cached);
      return cached || fresh;
    }})
  );
}});
"""
    (SITE / "sw.js").write_text(sw, "utf-8")
    print(f"wrote site/sw.js (cache {version})")


if __name__ == "__main__":
    sys.exit(main())
