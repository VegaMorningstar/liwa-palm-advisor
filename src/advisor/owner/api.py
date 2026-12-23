"""HTTP side of the owner app (rules in advisor.owner.__init__).

  POST /owner/api/login      {login, password}        sets the session cookie
  POST /owner/api/logout
  GET  /owner/api/me                                   login name, language
  GET  /owner/api/farm                                 fields, readings, people on the farm (counts only)
  GET  /owner/api/advice?lang=                         advice given on this farm
  GET  /owner/api/alerts?lang=                         weather warnings, coming and sent
  POST /owner/api/boundary   {ring, confirm?}           the owner's line round the farm (checked; 409 if it covers another farm's line; DELETE clears)
  POST /owner/api/chat       {kind, text, id, lang}    the bot, for the owner's own farm, in the app's language
  GET  /owner/api/media/{kind}/{name}                  the bot's stickers and voice notes, for the chat
  GET  /owner/                                         the app itself (static files in ./static)
"""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from advisor import db
from advisor.bot import voice, whatsapp
from advisor.bot.flows import Inbound, handle
from advisor.owner import store

STATIC = Path(__file__).with_name("static")
COOKIE = "owner_session"
router = APIRouter(prefix="/owner/api")
_state: dict = {}
_turn = db.TURN          # shared with the bot: every use of the connection takes it


def bind(con) -> None:
    """The bot's database connection (set once by the app)."""
    store.setup(con)
    _state["con"] = con


def _con():
    return _state["con"]


def _token(request: Request) -> str | None:
    return request.cookies.get(COOKIE)


def owner(request: Request):
    with _turn:
        o = store.owner_for(_con(), _token(request))
    if not o:
        raise HTTPException(401)
    return o


def same_site(request: Request) -> None:
    """Every POST comes from the app's own script: a cross-site form cannot set this header."""
    if request.headers.get("x-owner") != "1":
        raise HTTPException(403)


@router.post("/login", dependencies=[Depends(same_site)])
async def login(request: Request, response: Response):
    b = await request.json()

    def check():
        with _turn:
            return store.login(_con(), str(b.get("login", ""))[:64], str(b.get("password", ""))[:256])

    token = await run_in_threadpool(check)      # off the event loop: scrypt is slow and the lock may be busy
    if not token:
        raise HTTPException(401, "login failed")
    response.set_cookie(COOKIE, token, max_age=store.SESSION_HOURS * 3600, httponly=True, samesite="strict",
                        secure=request.url.scheme == "https", path="/owner")
    return {"ok": True}


@router.post("/logout", dependencies=[Depends(same_site)])
def logout(request: Request, response: Response):
    with _turn:
        store.logout(_con(), _token(request))
    response.delete_cookie(COOKIE, path="/owner")
    return {"ok": True}


@router.get("/me")
def me(o=Depends(owner)):
    return {"login": o["login"], "language": o["language"]}


@router.get("/farm")
def farm(o=Depends(owner)):
    with _turn:
        return store.farm(_con(), o["farm_id"])


@router.post("/boundary", dependencies=[Depends(same_site)])
async def boundary(request: Request, o=Depends(owner)):
    """The owner's own line round the farm. The farm comes from the session, never from the request."""
    b = await request.json()
    try:
        with _turn:
            return store.save_boundary(_con(), o["farm_id"], o["owner_id"], b.get("ring") if isinstance(b, dict) else None,
                                       confirm=bool(b.get("confirm")) if isinstance(b, dict) else False)
    except store.Overlap as e:
        raise HTTPException(409, {"message": str(e), "overlap_ha": e.ha}) from None
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


@router.delete("/boundary", dependencies=[Depends(same_site)])
def clear_boundary(o=Depends(owner)):
    with _turn:
        store.clear_boundary(_con(), o["farm_id"])
    return {"ok": True}


@router.get("/advice")
def advice(lang: str | None = None, o=Depends(owner)):
    with _turn:
        return {"advice": store.advice(_con(), o["farm_id"], lang or o["language"])}


@router.get("/alerts")
def alerts(lang: str | None = None, o=Depends(owner)):
    with _turn:
        return store.alerts(_con(), o["farm_id"], lang or o["language"])


@router.post("/chat", dependencies=[Depends(same_site)])
async def chat(request: Request, o=Depends(owner)):
    b = await request.json()
    msg = Inbound(kind=b.get("kind", "text") if b.get("kind") in ("text", "button") else "text", text=str(b.get("text", ""))[:500], id=str(b.get("id", ""))[:64])

    def run():
        with _turn:
            return handle(_con(), store.chat_sender(_con(), o, b.get("lang")), msg)

    replies = await run_in_threadpool(run)
    for m in replies:
        m["body"] = whatsapp.ltr(m.get("body", ""))
        if m["type"] in ("audio", "sticker"):
            m["src"] = f"/owner/api/media/{m['type']}/{whatsapp.media_path(m).name}"
        m.pop("path", None)
        m.pop("speak", None)
    return {"replies": replies}


@router.get("/media/{kind}/{name}")
def media(kind: str, name: str, o=Depends(owner)):
    base = whatsapp.MEDIA_DIR if kind == "sticker" else voice.CACHE if kind == "audio" else None
    p = (base / name).resolve() if base else None
    if not p or p.parent != base.resolve() or not p.is_file():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/webp" if kind == "sticker" else "audio/ogg")


SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob: https://server.arcgisonline.com; media-src 'self'; style-src 'self' 'unsafe-inline'; "
                               "script-src 'self'; worker-src 'self' blob:; connect-src 'self' https://server.arcgisonline.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store"}


def mount(app, con) -> None:
    """Adds the owner app to the bot's FastAPI app: the API, the static app at /owner/, and strict headers on both."""
    from fastapi.staticfiles import StaticFiles
    from starlette.middleware.gzip import GZipMiddleware
    bind(con)
    app.include_router(router)

    @app.middleware("http")
    async def owner_headers(request: Request, call_next):
        resp = await call_next(request)
        if request.url.path.startswith("/owner"):
            for k, v in SECURITY_HEADERS.items():
                if k != "Cache-Control" or request.url.path.startswith("/owner/api/"):
                    resp.headers[k] = v
        return resp

    # the public Liwa map, the same files as the website's (site/), so the app shows the public dashboard too
    site = STATIC.parents[3] / "site"
    app.mount("/owner/public/maps", StaticFiles(directory=site / "maps" / "liwa"), name="owner-maps")
    app.mount("/owner/public/vendor", StaticFiles(directory=site / "assets" / "map" / "vendor"), name="owner-vendor")
    app.mount("/owner/public/dash", StaticFiles(directory=site / "dash"), name="owner-dash")
    app.add_middleware(GZipMiddleware, minimum_size=1024)       # the field outlines are ~10 MB as JSON, ~2 MB zipped
    app.mount("/owner", StaticFiles(directory=STATIC, html=True), name="owner")
