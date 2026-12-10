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
    if v > m["plausible_max"] and float(v).is_integer():
        s = v / 10
        if m["plausible_min"] <= s <= m["plausible_max"]:
            return Reading(v, "maybe_decimal", s)
    return Reading(v, "out_of_range")


def all_numbers(text: str) -> list[float]:
    return [float(x) for x in _NUM.findall(normalise(text))]
