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
from advisor.bot import whatsapp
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


# ---------- localhost simulator (never exposed: bind to 127.0.0.1) ----------
@app.get("/sim")
def sim_page():
    return FileResponse(Path(__file__).with_name("sim.html"))


@app.post("/sim/send")
async def sim_send(request: Request):
    if request.client and request.client.host not in ("127.0.0.1", "::1", "testclient"):
        raise HTTPException(403)
    b = await request.json()
    msg = Inbound(kind=b.get("kind", "text"), text=b.get("text", ""), id=b.get("id", ""))
    return {"replies": handle(con, "sim:" + b.get("who", "1"), msg)}
