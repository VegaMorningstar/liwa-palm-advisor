"""Pull a meter reading out of a worker's message.

Accepts 6.2, 6,2, Arabic-Indic (٦٫٢), Extended Arabic-Indic used in Urdu (۶٫۲)
and Devanagari (६.२) digits. Plausible range comes from the meter (constants).
A likely missed decimal point (62 for 6.2) is offered back as a suggestion,
never accepted silently.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from advisor.constants import C

_DIGITS = {}
for zero in ("٠", "۰", "०"):  # Arabic-Indic, Extended Arabic-Indic, Devanagari
    for i in range(10):
        _DIGITS[chr(ord(zero) + i)] = str(i)
_TRANS = str.maketrans({**_DIGITS, "٫": ".", "٬": "", ",": "."})
_NUM = re.compile(r"\d+(?:\.\d+)?")


def normalise(text: str) -> str:
    return text.translate(_TRANS)


def first_number(text: str) -> float | None:
    m = _NUM.search(normalise(text))
    return float(m.group()) if m else None


@dataclass(frozen=True)
class Reading:
    value: float | None
    status: str            # ok | none | out_of_range | maybe_decimal
    suggestion: float | None = None


def reading(text: str) -> Reading:
    m = C()["meter"]
    v = first_number(text)
    if v is None:
        return Reading(None, "none")
    if m["plausible_min"] <= v <= m["plausible_max"]:
        return Reading(v, "ok")
    # Some meters show µS/cm (6200 = 6.2 mS/cm): offered back, never accepted silently.
    micro = _MICRO.search(text.lower())
    for f in ((1000,) if micro else (10, 1000)):
        s = v / f
        sure = micro or (float(v).is_integer() and (f == 10 or v >= 1000))   # 4+ digits can't be mS/cm
        if v > m["plausible_max"] and m["plausible_min"] <= s <= m["plausible_max"] and sure:
            return Reading(v, "maybe_decimal", round(s, 2))
    return Reading(v, "out_of_range")


_MICRO = re.compile(r"µs|μs|us/cm|micro|ميكرو|माइक्रो")
_HOURS = re.compile(r"hour|hr|ساع|घंट|घण्ट|گھنٹ")
_HALF = re.compile(r"half|نص|نصف|आधा|آدھ")


def minutes(text: str) -> float | None:
    """Usual valve time in minutes: "40", "40 min", "1 hour" (60), "1.5 hours" (90), "half an hour" (30)."""
    t = text.lower()
    v = first_number(t)
    if v is None:
        return 30.0 if _HALF.search(t) and _HOURS.search(t) else None
    return v * 60 if _HOURS.search(t) and v <= 10 else v


def all_numbers(text: str) -> list[float]:
    return [float(x) for x in _NUM.findall(normalise(text))]
