"""Owner app: login, sessions, one owner never sees another's farm, nothing personal comes back, the chat runs the bot."""
from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import owner_demo

H = {"X-Owner": "1"}


@pytest.fixture()
def demo(tmp_path, monkeypatch):
    monkeypatch.setenv("PHONE_SALT", "test-salt")
    path = tmp_path / "owner.db"
    pw = owner_demo.build(path, "demo-pass-123")
    monkeypatch.setenv("ADVISOR_DB", str(path))
    import advisor.bot.app as appmod
    appmod = importlib.reload(appmod)
    return TestClient(appmod.app), pw


def login(c, name, pw):
    return c.post("/owner/api/login", json={"login": name, "password": pw}, headers=H)


def test_needs_login(demo):
    c, _ = demo
    for p in ("me", "farm", "advice", "alerts"):
        assert c.get("/owner/api/" + p).status_code == 401
    assert c.post("/owner/api/chat", json={"text": "hi"}, headers=H).status_code == 401


def test_login_and_farm(demo):
    c, pw = demo
    assert login(c, "demo", "wrong").status_code == 401
    r = login(c, "Demo ", pw["demo"])
    assert r.status_code == 200
    ck = r.headers["set-cookie"].lower()
    assert "httponly" in ck and "samesite=strict" in ck and "path=/owner" in ck
    f = c.get("/owner/api/farm").json()
    assert f["farm"] == "demo" and len(f["readings"]) == 12 and f["people"]["workers"] == 3
    assert [x["field"] for x in f["fields"] if x["weak"]] == ["3"]
    adv = c.get("/owner/api/advice").json()["advice"]
    assert len(adv) == 12 and all(a["to"] == "worker" and a["text"] for a in adv)
    assert any("dS/m" in a["text"] for a in adv)
    al = c.get("/owner/api/alerts").json()
    assert {x["kind"] for x in al["coming"]} == {"rain"}
    assert all(x["people"] == 3 for x in al["sent"]) and all("47" in x["text"] for x in al["sent"] if x["kind"] == "animals")


def test_owners_are_separate(demo):
    c, pw = demo
    login(c, "other-owner", pw["other-owner"])
    f = c.get("/owner/api/farm").json()
    assert f["farm"] == "other" and len(f["readings"]) == 1 and f["people"]["workers"] == 1
    assert c.get("/owner/api/advice").json()["advice"] == []
    assert c.get("/owner/api/alerts").json() == {"coming": [], "sent": []}
    assert c.get("/owner/api/farm?farm_id=farm_demo").json()["farm"] == "other"     # the farm comes from the session only


def test_nothing_personal_comes_back(demo):
    c, pw = demo
    login(c, "demo", pw["demo"])
    blob = json.dumps([c.get("/owner/api/" + p).json() for p in ("me", "farm", "advice", "alerts")])
    for bad in ("user_", "phone", "hash", "contact", "pw_", "scrypt"):
        assert bad not in blob


def test_post_needs_app_header_and_logout_ends_session(demo):
    c, pw = demo
    assert c.post("/owner/api/login", json={"login": "demo", "password": pw["demo"]}).status_code == 403
    login(c, "demo", pw["demo"])
    assert c.get("/owner/api/me").status_code == 200
    c.post("/owner/api/logout", headers=H)
    assert c.get("/owner/api/me").status_code == 401


def test_wrong_passwords_lock_the_login(demo):
    c, pw = demo
    for _ in range(5):
        login(c, "demo", "nope")
    assert login(c, "demo", pw["demo"]).status_code == 401


def test_chat_runs_the_bot_for_the_owners_farm(demo):
    c, pw = demo
    login(c, "demo", pw["demo"])
    r = c.post("/owner/api/chat", json={"kind": "text", "text": "5.2"}, headers=H).json()["replies"]
    assert r and all("path" not in m and "speak" not in m for m in r)
    assert any("5.2" in m.get("body", "") for m in r)


def test_app_files_and_headers(demo):
    c, _ = demo
    r = c.get("/owner/")
    assert r.status_code == 200 and "Owners' Circle" in r.text
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    m = c.get("/owner/manifest.webmanifest").json()
    assert m["scope"] == "./" and m["start_url"] == "./#farm" and m["display"] == "standalone"   # relative: the same files work inside the website; the installed app opens on the farm
    assert 'backend: "server"' in c.get("/owner/config.js").text                     # the server's copy uses the server
    assert c.get("/owner/api/farm").headers.get("cache-control") == "no-store"


def test_parallel_requests_share_the_connection_safely(demo):
    """The dashboard asks for advice and alerts at once; without the shared lock sqlite failed and the owner was signed out."""
    from concurrent.futures import ThreadPoolExecutor
    c, pw = demo
    login(c, "demo", pw["demo"])
    with ThreadPoolExecutor(8) as ex:
        codes = list(ex.map(lambda p: c.get(f"/owner/api/{p}").status_code, ["advice", "alerts", "farm", "me"] * 15))
    assert set(codes) == {200}


def test_advice_names_the_worker_by_number_only(demo):
    c, pw = demo
    login(c, "demo", pw["demo"])
    adv = c.get("/owner/api/advice").json()["advice"]
    assert {a["worker"] for a in adv} == {1, 2, 3} and {a["reads"] for a in adv} == {"hi", "ur", "bn"}
    assert not any(k in a for a in adv for k in ("user_id", "phone_hash", "phone"))


