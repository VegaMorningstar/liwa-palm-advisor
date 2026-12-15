"""Read a bot message aloud: text -> OGG/Opus voice note that WhatsApp plays inline.

Engine: the macOS `say` voices installed on the machine running the bot, then ffmpeg to Opus.
  en -> Samantha, hi -> Lekha, ar -> Majed.
  ur -> there is no Urdu voice, so the Hindi text is read by Lekha. Spoken Urdu and Hindi are
        largely the same everyday language; the written scripts differ. Flagged for native review.
On a server without `say`, speak() returns None and the bot says voice is not available.
Files are cached by a hash of (voice, text), so the same message is made once.
WhatsApp Cloud API audio: audio/ogg with the Opus codec, mono (media docs).
"""
from __future__ import annotations

import hashlib
import re
import shutil
import subprocess
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
CACHE = ROOT / ".cache" / "voice"
VOICES = {"en": "Samantha", "hi": "Lekha", "ar": "Majed"}
RATE = {"en": 165, "hi": 160, "ar": 150}     # words per minute: a little slower than default, for clarity


def voice_lang(lang: str) -> str:
    """Language whose text is spoken for this user (Urdu users hear the Hindi text)."""
    return "hi" if lang == "ur" else lang


def clean(text: str) -> str:
    """Drop emoji, links and WhatsApp *bold* marks so the voice reads only words and numbers."""
    text = re.sub(r"https?://\S+", "", text)
    text = text.replace("*", "").replace("_", " ")
    text = "".join(ch for ch in text if unicodedata.category(ch) not in ("So", "Sk", "Cs") and ch not in "️‍")
    text = re.sub(r"[ \t]+", " ", text)
    return "\n".join(line.strip() for line in text.splitlines() if line.strip())


def available() -> bool:
    return bool(shutil.which("say") and shutil.which("ffmpeg"))


def speak(text: str, lang: str) -> Path | None:
    """Return the path of an .ogg voice note for text, or None if it cannot be made here."""
    lang = voice_lang(lang)
    if lang not in VOICES or not available():
        return None
    words = clean(text)
    if not words:
        return None
    key = hashlib.sha256(f"{VOICES[lang]}|{RATE[lang]}|{words}".encode()).hexdigest()[:20]
    out = CACHE / f"{key}.ogg"
    if out.exists():
        return out
    CACHE.mkdir(parents=True, exist_ok=True)
    aiff = CACHE / f"{key}.aiff"
    try:
        subprocess.run(["say", "-v", VOICES[lang], "-r", str(RATE[lang]), "-o", str(aiff), words],
                       check=True, timeout=60, capture_output=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(aiff), "-ac", "1", "-ar", "48000",
                        "-c:a", "libopus", "-b:a", "32k", str(out)], check=True, timeout=60, capture_output=True)
    except (subprocess.SubprocessError, OSError):
        return None
    finally:
        aiff.unlink(missing_ok=True)
    return out
