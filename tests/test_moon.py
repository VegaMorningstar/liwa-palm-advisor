"""The hero's moon (site/assets/hero/moon.js) must match the real moon.

Checks the lit fraction against well-known new and full moons (total solar eclipse 8 Apr 2024 is a new moon; the
full moon of 23 Apr 2024 is at 23:49 UTC), the waxing/waning side, and that at sunset in Liwa a young crescent's bright
edge points down (towards the Sun that has just set), not up. Skipped when Node is not installed.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

MOD = Path(__file__).resolve().parents[1] / "site" / "assets" / "hero" / "moon.js"
node = shutil.which("node")
pytestmark = pytest.mark.skipif(node is None, reason="Node is not installed")


def run(iso: str):
    code = f"import * as m from {json.dumps(MOD.as_uri())};\nconsole.log(JSON.stringify(m.moonState(new Date({json.dumps(iso)}))));"
    return json.loads(subprocess.run([node, "--input-type=module", "-e", code], capture_output=True, text=True, check=True).stdout)


def test_new_moon_is_dark():
    assert run("2024-04-08T18:21:00Z")["k"] < 0.01


def test_full_moon_is_lit():
    assert run("2024-04-23T23:49:00Z")["k"] > 0.99


def test_quarters_are_half_lit_and_sides_differ():
    fq = run("2024-04-15T19:13:00Z")      # first quarter
    lq = run("2024-05-01T11:27:00Z")      # last quarter
    assert abs(fq["k"] - 0.5) < 0.05 and fq["waxing"] is True
    assert abs(lq["k"] - 0.5) < 0.05 and lq["waxing"] is False


def test_young_crescent_at_liwa_sunset_points_down():
    # two days after new moon, 15:00 UTC = 19:00 in the UAE, just after sunset: the bright edge faces the Sun, below the Moon
    m = run("2024-04-10T15:00:00Z")
    assert 0.02 < m["k"] < 0.12
    assert 90 < m["brightCW"] < 270, m          # in the lower half of the disc, not the upper


def test_waning_crescent_before_dawn_points_down_and_to_the_left():
    # 04:30 in the UAE on 4 May 2024: facing east (north on the left), the Sun is still below the horizon to the left
    m = run("2024-05-04T00:30:00Z")
    assert m["waxing"] is False and 0.1 < m["k"] < 0.35
    assert 180 < m["brightCW"] < 300, m
