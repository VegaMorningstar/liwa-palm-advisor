"""FastAPI service: WhatsApp webhook plus a localhost simulator.

Run:  uvicorn advisor.bot.app:app --port 8000
  GET/POST /webhook   WhatsApp Cloud API (needs .env values)
  GET      /sim       chat simulator on localhost (no WhatsApp needed; same flows)
"""
from __future__ import annotations

import hmac
import logging
import os
import threading
from pathlib import Path

from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse

from advisor import db
from advisor.bot import voice, whatsapp
from advisor.bot.flows import Inbound, handle
from advisor.dashboard_api import router as dashboard_router

ROOT = Path(__file__).resolve().parents[3]
load_dotenv(ROOT / ".env")
log = logging.getLogger("advisor")
app = FastAPI(title="Liwa Palm Water Advisor bot")
con = db.connect()
app.include_router(dashboard_router)   # read-only data for the farm dashboard


@app.get("/webhook")
def verify(request: Request):
    q = request.query_params
    want = os.environ.get("WA_VERIFY_TOKEN", "")
    if want and q.get("hub.mode") == "subscribe" and hmac.compare_digest(q.get("hub.verify_token", ""), want):
        return PlainTextResponse(q.get("hub.challenge", ""))
    raise HTTPException(403)


# One message at a time: the database connection is shared, and a farmer's messages must be answered in order.
_turn = threading.Lock()


def _handle(sender: str, msg: Inbound) -> list[dict]:
    with _turn:
        return handle(con, sender, msg)


def _answer(items: list) -> None:
    """Runs in a worker thread after WhatsApp has its 200: a voice note can take several seconds to make."""
    for sender, msg in items:
        for out in _handle(sender, msg):
            try:
                whatsapp.send(sender, out)
            except Exception as e:  # log and carry on; never crash the webhook
                log.error("send failed: %s", e)


@app.post("/webhook")
async def receive(request: Request, bg: BackgroundTasks):
    raw = await request.body()
    if not whatsapp.valid_signature(raw, request.headers.get("X-Hub-Signature-256"), os.environ.get("WA_APP_SECRET", "")):
        raise HTTPException(401)
    # Answer WhatsApp at once (it re-sends a message it thinks went unanswered), then reply in the background.
    bg.add_task(_answer, whatsapp.parse_webhook(await request.json()))
    return {"ok": True}


def _local(request: Request) -> bool:
    """True only for this computer. A public tunnel (cloudflared, ngrok) also connects from
    127.0.0.1 but adds forwarding headers, so those requests are refused."""
    fwd = any(h in request.headers for h in ("cf-connecting-ip", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto",
                                             "x-real-ip", "forwarded", "via"))
    host = request.headers.get("host", "").rsplit(":", 1)[0].strip("[]").lower()
    local_host = host in ("127.0.0.1", "localhost", "::1", "testserver")   # a tunnel arrives with its public host name
    return not fwd and local_host and (request.client is None or request.client.host in ("127.0.0.1", "::1", "testclient"))


# ---------- localhost simulator (localhost only: every /sim route refuses other addresses) ----------
@app.get("/sim")
def sim_page(request: Request):
    if not _local(request):
        raise HTTPException(403)
    return FileResponse(Path(__file__).with_name("sim.html"))


@app.post("/sim/send")
async def sim_send(request: Request):
    if not _local(request):
        raise HTTPException(403)
    b = await request.json()
    msg = Inbound(kind=b.get("kind", "text"), text=b.get("text", ""), id=b.get("id", ""))
    replies = await run_in_threadpool(_handle, "sim:" + b.get("who", "1"), msg)
    for m in replies:   # the page plays media through /sim/media, never by file path
        if m["type"] in ("audio", "sticker"):
            m["src"] = f"/sim/media/{m['type']}/{whatsapp.media_path(m).name}"
            m.pop("path", None)
    return {"replies": replies}


@app.get("/sim/media/{kind}/{name}")
def sim_media(kind: str, name: str, request: Request):
    if not _local(request):
        raise HTTPException(403)
    base = whatsapp.MEDIA_DIR if kind == "sticker" else voice.CACHE if kind == "audio" else None
    p = (base / name).resolve() if base else None
    if not p or p.parent != base.resolve() or not p.is_file():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/webp" if kind == "sticker" else "audio/ogg")