def test_boundary_saved_checked_and_kept_to_own_farm(demo):
    c, pw = demo
    login(c, "demo", pw["demo"])
    assert c.get("/owner/api/farm").json()["boundary"] is None
    sq = [[53.75, 23.12], [53.753, 23.12], [53.753, 23.123], [53.75, 23.123]]
    r = c.post("/owner/api/boundary", json={"ring": sq}, headers=H)
    assert r.status_code == 200 and 9 < r.json()["ha"] < 11          # about 300 m x 330 m
    assert c.get("/owner/api/farm").json()["boundary"]["ring"] == sq
    bow = [sq[0], sq[2], sq[1], sq[3]]                                # sides cross
    assert c.post("/owner/api/boundary", json={"ring": bow}, headers=H).status_code == 422
    far = [[10, 10], [10.01, 10], [10.01, 10.01]]                      # not in Liwa
    assert c.post("/owner/api/boundary", json={"ring": far}, headers=H).status_code == 422
    assert c.post("/owner/api/boundary", json={"ring": "x"}, headers=H).status_code == 422
    assert c.post("/owner/api/boundary", json={"ring": sq}).status_code == 403       # needs the app's header
    assert c.delete("/owner/api/boundary", headers=H).status_code == 200
    assert c.get("/owner/api/farm").json()["boundary"] is None
    c.post("/owner/api/logout", headers=H)
    assert c.post("/owner/api/boundary", json={"ring": sq}, headers=H).status_code == 401


def test_boundary_over_another_farms_line_warns_then_flags_both(demo):
    c, pw = demo
    sq = [[53.75, 23.12], [53.753, 23.12], [53.753, 23.123], [53.75, 23.123]]
    login(c, "demo", pw["demo"])
    assert c.post("/owner/api/boundary", json={"ring": sq}, headers=H).status_code == 200
    c.post("/owner/api/logout", headers=H)
    login(c, "other-owner", pw["other-owner"])
    half = [[53.7515, 23.12], [53.7545, 23.12], [53.7545, 23.123], [53.7515, 23.123]]       # half on the demo farm's line
    r = c.post("/owner/api/boundary", json={"ring": half}, headers=H)
    assert r.status_code == 409 and 4 < r.json()["detail"]["overlap_ha"] < 6
    assert "53.75" not in r.text and "demo" not in r.text.lower()                          # nothing about the other farm
    assert c.get("/owner/api/farm").json()["boundary"] is None                             # not saved without confirm
    r = c.post("/owner/api/boundary", json={"ring": half, "confirm": True}, headers=H)
    assert r.status_code == 200 and r.json()["overlap_ha"] > 4
    wall = [[53.753, 23.12], [53.756, 23.12], [53.756, 23.123], [53.753, 23.123]]           # shares only a wall: fine
    r = c.post("/owner/api/boundary", json={"ring": wall}, headers=H)
    assert r.status_code == 200 and r.json()["overlap_ha"] == 0
    c.post("/owner/api/boundary", json={"ring": half, "confirm": True}, headers=H)
    c.post("/owner/api/logout", headers=H)
    login(c, "demo", pw["demo"])
    assert c.get("/owner/api/farm").json()["boundary"]["overlap_ha"] > 4                  # the first owner sees a check is on


def test_farm_profile_is_marked_example_until_entered(tmp_path):
    from advisor import db as _db
    from advisor.owner import store as _store
    con = _db.connect(tmp_path / "p.db")
    _store.setup(con)
    p = _store.profile(con, "farm_x")
    assert p["example"] is True and p["palms"]["count"] > 0
    con.execute("INSERT INTO farm_profile(farm_id, data) VALUES (?, ?)", ("farm_x", '{"palms": {"count": 12}}'))
    assert _store.profile(con, "farm_x") == {"palms": {"count": 12}, "example": False}


def test_example_profile_counts_add_up():
    """The example farm's palm numbers agree with each other (they are also the numbers the 3D farm draws)."""
    from advisor.owner import store
    P = store.EXAMPLE_PROFILE["palms"]
    assert P["producing"] + P["young"] == P["count"]
    assert sum(n for _, n in P["varieties"]) == P["count"]
    assert P["count"] == 190 and store.EXAMPLE_PROFILE["papaya"]["count"] == 45
    assert dict(store.EXAMPLE_PROFILE["vegetables"]) == {"Tomato": 200, "Bell pepper": 160, "Aubergine": 120}


def test_example_season_moves_by_whole_years():
    from datetime import date

    from advisor.owner import store
    S = store.EXAMPLE_PROFILE["season"]
    assert store._season_now(S, date(2026, 12, 23)) is S
    later = store._season_now(S, date(2028, 3, 1))            # the 2027-28 season
    assert later["crops"][0]["planted"] == "2027-09-12" and later["jobs"][0][0] == "2027-12-28"
    assert later["crops"][1]["cycles"][1]["harvest"][0] == "2028-03-01"   # crops grown in two goes move too
    for c in S["crops"]:                                         # every window starts before it ends, after planting
        for w in [c, *c.get("cycles", [])]:
            for k in ("harvest", "pollination"):
                if k in w:
                    assert w[k][0] < w[k][1]
                    if k == "harvest" and "planted" in w: assert w["planted"] < w[k][0]


def test_demo_build_parts():
    """The website's server-free copy: the bot's browser copy is taken from the website between its marks, and its
    config says demo with every path relative to the copy's own folder."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("build_owner_demo", Path(__file__).resolve().parents[1] / "scripts" / "build_owner_demo.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    js = m.port()
    assert "export function create(S, J, opts = {})" in js and "function makeBot(opts = {})" in js and "const digit" in js
    assert 'backend: "demo"' in m.CONFIG and "../maps/liwa/" in m.CONFIG and "/owner/" not in m.CONFIG

