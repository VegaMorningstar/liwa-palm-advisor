"""Write the owner app's server-free demo into the website: site/owner-app/.

The website is static (GitHub Pages), so this copy of the owner app runs with no server at all:
  * the app's own files, unchanged (src/advisor/owner/static), with a config.js that says backend "demo";
  * demo/data.json: the demo farm's data, exactly as the server answers it. A fresh demo database is made
    (scripts/owner_demo.py: made-up farm, example data only), the real app is run on it in this process, and
    each answer the app asks for is saved (who is logged in, the farm, the advice and the weather warnings in English and Arabic);
  * demo/port.js: the bot's browser copy, taken from the website's own (site/assets/app.js, between the bot-port marks),
    so the demo Jamal is the same tested copy the Use the bot page runs (scripts/demo_parity.py checks it against the real bot).
The public map, the bot's words and its stickers are not copied: config.js points at the website's own files.

The switch to a real server (owner logins, each farm's own data, the real bot) is config.js on the server's copy,
which already says backend "server": host the app on the server and point the website at it (OWNER_APP in build_site.py).

  .venv/bin/python scripts/build_owner_demo.py        (then commit site/owner-app/)
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "src" / "advisor" / "owner" / "static"
OUT = ROOT / "site" / "owner-app"           # site/owner/ is an old redirect the site build keeps
SKIP = {"dev.html", "dev.js"}               # local 3D test pages, never published

CONFIG = """/* The owner app's one switch (see the server's copy for both settings). This is the website's copy: no server.
   The demo farm's data was saved from the server when the website was built (scripts/build_owner_demo.py), the login is
   demo / demo, and Jamal is the bot's browser copy. The public map, the bot's words and stickers are the website's own files. */
window.OWNER_CFG = {
  backend: "demo",
  public: { maps: "../maps/liwa/", vendor: "../assets/map/vendor/", dash: "../dash/" },
  demo: { data: "demo/data.json", port: "demo/port.js", bot: "../assets/bot/bot.json", media: "../assets/bot/" }
};
"""


def snapshot() -> dict:
    """Run the real owner app on a fresh demo database and keep its answers."""
    sys.path.insert(0, str(ROOT / "src"))
    sys.path.insert(0, str(ROOT / "scripts"))
    tmp = Path(tempfile.mkdtemp(prefix="owner-demo-"))
    path = tmp / "owner_demo.db"
    import owner_demo

    owner_demo.build(path, "demo")
    os.environ["ADVISOR_DB"] = str(path)
    os.environ.setdefault("PHONE_SALT", "owner-demo-build")
    from fastapi.testclient import TestClient

    from advisor.bot.app import app

    out = {}
    with TestClient(app, base_url="http://localhost") as c:
        h = {"X-Owner": "1"}
        r = c.post("/owner/api/login", json={"login": "demo", "password": "demo"}, headers=h)
        r.raise_for_status()
        for key, url in [("me", "me"), ("farm", "farm"), ("advice_en", "advice?lang=en"), ("advice_ar", "advice?lang=ar"),
                         ("alerts_en", "alerts?lang=en"), ("alerts_ar", "alerts?lang=ar")]:
            r = c.get("/owner/api/" + url)
            r.raise_for_status()
            out[key] = r.json()
    shutil.rmtree(tmp, ignore_errors=True)
    return out


def port() -> str:
    """The bot's browser copy, from the website's app.js, as a module."""
    src = (ROOT / "site" / "assets" / "app.js").read_text("utf-8")
    m = re.search(r"// bot-port:start\n(.*?)\n\s*// bot-port:end", src, re.DOTALL)
    if not m:
        raise SystemExit("site/assets/app.js: the bot-port marks are missing")
    helpers = re.search(r"\n(\s*const ZEROS = .*?\n\s*const digit = .*?\n)", src, re.DOTALL)
    return ("/* The bot's browser copy, for the owner app's server-free demo. Written by scripts/build_owner_demo.py from\n"
            "   site/assets/app.js (between the bot-port marks): do not edit here. */\n"
            "const fill = (s, v) => s.replace(/\\{(\\w+)\\}/g, (_, k) => v[k]);\n"
            + "\n".join(l.strip() for l in helpers.group(1).strip().splitlines()) + "\n"
            "export function create(S, J, opts = {}) {\n" + m.group(1) + "\n  return makeBot(opts);\n}\n")


def main() -> None:
    data = snapshot()
    if OUT.exists():
        if not (OUT / "demo" / "port.js").exists():          # only ever clear a folder this script wrote
            raise SystemExit(f"{OUT} exists and was not written by this script: not touching it")
        shutil.rmtree(OUT)
    shutil.copytree(STATIC, OUT, ignore=lambda d, names: [n for n in names if n in SKIP or n == "__pycache__"])
    (OUT / "config.js").write_text(CONFIG, "utf-8")
    (OUT / "demo").mkdir()
    (OUT / "demo" / "data.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), "utf-8")
    (OUT / "demo" / "port.js").write_text(port(), "utf-8")
    n = sum(1 for p in OUT.rglob("*") if p.is_file())
    print(f"site/owner-app/: {n} files (demo farm: {len(data['farm'].get('fields', []))} fields, "
          f"{len(data['advice_en'] if isinstance(data['advice_en'], list) else data['advice_en'].get('items', []))} advice)")


if __name__ == "__main__":
    main()
