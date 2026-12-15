import hashlib
import hmac
import importlib.util
from pathlib import Path

from advisor import db
from advisor.bot import whatsapp

ROOT = Path(__file__).resolve().parents[1]


def test_signature():
    body = b'{"a":1}'
    sig = "sha256=" + hmac.new(b"secret", body, hashlib.sha256).hexdigest()
    assert whatsapp.valid_signature(body, sig, "secret")
    assert not whatsapp.valid_signature(body, sig, "other")
    assert not whatsapp.valid_signature(body, None, "secret")


def test_parse_webhook_kinds():
    msgs = [
        {"from": "971", "type": "text", "text": {"body": "6.2"}},
        {"from": "971", "type": "interactive", "interactive": {"type": "button_reply", "button_reply": {"id": "r_yes", "title": "Yes"}}},
        {"from": "971", "type": "interactive", "interactive": {"type": "list_reply", "list_reply": {"id": "lang_ur", "title": "اردو"}}},
        {"from": "971", "type": "image", "image": {"id": "M1"}},
        {"from": "971", "type": "audio", "audio": {"id": "M2", "voice": True}},
    ]
    out = whatsapp.parse_webhook({"entry": [{"changes": [{"value": {"messages": msgs}}]}]})
    assert [(m.kind, m.id or m.text) for _, m in out] == [
        ("text", "6.2"), ("button", "r_yes"), ("button", "lang_ur"), ("photo", "M1"), ("voice", "M2")]


def test_payload_limits():
    p = whatsapp.to_payload("971", {"type": "buttons", "body": "x", "buttons": [("a", "A" * 30), ("b", "B"), ("c", "C"), ("d", "D")]})
    btns = p["interactive"]["action"]["buttons"]
    assert len(btns) == 3 and len(btns[0]["reply"]["title"]) == 20
    p = whatsapp.to_payload("971", {"type": "list", "body": "x", "button": "Language · भाषा", "rows": [(str(i), "t" * 30) for i in range(12)]})
    rows = p["interactive"]["action"]["sections"][0]["rows"]
    assert len(rows) == 10 and len(rows[0]["title"]) == 24
    assert len(p["interactive"]["action"]["button"]) <= 20


def test_csv_import(tmp_path):
    spec = importlib.util.spec_from_file_location("imp", ROOT / "scripts" / "import_csv.py")
    imp = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(imp)
    con = db.connect(tmp_path / "t.db")
    con.execute("INSERT INTO farms(farm_id) VALUES ('farm_01')")
    f = tmp_path / "r.csv"
    f.write_text("farm_id,kind,date,value,depth,note\n"
                 "farm_01,water,2026-12-12,6.2,,\n"
                 "farm_01,soil,2026-12-12,3.1,0-30,\n"
                 "farm_01,water,2026-12-12,62,,typo\n"
                 "farm_09,water,2026-12-12,4,,\n", encoding="utf-8")
    ok, bad = imp.load(f, con)
    assert ok == 2 and len(bad) == 2


def test_media_payloads():
    from advisor.bot import whatsapp
    p = whatsapp.to_payload("1", {"type": "audio", "path": "/x.ogg", "body": ""}, "MID")
    assert p["type"] == "audio" and p["audio"] == {"id": "MID"}
    p = whatsapp.to_payload("1", {"type": "sticker", "name": "water.webp", "body": ""}, "S1")
    assert p["sticker"] == {"id": "S1"}
    for n in ("welcome.webp", "water.webp"):   # WhatsApp: animated stickers 512x512, <= 500 KB
        f = whatsapp.MEDIA_DIR / n
        assert f.stat().st_size <= 500 * 1024
        from PIL import Image
        assert Image.open(f).size == (512, 512)


def test_simulator_refuses_tunnel_traffic():
    from fastapi.testclient import TestClient
    from advisor.bot.app import app
    c = TestClient(app)
    assert c.get("/sim").status_code == 200
    assert c.get("/sim", headers={"cf-connecting-ip": "1.2.3.4"}).status_code == 403
    assert c.post("/sim/send", json={"text": "hi"}, headers={"x-forwarded-for": "1.2.3.4"}).status_code == 403
