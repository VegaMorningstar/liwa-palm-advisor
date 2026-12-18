"""Audio descriptions for the animated and playable sections, in all four languages.

One source for both what you hear and what you read: each narration is put together from strings the
site already shows (site/i18n/<lang>.json) plus a few linking sentences under "ad". The website build
(build_site.py) prints the transcript next to a plain <audio> player at the start of the section.

Tracks:
  jr    the 3D journey on the proof page, including the fork in the root zone (chapter 4)
  anim  the before/after animation on the how-it-works page
  bot   the WhatsApp bot demo on the how-it-works page

Make or refresh the audio (needs network; uses the edge-tts package, no account):
  python3 -m venv /tmp/tts && /tmp/tts/bin/pip install edge-tts
  /tmp/tts/bin/python scripts/audio_desc.py            # only tracks whose text changed
  /tmp/tts/bin/python scripts/audio_desc.py --force    # all tracks

The voices are computer-generated and the page says so. A manifest stores a hash of each text, so the
build only shows a player when the audio still matches the transcript (otherwise the transcript alone).
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
AUDIO = SITE / "assets" / "audio"
MANIFEST = AUDIO / "manifest.json"
TRACKS = ("jr", "anim", "bot")
LANGS = ("en", "hi", "ar", "ur")
VOICES = {"en": "en-US-AvaNeural", "hi": "hi-IN-SwaraNeural", "ar": "ar-AE-FatimaNeural", "ur": "ur-PK-UzmaNeural"}
RATE = "-6%"  # a little slower than the default, for listeners in a second language


def _plain(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s)).strip()


def _sentence(t: str, p: str) -> str:
    """'Title' + 'text' as one spoken line: the title ends with a full stop in the right script."""
    t = _plain(t).rstrip(".।۔")
    stop = {"ar": ".", "ur": "۔", "hi": "।"}.get(_LANG, ".")
    return f"{t}{stop} {_plain(p)}"


_LANG = "en"


def narration(d: dict, track: str, lang: str) -> list[str]:
    """The paragraphs of one track, in the order they are spoken."""
    global _LANG
    _LANG = lang
    jr, ad = d["jr"], d["ad"]
    if track == "jr":
        return [_plain(jr["sub"]),
                "1 · " + _sentence(jr["e0_t"], jr["e0_p"]),
                "2 · " + _sentence(jr["e1_t"], "20× " + jr["e1_p"]),
                "3 · " + _sentence(jr["c0_t"], "7,204 " + jr["c0_p"]),
                "4 · " + _sentence(jr["c1_t"], "38% " + jr["c1_p"]),
                "5 · " + _sentence(jr["c2_t"], jr["c2_p"]),
                "6 · " + _sentence(jr["c3_t"], ad["fork"])]
    if track == "anim":
        return [_plain(d["anim"]["aria"]), _plain(d["anim"]["illus"])]
    if track == "bot":
        return [_plain(ad["bot_intro"])] + [f"{i} · " + _sentence(c["t"], c["p"]) for i, c in enumerate(d["wa"]["chapters"], 1)]
    raise KeyError(track)


def text_hash(paras: list[str], lang: str) -> str:
    return hashlib.sha256((VOICES[lang] + RATE + "\n".join(paras)).encode()).hexdigest()[:16]


def manifest() -> dict:
    return json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {}


def player(d: dict, track: str, lang: str, base: str, man: dict) -> str:
    """The markup at the start of a section: label, player (when the audio is current) and transcript."""
    ad = d["ad"]
    paras = narration(d, track, lang)
    entry = man.get(f"{lang}/{track}")
    ok = entry and entry["hash"] == text_hash(paras, lang) and (AUDIO / lang / f"{track}.mp3").exists()
    tid = f"ad-{track}"
    secs = int(entry["secs"]) if ok else 0
    icon = '<svg aria-hidden="true"><use href="#i-audio"/></svg>'
    if ok:
        head = (f'<p class="ad-t" id="{tid}-t">{icon}{html.escape(ad["label"])}'
                f' <span class="ad-len" dir="ltr">{secs // 60}:{secs % 60:02d}</span>'
                f' <span class="ad-voice">· {html.escape(ad["voice"])}</span></p>')
    else:  # no current audio: the transcript alone, open
        head = f'<p class="ad-t" id="{tid}-t">{icon}{html.escape(ad["label"])}</p>'
    audio = (f'<audio controls preload="none" aria-labelledby="{tid}-t" src="{base}assets/audio/{lang}/{track}.mp3?h={entry["hash"]}"></audio>'
             if ok else "")
    body = "".join(f"<p>{html.escape(p)}</p>" for p in paras)
    tx = (f'<details class="ad-tx"><summary>{html.escape(ad["tx"])}</summary>{body}</details>' if ok
          else f'<div class="ad-tx">{body}</div>')
    return f'<div class="ad" id="{tid}">{head}{audio}{tx}</div>'


def synth(paras: list[str], lang: str, out: Path) -> float:
    """Speak the paragraphs with edge-tts, then make a small mono MP3 with ffmpeg. Returns seconds."""
    import asyncio
    import edge_tts  # only needed here, not by the website build

    raw = out.with_suffix(".raw.mp3")
    text = "\n\n".join(paras)
    asyncio.run(edge_tts.Communicate(text, VOICES[lang], rate=RATE).save(str(raw)))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(raw), "-ac", "1", "-ar", "22050",
                    "-b:a", "32k", "-map_metadata", "-1", str(out)], check=True)
    raw.unlink()
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)],
                           capture_output=True, text=True, check=True)
    return float(probe.stdout.strip())


def main(argv: list[str]) -> int:
    force = "--force" in argv
    man = manifest()
    for lang in LANGS:
        d = json.loads((SITE / "i18n" / f"{lang}.json").read_text("utf-8"))
        (AUDIO / lang).mkdir(parents=True, exist_ok=True)
        for track in TRACKS:
            paras = narration(d, track, lang)
            h = text_hash(paras, lang)
            key = f"{lang}/{track}"
            out = AUDIO / lang / f"{track}.mp3"
            if not force and man.get(key, {}).get("hash") == h and out.exists():
                continue
            secs = synth(paras, lang, out)
            man[key] = {"hash": h, "secs": round(secs, 1), "voice": VOICES[lang]}
            print(f"{key}: {secs:.0f} s, {out.stat().st_size // 1024} KB")
    MANIFEST.write_text(json.dumps(man, indent=2, sort_keys=True) + "\n", "utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
