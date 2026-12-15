"""FastAPI service: WhatsApp webhook plus a localhost simulator.

Run:  uvicorn advisor.bot.app:app --port 8000
  GET/POST /webhook   WhatsApp Cloud API (needs .env values)
  GET      /sim       chat simulator on localhost (no WhatsApp needed; same flows)
"""
from __future__ import annotations

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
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
    if q.get("hub.mode") == "subscribe" and q.get("hub.verify_token") == os.environ.get("WA_VERIFY_TOKEN"):
        return PlainTextResponse(q.get("hub.challenge", ""))
    raise HTTPException(403)


@app.post("/webhook")
async def receive(request: Request):
    raw = await request.body()
    if not whatsapp.valid_signature(raw, request.headers.get("X-Hub-Signature-256"), os.environ.get("WA_APP_SECRET", "")):
        raise HTTPException(401)
    for sender, msg in whatsapp.parse_webhook(await request.json()):
        for out in handle(con, sender, msg):
            try:
                whatsapp.send(sender, out)
            except Exception as e:  # log and carry on; never crash the webhook
                log.error("send failed: %s", e)
    return {"ok": True}


def _local(request: Request) -> bool:
    """True only for this computer. A public tunnel (cloudflared, ngrok) also connects from
    127.0.0.1 but adds forwarding headers, so those requests are refused."""
    fwd = any(h in request.headers for h in ("cf-connecting-ip", "x-forwarded-for", "forwarded"))
    return not fwd and (request.client is None or request.client.host in ("127.0.0.1", "::1", "testclient"))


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
    replies = handle(con, "sim:" + b.get("who", "1"), msg)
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
