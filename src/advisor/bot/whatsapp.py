"""WhatsApp Cloud API: parse incoming webhooks, send replies, check signatures.

Checked against Meta's docs on 2026-12-11 (developers.facebook.com/docs/whatsapp/cloud-api):
  send:      POST https://graph.facebook.com/{version}/{phone_number_id}/messages
  version:   v27.0 was the latest Graph API version (changelog); set GRAPH_VERSION to override.
  buttons:   max 3, title <= 20 chars, body <= 1024
  list:      max 10 rows in total, row title <= 24, button label <= 20, section title <= 24
  signature: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body)
  window:    free-form replies only within 24 h of the user's last message; templates outside it.
  media:     POST /{phone_number_id}/media (multipart: file, type, messaging_product) -> {"id"};
             send {"type": "audio"|"sticker", ...: {"id"}}. Audio: audio/ogg (Opus, mono).
             Stickers: image/webp 512x512, animated <= 500 KB. Media ids last 30 days; cached per run.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
from pathlib import Path

import httpx

from advisor.bot.flows import Inbound


_RTL = re.compile(r"[\u0590-\u08ff]")
_UNIT = r"\d[\d.,]*\s?(?:dS/m|mS/cm|µS/cm|ppm)"
_LTR_RUN = re.compile(rf"{_UNIT}(?:\s=\s{_UNIT})?|\d[\d.]*(?:\s→\s\d[\d.]*)+|\d+\s?[–-]\s?\d+%?")


def ltr(body: str) -> str:
    """Arabic, Urdu and Pashto: keep "5200 µS/cm = 5.2 dS/m" and "0–30" in left-to-right order. Without the two invisible
    marks (U+200E) the phone draws the number and its unit the wrong way round."""
    return _LTR_RUN.sub(lambda m: f"\u200e{m[0]}\u200e", body) if _RTL.search(body) else body


def graph_url(path: str) -> str:
    return f"https://graph.facebook.com/{os.environ.get('GRAPH_VERSION', 'v27.0')}/{path}"


def valid_signature(raw: bytes, header: str | None, app_secret: str) -> bool:
    if not app_secret or not header or not header.startswith("sha256="):   # no secret set: refuse, never sign with ""
        return False
    expected = hmac.new(app_secret.encode(), raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header.removeprefix("sha256="))


def parse_webhook(payload: dict) -> list[tuple[str, Inbound]]:
    """Return (sender, Inbound) for every user message in a webhook POST."""
    out = []
    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            for m in change.get("value", {}).get("messages", []) or []:
                sender = m.get("from") or m.get("from_user_id") or m.get("user_id")
                if not sender:
                    continue
                t = m.get("type")
                if t == "text":
                    out.append((sender, Inbound("text", m["text"]["body"], mid=m.get("id", ""))))
                elif t == "interactive":
                    i = m["interactive"]
                    r = i.get("button_reply") or i.get("list_reply") or {}
                    out.append((sender, Inbound("button", r.get("title", ""), r.get("id", ""), m.get("id", ""))))
                elif t == "button":   # quick-reply button on a template
                    out.append((sender, Inbound("button", m["button"].get("text", ""), m["button"].get("payload", ""), m.get("id", ""))))
                elif t == "image":
                    out.append((sender, Inbound("photo", m["image"].get("caption", ""), m["image"]["id"], m.get("id", ""))))
                elif t == "audio":
                    out.append((sender, Inbound("voice", "", m["audio"]["id"], m.get("id", ""))))
                elif t in ("sticker", "video", "document", "location", "contacts"):
                    # Answered with "please type the number" rather than silence. Reactions stay unanswered.
                    out.append((sender, Inbound("other", "", mid=m.get("id", ""))))
    return out


def _cut(s: str, n: int) -> str:
    return s if len(s) <= n else s[: n - 1] + "…"


MEDIA_DIR = Path(__file__).with_name("media")
_media_ids: dict[str, str] = {}


def media_path(msg: dict) -> Path:
    return MEDIA_DIR / msg["name"] if msg["type"] == "sticker" else Path(msg["path"])


def upload(path: Path, mime: str) -> str:
    key = f"{path}|{path.stat().st_mtime_ns}"
    if key not in _media_ids:
        r = httpx.post(graph_url(f"{os.environ['WA_PHONE_NUMBER_ID']}/media"),
                       headers={"Authorization": f"Bearer {os.environ['WA_TOKEN']}"},
                       data={"messaging_product": "whatsapp", "type": mime},
                       files={"file": (path.name, path.read_bytes(), mime)}, timeout=60)
        r.raise_for_status()
        _media_ids[key] = r.json()["id"]
    return _media_ids[key]


def to_payload(to: str, msg: dict, media_id: str | None = None) -> dict:
    base = {"messaging_product": "whatsapp", "recipient_type": "individual", "to": to}
    if msg["type"] in ("audio", "sticker"):
        return {**base, "type": msg["type"], msg["type"]: {"id": media_id}}
    if msg["type"] == "text":
        return {**base, "type": "text", "text": {"body": _cut(ltr(msg["body"]), 4096)}}
    if msg["type"] == "buttons":
        return {**base, "type": "interactive", "interactive": {
            "type": "button", "body": {"text": _cut(ltr(msg["body"]), 1024)},
            "action": {"buttons": [{"type": "reply", "reply": {"id": i, "title": _cut(t, 20)}}
                                   for i, t in msg["buttons"][:3]]}}}
    if msg["type"] == "list":
        return {**base, "type": "interactive", "interactive": {
            "type": "list", "body": {"text": _cut(ltr(msg["body"]), 4096)},
            "action": {"button": _cut(msg["button"], 20), "sections": [
                {"title": _cut(msg.get("section", "·"), 24),
                 "rows": [{"id": i, "title": _cut(t, 24)} for i, t in msg["rows"][:10]]}]}}}
    raise ValueError(msg["type"])


def seen(message_id: str) -> None:
    """Blue ticks and "typing…" at once, so the farmer knows the message arrived while the answer is being made."""
    httpx.post(graph_url(f"{os.environ['WA_PHONE_NUMBER_ID']}/messages"), headers={"Authorization": f"Bearer {os.environ['WA_TOKEN']}"},
               json={"messaging_product": "whatsapp", "status": "read", "message_id": message_id, "typing_indicator": {"type": "text"}}, timeout=10).raise_for_status()


def template_payload(to: str, name: str, lang: str, params: list[str]) -> dict:
    """A pre-approved template: the only message allowed outside the 24 h window."""
    return {"messaging_product": "whatsapp", "recipient_type": "individual", "to": to, "type": "template",
            "template": {"name": name, "language": {"code": lang}, "components": [
                {"type": "body", "parameters": [{"type": "text", "text": ltr(p)} for p in params]}]}}


def send_template(to: str, name: str, lang: str, params: list[str]) -> httpx.Response:
    r = httpx.post(graph_url(f"{os.environ['WA_PHONE_NUMBER_ID']}/messages"),
                   headers={"Authorization": f"Bearer {os.environ['WA_TOKEN']}"},
                   json=template_payload(to, name, lang, params), timeout=20)
    r.raise_for_status()
    return r


def send(to: str, msg: dict) -> httpx.Response:
    media_id = None
    if msg["type"] in ("audio", "sticker"):
        media_id = upload(media_path(msg), "audio/ogg" if msg["type"] == "audio" else "image/webp")
    r = httpx.post(graph_url(f"{os.environ['WA_PHONE_NUMBER_ID']}/messages"),
                   headers={"Authorization": f"Bearer {os.environ['WA_TOKEN']}"},
                   json=to_payload(to, msg, media_id), timeout=20)
    r.raise_for_status()
    return r
