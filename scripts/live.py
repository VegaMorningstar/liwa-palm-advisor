"""Run the real WhatsApp bot from this computer.

    python scripts/live.py --check       look only: keys, Meta's answer, database, voice, tunnel tool. Changes nothing.
    python scripts/live.py               start the bot, open a public address for WhatsApp, and tell Meta about it. Ctrl+C stops all of it.

The public address is a Cloudflare quick tunnel: free, no account, a new address every time (so Meta is told again at every start).
Only /webhook is of any use from outside: it refuses anything Meta has not signed, and the simulator refuses visitors that arrive through a
tunnel. The bot runs as long as this window is open and the computer is awake; for judges or farms it belongs on a server.
Keys come from .env and are never printed.
"""
from __future__ import annotations

import argparse
import ctypes
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
load_dotenv(ROOT / ".env")
PORT = 8010
TOOL = ROOT / ".cache" / "tools" / ("cloudflared.exe" if os.name == "nt" else "cloudflared")
NEED = ("WA_PHONE_NUMBER_ID", "WA_TOKEN", "WA_APP_SECRET", "WA_VERIFY_TOKEN", "PHONE_SALT")
bad = 0


def line(ok: bool | None, what: str, more: str = "") -> bool:
    global bad
    bad += ok is False
    print({True: "  ok   ", False: "  NO   ", None: "  --   "}[ok] + what + (f": {more}" if more else ""), flush=True)
    return bool(ok)


def graph(method: str, path: str, **kw) -> dict:
    url = f"https://graph.facebook.com/{os.environ.get('GRAPH_VERSION', 'v27.0')}/{path}"
    try:
        return httpx.request(method, url, timeout=30, **kw).json()
    except (httpx.HTTPError, ValueError) as e:
        return {"error": {"message": f"no answer from Meta ({type(e).__name__})"}}


def advice(e: dict) -> str:
    """Meta's error in plain words, with what to do."""
    code, sub = e.get("code"), e.get("error_subcode")
    if sub == 5258005:
        return ("Meta is holding this developer account, not the key. Log in at developers.facebook.com with the account that owns the app, "
                "confirm what it asks (usually the phone number or e-mail), then run this again. The same key keeps working.")
    if code == 190:
        return "the access token has expired or was withdrawn: make a new permanent one (system user) and put it in .env as WA_TOKEN"
    return e.get("message", "unknown error")


def check() -> dict | None:
    """Everything the live bot needs. Returns what Meta says about the key, or None when the bot cannot go live."""
    print("This computer")
    missing = [k for k in NEED if not os.environ.get(k)]
    line(not missing, "keys in .env", "missing " + ", ".join(missing) if missing else "all five are there")
    line(bool(shutil.which("ffmpeg")), "ffmpeg (voice notes)")
    line(TOOL.exists() or bool(shutil.which("cloudflared")), "cloudflared (public address)", "" if TOOL.exists() or shutil.which("cloudflared") else "put cloudflared in .cache/tools")
    from advisor import db
    con = db.connect()
    db.ensure_demo(con)
    line(con.execute("SELECT 1 FROM farms WHERE join_code='DEMO1'").fetchone() is not None, "demo farm DEMO1", f"{con.execute('SELECT COUNT(*) FROM users WHERE consent_at IS NOT NULL').fetchone()[0]} people have joined so far")
    voices = len(list((ROOT / ".cache" / "voice").glob("*.ogg")))
    line(voices >= 100 or None, "voice notes made ahead", f"{voices} (python -m advisor.jobs.voices makes them)")
    if missing:
        return None
    print("WhatsApp")
    t = os.environ["WA_TOKEN"]
    d = graph("GET", "debug_token", params={"input_token": t, "access_token": t})
    if "error" in d:
        line(False, "Meta accepts the key", advice(d["error"]))
        return None
    d = d["data"]
    left = "does not expire" if not d.get("expires_at") else f"expires in {(d['expires_at'] - time.time()) / 3600:.0f} hours"
    line(d.get("is_valid", False), "Meta accepts the key", f"app \"{d.get('application')}\", {left}")
    scopes = set(d.get("scopes", []))
    line({"whatsapp_business_messaging", "whatsapp_business_management"} <= scopes or ("whatsapp_business_messaging" in scopes or False), "permissions", ", ".join(sorted(s for s in scopes if "whatsapp" in s)) or "none for WhatsApp")
    n = graph("GET", os.environ["WA_PHONE_NUMBER_ID"], params={"fields": "display_phone_number,verified_name,quality_rating"}, headers={"Authorization": f"Bearer {t}"})
    if "error" in n:
        line(False, "phone number", advice(n["error"]))
        return None
    test = "555" in n.get("display_phone_number", "")[:8]
    line(True, "phone number", f"{n.get('display_phone_number')} ({n.get('verified_name')})" + (", Meta's TEST number: it only answers the five phones added in the app" if test else ""))
    return d


