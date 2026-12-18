"""Read a bot message aloud: text -> OGG/Opus voice note that WhatsApp plays inline.

Engine 1 (natural, human-sounding): Microsoft neural voices through the edge-tts package (online, no key).
  en -> Ava (American English), ar -> Fatima (Emirati Arabic), hi -> Swara, ur -> Uzma (Urdu),
  bn -> Nabanita (Bangladesh), ml -> Sobhana, ps -> Latifa (Afghanistan), fil -> Blessica (Tagalog),
  ta -> Pallavi, te -> Shruti, ne -> Hemkala.
  Only the bot's own message text is sent (no name, no phone number). Read a little slower than default.
Engine 2 (fallback, offline): the macOS `say` voices, robotic but always there.
  en -> Samantha, hi -> Lekha, ar -> Majed. No Urdu voice: Urdu users then hear the Hindi text.
  No voice for the other languages: those users are told voice is not available.
Then ffmpeg to Opus. With neither engine, speak() returns None and the bot says voice is not available.
Files are cached by a hash of (voice, text), so the same message is made once.
WhatsApp Cloud API audio: audio/ogg with the Opus codec, mono (media docs).
"""
from __future__ import annotations

import hashlib
import re
import shutil
import subprocess
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
CACHE = ROOT / ".cache" / "voice"
NEURAL = {"en": "en-US-AvaNeural", "ar": "ar-AE-FatimaNeural", "hi": "hi-IN-SwaraNeural", "ur": "ur-PK-UzmaNeural",
          "bn": "bn-BD-NabanitaNeural", "ml": "ml-IN-SobhanaNeural", "ps": "ps-AF-LatifaNeural",
          "fil": "fil-PH-BlessicaNeural",
          "ta": "ta-IN-PallaviNeural", "te": "te-IN-ShrutiNeural", "ne": "ne-NP-HemkalaNeural"}
NEURAL_RATE = "-8%"                          # a touch slower than normal speech, for clarity on a farm
VOICES = {"en": "Samantha", "hi": "Lekha", "ar": "Majed"}
RATE = {"en": 165, "hi": 160, "ar": 150}     # words per minute: a little slower than default, for clarity
STOP = {"hi": "।", "bn": "।", "ne": "।", "ur": "۔", "ar": ".", "en": "."}


def neural_available() -> bool:
    try:
        import edge_tts  # noqa: F401
    except ImportError:
        return False
    return bool(shutil.which("ffmpeg"))


def voice_lang(lang: str) -> str:
    """Language whose text is spoken for this user. Urdu has a neural voice; offline, Urdu users hear Hindi."""
    return "hi" if lang == "ur" and not neural_available() else lang


def clean(text: str) -> str:
    """Drop emoji, links and WhatsApp *bold* marks so the voice reads only words and numbers."""
    text = re.sub(r"https?://\S+", "", text)
    text = text.replace("*", "").replace("_", " ")
    text = "".join(ch for ch in text if unicodedata.category(ch) not in ("So", "Sk", "Cs") and ch not in "️‍")
    text = re.sub(r"[ \t]+", " ", text)
    return "\n".join(line.strip() for line in text.splitlines() if line.strip())


def _sentences(words: str, lang: str) -> str:
    """End every line with a full stop so the voice pauses between lines like a person reading."""
    out = []
    for line in words.splitlines():
        line = line.strip(" :")
        if line and line[-1] not in ".!?؟।۔":
            line += STOP.get(lang, ".")
        out.append(line)
    return " ".join(out)


def _neural(text: str, lang: str, mp3: Path) -> bool:
    import asyncio
    import edge_tts
    start = time.monotonic()
    while time.monotonic() - start < 30:      # the service drops a request now and then: ask again before giving up
        try:
            asyncio.run(asyncio.wait_for(edge_tts.Communicate(text, NEURAL[lang], rate=NEURAL_RATE).save(str(mp3)), 25))
            if mp3.exists() and mp3.stat().st_size > 1000:
                return True
        except Exception:   # offline, service change, timeout
            time.sleep(1)
    return False            # fall back to the macOS voice


_making: dict[str, threading.Lock] = {}
_guard = threading.Lock()
_ahead = ThreadPoolExecutor(3, thread_name_prefix="voice")


def prepare(text: str, lang: str) -> None:
    """Make the voice note in the background as soon as the message is sent, so that 🔊 Listen answers at once."""
    _ahead.submit(speak, text, lang)


def speak(text: str, lang: str) -> Path | None:
    """The voice note for a text, made once: whoever asks while it is being made waits for the same file."""
    with _guard:
        lock = _making.setdefault(f"{lang}|{text}", threading.Lock())
        if len(_making) > 500:
            _making.pop(next(iter(_making)))
    if not lock.acquire(timeout=25):        # still being made: better an honest "not now" than a long silence
        return None
    try:
        return _speak(text, lang)
    finally:
        lock.release()


def available() -> bool:
    return bool(shutil.which("say") and shutil.which("ffmpeg"))


def _speak(text: str, lang: str) -> Path | None:
    """Return the path of an .ogg voice note for text, or None if it cannot be made here."""
    words = clean(text)
    if not words:
        return None
    CACHE.mkdir(parents=True, exist_ok=True)
    if lang in NEURAL and neural_available():
        spoken = _sentences(words, lang)
        key = hashlib.sha256(f"{NEURAL[lang]}|{NEURAL_RATE}|{spoken}".encode()).hexdigest()[:20]
        out = CACHE / f"{key}.ogg"
        if out.exists():
            return out
        mp3 = CACHE / f"{key}.mp3"
        try:
            if _neural(spoken, lang, mp3) and _to_opus(mp3, out):
                return out
        finally:
            mp3.unlink(missing_ok=True)
    lang = "hi" if lang == "ur" else lang      # offline fallback has no Urdu voice
    if lang not in VOICES or not available():
        return None
    key = hashlib.sha256(f"{VOICES[lang]}|{RATE[lang]}|{words}".encode()).hexdigest()[:20]
    out = CACHE / f"{key}.ogg"
    if out.exists():
        return out
    aiff = CACHE / f"{key}.aiff"
    try:
        subprocess.run(["say", "-v", VOICES[lang], "-r", str(RATE[lang]), "-o", str(aiff), words],
                       check=True, timeout=60, capture_output=True)
        return out if _to_opus(aiff, out) else None
    except (subprocess.SubprocessError, OSError):
        return None
    finally:
        aiff.unlink(missing_ok=True)


def _to_opus(src: Path, out: Path) -> bool:
    try:
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", "48000",
                        "-c:a", "libopus", "-b:a", "32k", str(out)], check=True, timeout=60, capture_output=True)
        return True
    except (subprocess.SubprocessError, OSError):
        return False
