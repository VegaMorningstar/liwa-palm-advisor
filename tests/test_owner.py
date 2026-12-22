"""Owner app: login, sessions, one owner never sees another's farm, nothing personal comes back, the chat runs the bot."""
from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import owner_demo  # noqa: E402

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
    assert m["scope"] == "/owner/" and m["display"] == "standalone"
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
