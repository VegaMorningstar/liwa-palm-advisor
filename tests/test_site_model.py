"""The website's root-zone model (scripts/3d/model.js) must give the same numbers as the engine.

Runs model.js in Node and compares it with src/advisor/engine (rootzone and salinity). Skipped when
Node is not installed.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from advisor.engine import rootzone, salinity

MODEL = Path(__file__).resolve().parents[1] / "scripts" / "3d" / "model.js"
node = shutil.which("node")
pytestmark = pytest.mark.skipif(node is None, reason="Node is not installed")

ECWS = [0.5, 1.0, 2.0, 2.7, 3.5, 4.5, 6.2, 7.3, 9.0, 11.9, 12.0, 15.0]


def run_js(code: str):
    src = f"import * as m from {json.dumps(MODEL.as_uri())};\n{code}"
    out = subprocess.run([node, "--input-type=module", "-e", src], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_table3_matches_engine():
    js = run_js("console.log(JSON.stringify(m.TABLE3))")
    py = rootzone.table3()
    for (lf, applied, x), row in zip(js, py):
        assert lf == pytest.approx(row["lf"])
        assert applied == pytest.approx(row["applied_pct_of_et"], abs=0.05)
        assert x == pytest.approx(row["x"])


def test_advisor_water_matches_engine():
    js = run_js(f"console.log(JSON.stringify({json.dumps(ECWS)}.map(e => m.advisorWater(e))))")
    for ecw, a in zip(ECWS, js):
        b = salinity.band(ecw)
        assert a["band"] == b
        assert a["refer"] == (b >= 4)
        if 1 <= b <= 3:
            lea = salinity.leaching(ecw, "flood")
            assert a["pct"] == lea.pct
            assert a["capped"] == lea.capped
        if b == 0:
            assert a["pct"] == 0
