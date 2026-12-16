"""The website glossary: every short form and unit in the English texts has an entry, in every language."""
import json
import re
from pathlib import Path

I18N = Path(__file__).resolve().parents[1] / "site" / "i18n"
SITE = {p.stem: json.loads(p.read_text("utf-8")) for p in I18N.glob("*.json")}

# Not glossary words: names, file types, places, commands the bot understands, keys, and words in capitals for emphasis.
PLAIN = {"AI", "AM", "PM", "UAE", "UN", "US", "EU", "ID", "IDS", "OK", "QR", "PDF", "PNG", "CSV", "GPS", "JS", "GL", "ESA", "WAM", "AWS", "HTML", "SVG",
         "HELP", "LISTEN", "LAST", "MY", "FARM", "FLOW", "EVEN", "SOIL", "UNITS", "STOP", "LANGUAGE", "CANCEL", "DEMO1", "DLR", "COPERNICUS", "SIMULATED", "SIL", "SA", "II", "III"}


def texts(obj, path=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from texts(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for v in obj:
            yield from texts(v, path)
    elif isinstance(obj, str):
        yield path, re.sub(r"<[^>]+>|\{\w+\}|https?://\S+", " ", obj)


def forms(lang):
    return {f.lower() for t in SITE[lang]["gl"]["terms"] for f in t["alt"].split("|")}


def test_every_short_form_and_unit_is_in_the_glossary():
    known = " ".join(forms("en"))
    missing = {}
    for path, text in texts(SITE["en"]):
        if path.startswith((".gl", ".chat", ".wa", ".pwa")) or ".src" in path or ".problem.numbers" in path:
            continue
        for word in re.findall(r"\b[A-Z][A-Z0-9]+\b|\b\w+/(?:cm|m)\b|ppm", text):
            if word not in PLAIN and word.lower() not in known:
                missing.setdefault(word, path)
    assert not missing, f"add these to gl.terms in site/i18n/*.json: {missing}"


def test_terms_match_in_every_language():
    en = [(t["id"], t["g"]) for t in SITE["en"]["gl"]["terms"]]
    assert len(en) == len(dict(en))
    for lang, d in SITE.items():
        assert [(t["id"], t["g"]) for t in d["gl"]["terms"]] == en, lang
        assert set(d["gl"]["groups"]) == {g for _, g in en}, lang
        for t in d["gl"]["terms"]:
            assert t["t"] and t["d"] and all(t["alt"].split("|")), (lang, t["id"])