def in_dns(host: str) -> bool:
    """Ask Cloudflare's own name server whether the address exists yet. Not the usual lookup: that would remember an early "no" for minutes."""
    q = b"\x12\x34\x01\x00\x00\x01" + bytes(6) + b"".join(bytes([len(x)]) + x.encode() for x in host.split(".")) + b"\x00\x00\x01\x00\x01"
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as k:
            k.settimeout(4)
            k.sendto(q, (socket.gethostbyname("kevin.ns.cloudflare.com"), 53))
            r = k.recv(512)
        return r[3] & 15 == 0 and r[6:8] != b"\x00\x00"
    except OSError:
        return False


def wait_for(host: str, minutes: int = 30) -> bool:
    """Since 15 December 2026 a new quick-tunnel address takes 2 to 22 minutes to work (github.com/cloudflare/cloudflared/issues/1835)."""
    t0 = told = time.time()
    while time.time() - t0 < minutes * 60:
        if in_dns(host):
            time.sleep(5)
            return True
        if time.time() - told > 60:
            told = time.time()
            print(f"       waiting for Cloudflare to publish the address: {int(told - t0) // 60} min (it can take about 20; leave this window open)", flush=True)
        time.sleep(5)
    return False


def connect(app: str, url: str, token: dict) -> None:
    """Tell Meta where the bot lives, and that this app wants the messages of the WhatsApp account."""
    secret, t = os.environ["WA_APP_SECRET"], os.environ["WA_TOKEN"]
    r = graph("POST", f"{app}/subscriptions", params={"access_token": f"{app}|{secret}"}, data={"object": "whatsapp_business_account", "callback_url": url + "/webhook", "verify_token": os.environ["WA_VERIFY_TOKEN"], "fields": "messages"})
    line(bool(r.get("success")), "Meta knows the address", "" if r.get("success") else advice(r.get("error", {})) + f"\n         By hand: app > WhatsApp > Configuration > Callback URL {url}/webhook, the verify token from .env, and tick \"messages\"")
    ids = {i for g in token.get("granular_scopes", []) if "whatsapp" in g.get("scope", "") for i in g.get("target_ids", [])}
    for waba in ids:
        r = graph("POST", f"{waba}/subscribed_apps", headers={"Authorization": f"Bearer {t}"})
        line(bool(r.get("success")), "messages of the WhatsApp account reach this app", "" if r.get("success") else advice(r.get("error", {})))
    if not ids:
        line(None, "WhatsApp account", "not named in the key; if no message arrives, open the app's WhatsApp > Configuration page once")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    token = check()
    if a.check or not token or bad:
        print(f"\n{'Ready to go live.' if token and not bad else 'Not ready yet: see the lines marked NO.'}")
        return int(not token or bool(bad))
    procs = []
    try:
        print("Starting")
        log = open(ROOT / ".cache" / "live.log", "a", encoding="utf-8")
        procs.append(subprocess.Popen([sys.executable, "-m", "uvicorn", "advisor.bot.app:app", "--host", "127.0.0.1", "--port", str(PORT)], cwd=ROOT, stdout=log, stderr=log, env={**os.environ, "PYTHONPATH": str(ROOT / "src"), "PYTHONUTF8": "1"}))
        for _ in range(60):
            try:
                httpx.get(f"http://127.0.0.1:{PORT}/webhook", timeout=2)
                break
            except httpx.HTTPError:
                time.sleep(0.5)
        line(procs[0].poll() is None, "bot running", "log: .cache/live.log")
        tun = subprocess.Popen([str(TOOL) if TOOL.exists() else "cloudflared", "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{PORT}"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        procs.append(tun)
        url = None
        for row in tun.stdout:
            m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", row)
            if m:
                url = m[0]
                break
        threading.Thread(target=lambda: [None for _ in tun.stdout], daemon=True).start()        # keep reading, or the tunnel would stall
        if not line(bool(url), "public address", url or "the tunnel did not start"):
            return 1
        if not line(wait_for(url[8:]), "the address works on the internet"):
            return 1
        ok = False
        for _ in range(30):
            try:
                ok = httpx.get(url + "/webhook", params={"hub.mode": "subscribe", "hub.verify_token": os.environ["WA_VERIFY_TOKEN"], "hub.challenge": "42"}, timeout=10).text == "42"
            except httpx.HTTPError:
                ok = False
            if ok:
                break
            time.sleep(2)
        if not line(ok, "the bot answers through it"):
            return 1
        line(httpx.get(url + "/sim", timeout=20).status_code == 403, "the simulator stays private")
        connect(token["app_id"], url, token)
        if os.name == "nt":             # do not let Windows fall asleep while the bot is live
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)
        print("\nLIVE. Send \"hi\" to the bot's number on WhatsApp. Ctrl+C stops it.", flush=True)
        while all(p.poll() is None for p in procs):
            time.sleep(2)
        print("Stopped by itself: see .cache/live.log")
        return 1
    except KeyboardInterrupt:
        return 0
    finally:
        for p in procs:
            p.terminate()


if __name__ == "__main__":
    sys.exit(main())
