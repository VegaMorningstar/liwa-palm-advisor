"""The desert locust level for our region, read from FAO's monthly bulletin (Locust Watch, Desert Locust Information Service).

FAO grades each region CALM, CAUTION, THREAT or DANGER. The United Arab Emirates belongs to the Central Region. The bot
passes a warning on from THREAT ("threat to crops"), or when the bulletin's situation text names the UAE.
"""
from __future__ import annotations

import io
import re
from dataclasses import dataclass

import httpx

PAGE = "https://www.fao.org/locust-watch/information/bulletin/en"
LEVELS = ("CALM", "CAUTION", "THREAT", "DANGER")


@dataclass(frozen=True)
class Bulletin:
    number: int
    level: str
    names_uae: bool

    @property
    def warn(self) -> bool:
        return LEVELS.index(self.level) >= 2 or (self.names_uae and self.level != "CALM")


def parse(text: str) -> Bulletin:
    """Raises ValueError when the bulletin does not look as expected: no level is ever assumed."""
    t = re.sub(r"\s+", " ", text)
    level = re.search(r"CENTRAL REGION: ?(" + "|".join(LEVELS) + r")\b(.*?)EASTERN REGION", t)
    number = re.search(r"Desert Locust Bulletin No\. ?(\d+)", t)
    if not level or not number:
        raise ValueError("the locust bulletin's layout has changed")
    return Bulletin(int(number.group(1)), level.group(1), bool(re.search(r"\bUAE\b|United Arab Emirates", level.group(2))))


def latest() -> Bulletin:
    from pypdf import PdfReader
    h = {"User-Agent": "Mozilla/5.0"}
    page = httpx.get(PAGE, headers=h, follow_redirects=True, timeout=60)
    page.raise_for_status()
    link = re.search(r"https://openknowledge\.fao\.org/server/api/core/bitstreams/[0-9a-f-]+/content", page.text)
    if not link:
        raise ValueError("no bulletin link on the Locust Watch page")
    pdf = httpx.get(link.group(0), headers=h, follow_redirects=True, timeout=120)
    pdf.raise_for_status()
    return parse(" ".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(pdf.content)).pages))
