"""The farm mission's advice (site/assets/mission/advise.js) must equal the Python engine on every reading.

The mission is a new way to show the real advice, never a second source of it. Runs the JS module in Node over
every reading 0.1..20 mS/cm (0.1 steps), every irrigation method, with and without standing water, and compares
the action code, band, % change and minutes with advisor.engine. Skipped when Node is not installed.
"""
import json
import shutil
import subprocess
from datetime import date
from pathlib import Path

import pytest

from advisor.engine import advice as eng

MOD = Path(__file__).resolve().parents[1] / "site" / "assets" / "mission" / "advise.js"
node = shutil.which("node")
pytestmark = pytest.mark.skipif(node is None, reason="Node is not installed")

READINGS = [round(0.1 * i, 1) for i in range(1, 201)]
METHODS = ["drip", "bubbler", "basin", "flood"]


def js_all():
    code = (f"import * as m from {json.dumps(MOD.as_uri())};\n"
            f"const R={json.dumps(READINGS)}, M={json.dumps(METHODS)}, out=[];\n"
            "for (const ec of R) for (const me of M) for (const p of [false, true]) {"
            " const a = m.advise(ec, me, p); out.push([ec, me, p, a.code, a.band, a.pct, m.doseMinutes(60, a.pct)]); }\n"
            "console.log(JSON.stringify(out));")
    return json.loads(subprocess.run([node, "--input-type=module", "-e", code], capture_output=True, text=True, check=True).stdout)


def test_mission_advice_equals_engine():
    today = date(2026, 12, 13)
    bad = []
    for ec, method, pools, code, band, pct, minutes in js_all():
        a = eng.pick(eng.FarmWeek(today=today, method=method, last_reading_ec=ec, last_reading_date=today,
                                  pools=pools, usual_minutes=60))
        # the engine's STEADY/REFER/DRAIN carry pct 0; LEACH carries the rounded, capped %
        want = (a.code, a.band, a.pct, a.minutes if a.minutes is not None else 60)
        got = (code, band, pct, minutes if code in {"LEACH", "STEADY"} else 60)
        if want != got:
            bad.append((ec, method, pools, want, got))
    assert not bad, bad[:5]


def test_try_a_reading_copy_in_app_js_equals_engine():
    """site/assets/app.js keeps its own copy of the rule for the Try-a-reading tool; it must not drift either."""
    src = (MOD.parents[1] / "app.js").read_text()
    a, b = src.index("const EDGES"), src.index("/* ----", src.index("function advise("))
    body = src[a:b]
    code = (f"{body}\nconst R={json.dumps(READINGS)}, M={json.dumps(METHODS)}, out=[];\n"
            "for (const ec of R) for (const me of M) for (const p of [false,true]) { const x = advise(ec, me, p); out.push([ec, me, p, x.code, x.band, x.pct||0]); }\n"
            "console.log(JSON.stringify(out));")
    got = json.loads(subprocess.run([node, "-e", code], capture_output=True, text=True, check=True).stdout)
    today = date(2026, 12, 13)
    for ec, method, pools, c, band, pct in got:
        e = eng.pick(eng.FarmWeek(today=today, method=method, last_reading_ec=ec, last_reading_date=today, pools=pools))
        assert (e.code, e.band, e.pct) == (c, band, pct), (ec, method, pools)
