"""Pull a meter reading out of a worker's message.

Accepts 6.2, 6,2, Arabic-Indic (٦٫٢), Extended Arabic-Indic used in Urdu and Pashto
(۶٫۲), Devanagari (६.२), Bengali (৬.২) Malayalam, Tamil and Telugu digits. Plausible range comes from the meter (constants).
A likely missed decimal point (62 for 6.2) is offered back as a suggestion,
never accepted silently.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from advisor.constants import C

_DIGITS = {}
for zero in ("٠", "۰", "०", "০", "൦", "௦", "౦"):  # Arabic-Indic, its Urdu/Pashto form, Devanagari, Bengali, Malayalam, Tamil, Telugu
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


UNITS = ("ds_m", "us_cm", "ppm")        # order of the three buttons
_DIGITS_ONLY = str.maketrans({**_DIGITS, "٫": ".", "٬": ""})
_SIGNED = re.compile(r"(?<![\d.])([-−–])?(\d+(?:\.\d+)?)")
_THOUSANDS = re.compile(r"(?<=\d),(?=\d{3}(?!\d))")


@dataclass(frozen=True)
class Water:
    """A water reading in the unit the farmer picked, and the same reading in dS/m.
    status: ok | none | zero (0 or negative) | too_long (7+ digits) | high / low (outside the plausible
    range once converted: ask the farmer to check the unit, never refuse or accept silently)."""
    raw: str | None
    ec: float | None
    status: str


def water(text: str, unit: str) -> Water:
    """The farmer's typed number, converted to dS/m with the unit they chose (exact decimal arithmetic:
    5.2 dS/m, 5200 µS/cm and 2600 ppm all give the same float as typing 5.2)."""
    from decimal import Decimal
    m = C()["meter"]
    t = text.translate(_DIGITS_ONLY)
    if unit != "ds_m":
        t = _THOUSANDS.sub("", t)          # 5,200 µS/cm is five thousand two hundred, not 5.2
    t = t.replace(",", ".")                # 6,2 dS/m is six point two
    hit = _SIGNED.search(t)
    if not hit:
        return Water(None, None, "none")
    sign, num = hit.groups()
    raw = num.lstrip("0") or "0"
    raw = "0" + raw if raw.startswith(".") else raw
    if len(raw.split(".")[0]) > m["max_digits"]:
        return Water(raw, None, "too_long")
    d = Decimal(raw) * Decimal(m["units"][unit])
    if sign or d <= 0:
        return Water(("-" if sign else "") + raw, None, "zero")
    ec = float(d)
    if ec > m["plausible_max"]:
        return Water(raw, ec, "high")
    if ec < m["plausible_min"]:
        return Water(raw, ec, "low")
    return Water(raw, ec, "ok")


_MICRO = re.compile(r"µs|μs|us/cm|micro|ميكرو|माइक्रो|মাইক্রো|മൈക്രോ|مایکرو")
_HOURS = re.compile(r"hour|hr|ساع|घंट|घण्ट|گھنٹ|ঘণ্ট|ঘন্ট|മണിക്കൂ|மணி|గంట")
_HALF = re.compile(r"half|نص|نصف|आधा|آدھ|আধ|অর্ধ|അര|نیم|அரை|అర")


def minutes(text: str) -> float | None:
    """Usual valve time in minutes: "40", "40 min", "1 hour" (60), "1.5 hours" (90), "half an hour" (30)."""
    t = text.lower()
    v = first_number(t)
    if v is None:
        return 30.0 if _HALF.search(t) and _HOURS.search(t) else None
    return v * 60 if _HOURS.search(t) and v <= 10 else v


def all_numbers(text: str) -> list[float]:
    return [float(x) for x in _NUM.findall(normalise(text))]
