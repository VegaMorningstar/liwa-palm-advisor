"""Load every engine constant from data/fao_constants.yaml (each one has its source there)."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


@lru_cache(maxsize=1)
def load() -> dict:
    return yaml.safe_load((ROOT / "data" / "fao_constants.yaml").read_text("utf-8"))


def C() -> dict:  # short alias
    return load()
