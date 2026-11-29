"""Lemon (formerly Fylax) hackathon MVP: call centre + live check dashboard.

HTTP + websocket entry point: access-key guard, page routes, the dashboard / guardian /
phone websockets, the payment API used by the simulated customer phone, the BoC sandbox
consent + SCA callbacks, and the clearly labelled MOCK endpoints.

Run: .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 3300
"""
from __future__ import annotations

import asyncio
import hmac
import html
import json
import logging
import math
import os
import re
import secrets
import threading
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

from dotenv import load_dotenv
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

from . import mocks  # noqa: E402
from .fusion import load_config  # noqa: E402
from .ledger import CUSTOMER, DEMO_MULE, DEMO_SAFE_ACCOUNT, fmt_iban  # noqa: E402
from .session import Client, Hub  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
for noisy in ("httpx", "httpx2", "faster_whisper", "huggingface_hub", "onnx_asr"):
    logging.getLogger(noisy).setLevel(logging.WARNING)
log = logging.getLogger("fylax")
WEB = ROOT / "web"                 # pages not yet moved to the React app (bank view, caller, guardian)
APP = ROOT / "frontend" / "dist"   # the React app (npm run build in frontend/): / and /snatch
PUBLIC = os.environ.get("FYLAX_PUBLIC_URL", "http://127.0.0.1:3300")

COOKIE = "fylax_k"                    # access cookie (name kept so existing demo devices stay signed in)
COOKIE_MAX_AGE_S = 7 * 86400
PHONE_GRACE_S = 8                     # a dropped phone may reconnect this long before the call ends
MIRROR_FRESH_S = 30                   # a late-opened mirror gets the phone's last screen if it is this recent
MIRROR_MAX_JSON = 8000                # size cap for a relayed phone-screen state (bytes of JSON)
MOTION_LIMIT = 9999.0                 # clamp for relayed sensor values
DEFAULT_CALLER_ID = "22128000"        # BoC customer service (the number scammers spoof)
PATTERN_ID = re.compile(r"[a-z0-9_]{1,40}")


def _key() -> str:
    """The access key: FYLAX_KEY from the environment, else a random one kept in data/access_key (0600)."""
    k = os.environ.get("FYLAX_KEY")
    if k:
        return k
    p = ROOT / "data" / "access_key"
    p.parent.mkdir(exist_ok=True)
    if not p.exists():
        p.write_text(secrets.token_urlsafe(9))
        os.chmod(p, 0o600)
    return p.read_text().strip()


KEY = _key()
cfg = load_config()
hub: Hub | None = None


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Create the hub, start loading the speech models in the background and probe the BoC sandbox."""
    global hub
    hub = Hub(cfg, PUBLIC)
    if os.environ.get("FYLAX_STT", "1").strip() != "0":   # FYLAX_STT=0: test copies without the ~2 GB speech models
        threading.Thread(target=hub.engine.load, daemon=True, name="stt-load").start()
    st = await hub.boc.probe()
    log.info("BoC mode: %s (%s)", st["mode"], st["reason"])
    log.info("access: %s", "OPEN (no key, FYLAX_OPEN=1)" if OPEN_ACCESS else "key required (?k=)")
    yield
    await hub.boc.http.aclose()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
OPEN = ("/healthz", "/static/", "/favicon")


# FYLAX_OPEN=1 in .env: no access key needed (anyone with the URL can open every page).
OPEN_ACCESS = os.environ.get("FYLAX_OPEN", "0").strip().lower() in ("1", "true", "yes")


def authed(req_or_ws: Request | WebSocket) -> bool:
    """True when the request or websocket carries the access cookie (constant-time compare)."""
    if OPEN_ACCESS:
        return True
    c = req_or_ws.cookies.get(COOKIE, "")
    return bool(c) and hmac.compare_digest(c, KEY)


@app.middleware("http")
async def guard(request: Request, call_next):
    """Access-key guard + cache headers. `?k=<key>` once sets an httponly cookie and redirects to the clean URL."""
    path = request.url.path
    if path.startswith("/assets/"):   # the React app's hashed files never change: cache them for good
        resp = await call_next(request)
        # only a file that exists may be cached for good: a cached 404 (e.g. while dist is rebuilt) would stick at the edge for a year
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable" if resp.status_code in (200, 304) else "no-store"
        return resp
    if path.startswith(OPEN):
        resp = await call_next(request)
        # Cloudflare caches .js/.css at the edge by default: always revalidate, so edits go live at once
        resp.headers["Cache-Control"] = "no-cache"
        return resp
    k = request.query_params.get("k")
    if k and hmac.compare_digest(k, KEY):
        q = [(a, b) for a, b in request.query_params.multi_items() if a != "k"]
        # same-site path only ("//host" would be an open redirect) + the other query params re-encoded
        url = "/" + path.lstrip("/") + ("?" + urlencode(q) if q else "")
        r = RedirectResponse(url, 303)
        https = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
        r.set_cookie(COOKIE, KEY, httponly=True, samesite="lax", secure=https, max_age=COOKIE_MAX_AGE_S)
        return r
    if not authed(request):
        if path.startswith(("/api/", "/mock/")):
            return JSONResponse({"error": "unauthorised"}, 401)
        return HTMLResponse(LOCKED, 401)
    resp = await call_next(request)
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["Referrer-Policy"] = "no-referrer"
    return resp


LOCKED = """<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>lemon</title><body style="background:#000;color:#8a9a9f;font:16px ui-monospace,monospace;padding:24px">
lemon <span style="color:#ff5f5f">· locked</span><br><br>open the link with <b style="color:#7fd3e0">?k=&lt;access key&gt;</b> once.
<br>(the key is in data/access_key on the server)</body>"""

app.mount("/static", StaticFiles(directory=WEB), name="static")
# hashed file names: safe to cache for a long time. Mounted even when dist isn't built yet (check_dir=False),
# so a rebuild while the server runs is picked up without a restart.
app.mount("/assets", StaticFiles(directory=APP / "assets", check_dir=False), name="assets")


def app_page(name: str) -> FileResponse | HTMLResponse:
    """A page of the React app (never cached: it names the current hashed assets)."""
    f = APP / name
    if not f.exists():
        return HTMLResponse("<p>The web app is not built yet: run <code>npm ci && npm run build</code> in <code>frontend/</code>.</p>", 503)
    return FileResponse(f, headers={"Cache-Control": "no-store"})


def page(name: str) -> HTMLResponse:
    """HTML with /static/ links stamped with the file's mtime (busts stale edge/browser caches)."""
    html = (WEB / name).read_text()

    def stamp(m: re.Match) -> str:
        f = WEB / m.group(2)
        return f'{m.group(1)}/static/{m.group(2)}?v={int(f.stat().st_mtime) if f.exists() else 0}"'
    return HTMLResponse(re.sub(r'((?:src|href)=")/static/([\w.-]+\.(?:js|css))"', stamp, html), headers={"Cache-Control": "no-store"})


@app.get("/healthz")
async def healthz() -> dict:
    """Liveness + whether the speech models are loaded (no access key needed)."""
    return {"ok": True, "stt": hub.engine.ready if hub else False}


@app.get("/")
async def root():
    """The live demo: the simulated customer phone (left) + Lemon's live view of the session (right)."""
    return app_page("index.html")


@app.get("/live")
async def live():
    """Alias of / (the React app routes it)."""
    return app_page("index.html")


@app.get("/dashboard")
async def dashboard():
    """The bank-side dashboard (pipeline nodes, API log, SME mode)."""
    return page("dashboard.html")


@app.get("/call")
async def call_short():
    """Short link for the second device: it becomes the caller and rings the phone on the split view."""
    return RedirectResponse("/call/caller", 302)


@app.get("/call/{role}")
async def call_page(role: str):
    """The caller or customer phone page of the two-device call demo."""
    if role not in ("caller", "customer"):
        return JSONResponse({"error": "role"}, 404)
    return page("call.html")


@app.get("/guardian")
async def guardian_page():
    """The guardian's phone (Lemon level 7): approve, block or call when Lemon asks."""
    return page("guardian.html")


@app.get("/snatch")
async def snatch_page():
    """Stolen-phone demo on a real phone: gyro + accelerometer + touch, shown live on the live demo."""
    return app_page("snatch.html")


@app.get("/favicon.svg")
async def favicon():
    """Site icon."""
    return FileResponse(WEB / "favicon.svg")


@app.get("/audio-worklet.js")
async def audio_worklet():
    """The call-audio worklet for the React app (the same file the caller page uses)."""
    return FileResponse(WEB / "audio-worklet.js", media_type="text/javascript")


# ---- websockets ----------------------------------------------------------------------
@app.websocket("/ws/dashboard")
async def ws_dashboard(ws: WebSocket) -> None:
    """Dashboard / live view: gets a snapshot then every event; sends demo commands (see dashboard_cmd)."""
    if not authed(ws):
        await ws.close(4401)
        return
    await ws.accept()
    c = Client(ws, "dashboard")
    hub.dashboards.add(c)
    c.send(hub.snapshot())
    ml = getattr(hub, "mirror_last", None)
    if ml and time.time() - ml["t"] < MIRROR_FRESH_S:   # a mirror opened late gets the phone's current screen at once
        c.send(ml)
    try:
        while True:
            try:
                msg = await ws.receive_json()
            except ValueError:   # not JSON: ignore the frame, keep the socket
                continue
            if isinstance(msg, dict):
                await dashboard_cmd(msg)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.dashboards.discard(c)
        c.close()


def _hour(h: Any) -> int | None:
    """Demo clock hour from the dashboard: 0-23, or None (real time) when empty or not a number."""
    if h is None or str(h) == "":
        return None
    try:
        return int(h) % 24
    except (TypeError, ValueError, OverflowError):
        return None


async def dashboard_cmd(m: dict) -> None:
    """One command from a dashboard / live-view / snatch-phone socket. Every field is validated or clipped here."""
    op = m.get("op")
    if op == "arm":
        await hub.arm(m.get("scenario", "B") if m.get("scenario") in ("A", "B") else "B",
                      str(m.get("caller_id", DEFAULT_CALLER_ID))[:20],
                      m.get("lang", "el") if m.get("lang") in ("el", "en", "auto") else "el")
    elif op == "device":
        hub.set_device(str(m.get("key")), bool(m.get("on")))
    elif op == "clock":
        hub.clock_override = _hour(m.get("hour"))
        hub.logline(f"demo clock: {'real time' if hub.clock_override is None else f'{hub.clock_override:02d}:40'}")
        hub.emit({"type": "clock", "hour": hub.clock_override})
    elif op == "pattern":   # demo: trigger a placeholder behaviour pattern (display only, not scored)
        pid = str(m.get("id", ""))
        if PATTERN_ID.fullmatch(pid):
            on = bool(m.get("on", True))
            ev = {"type": "pattern", "id": pid, "on": on}
            for k, n in (("note", 200), ("scenario", 60), ("step", 4), ("of", 4)):   # scenario player: narration for every screen
                if m.get(k) not in (None, ""):
                    ev[k] = str(m[k])[:n]
            hub.emit(ev)
            hub.logline(f"demo: behaviour pattern {pid} {'simulated' if on else 'cleared'} (display only, not scored)")
    elif op == "motion":    # /snatch: live phone sensors for the split view's graph (relayed, never stored)
        ev = {"type": "motion", "t": round(time.time(), 3)}
        for k in ("a", "r", "b", "g", "steps"):
            v = m.get(k)
            if isinstance(v, (int, float)) and math.isfinite(v):
                ev[k] = round(max(-MOTION_LIMIT, min(MOTION_LIMIT, float(v))), 2)
        ev["phase"] = str(m.get("phase", ""))[:40]
        for d in list(hub.dashboards):
            d.send(ev)
    elif op == "mirror":    # /snatch: the real phone's screen state, for the laptop's mirror (relayed; last one kept in RAM)
        st = m.get("state")
        if isinstance(st, dict) and len(json.dumps(st)) <= MIRROR_MAX_JSON:
            ev = {"type": "mirror", "state": st, "t": round(time.time(), 3)}
            hub.mirror_last = ev
            for d in list(hub.dashboards):
                d.send(ev)
    elif op == "mirror_tap":
        x, y = m.get("x"), m.get("y")
        if all(isinstance(v, (int, float)) and 0 <= v <= 1 for v in (x, y)):
            for d in list(hub.dashboards):
                d.send({"type": "mirror_tap", "x": x, "y": y})
    elif op == "prevent":   # the phone reports a Lemon prevention step (row on every screen)
        hub.prevent(str(m.get("step", "")), str(m.get("status", "")), str(m.get("note", "")))
    elif op == "hold":      # Lemon (on the phone) puts the caller on hold / resumes
        hub.set_hold(bool(m.get("on")), "Lemon")
    elif op == "guardian_request":
        amt = m.get("amount")
        try:
            level = int(m.get("level") or 7)
        except (TypeError, ValueError, OverflowError):
            level = 7
        hub.guardian_request(level, m.get("reasons") if isinstance(m.get("reasons"), list) else [],
                             str(m.get("why", "")), amt if isinstance(amt, (int, float)) else None)
    elif op == "guardian_answer":   # demo fallback when no guardian screen is open
        hub.guardian_answer(str(m.get("id", "")), str(m.get("verdict", "")), "demo (answered on the dashboard)")
    elif op == "guardian_set":
        hub.guardian_set(str(m.get("name", "")), str(m.get("relation", "")), str(m.get("phone", "")))
    elif op == "reset":
        hub.mirror_last = None
        await hub.reset()
    elif op == "end":
        await hub.end_call("dashboard")
    elif op == "release":
        await hub.release(str(m.get("id")))
    elif op == "cancel":
        await hub.cancel(str(m.get("id")), "bank agent")
    elif op == "sme":
        await sme_cmd(m)
    elif op == "boc_probe":
        st = await hub.boc.probe()
        hub.emit({"type": "boc", **st})
        hub.logline(f"BoC sandbox: {st['mode']} · {st['reason']}", "info" if st["mode"] == "real" else "warn")


async def sme_cmd(m: dict) -> None:
    """SME-mode commands from the dashboard (load, review, verify a line, second approver, submit)."""
    sme, act = hub.sme, m.get("act")
    if act == "load":
        await sme.load()
    elif act == "review":
        await sme.review()
    elif act == "toggle":
        sme.toggle(str(m.get("key")), bool(m.get("on")))
    elif act == "select":
        sme.select(str(m.get("line")))
    elif act == "verify":
        await sme.verify(str(m.get("line")), str(m.get("outcome")))
    elif act == "request_second":
        sme.request_second()
    elif act == "second_approves":
        sme.second_approves()
    elif act == "submit":
        await sme.submit()
    elif act == "reset":
        sme.reset()
        hub.logline("SME batch reset")


@app.websocket("/ws/guardian")
async def ws_guardian(ws: WebSocket) -> None:
    """The guardian's phone: gets Lemon's level-7 requests (pattern labels only, never call words) and answers them."""
    if not authed(ws):
        await ws.close(4401)
        return
    await ws.accept()
    c = Client(ws, "guardian")
    hub.guardians.add(c)
    c.send({"type": "guardian", "status": "hello", **hub.guardian_public()})
    hub.guardian_push("presence")
    try:
        while True:
            m = await ws.receive_json()
            if isinstance(m, dict) and m.get("op") == "answer":
                hub.guardian_answer(str(m.get("id", "")), str(m.get("verdict", "")))
    except (WebSocketDisconnect, RuntimeError, ValueError):
        pass
    finally:
        hub.guardians.discard(c)
        c.close()
        hub.guardian_push("presence")


@app.websocket("/ws/call/{role}")
async def ws_call(ws: WebSocket, role: str) -> None:
    """A phone of the call demo: binary frames are 16 kHz PCM audio, text frames are JSON commands (phone_cmd)."""
    if role not in ("caller", "customer") or not authed(ws):
        await ws.close(4401)
        return
    await ws.accept()
    # ?claim=0: polite (the split view and /call): don't take a phone slot another screen already holds,
    # unless it's this same page reconnecting (same ?sid=). No claim param: take over (old behaviour, tests).
    sid = ws.query_params.get("sid", "")[:40]
    old = hub.phones.get(role)
    if old and ws.query_params.get("claim") == "0" and not (sid and old.sid == sid):
        await ws.send_json({"type": "busy", "role": role})
        await ws.close(4001)
        return
    if old:
        old.close()
        try:
            await old.ws.close(4000)   # tell that screen it was taken over (it stops reconnecting)
        except Exception as e:  # noqa: BLE001  already gone: nothing to tell
            log.debug("old %s socket already closed: %s", role, type(e).__name__)
    c = Client(ws, role)
    c.sid = sid
    hub.phones[role] = c
    hub.push_state()
    if role == "customer" and hub.s.banner and hub.s.state == "connected":
        c.send({"type": "banner", "banner": hub.s.banner})
    hub.logline(f"{role} phone connected")
    try:
        while True:
            m = await ws.receive()
            if m.get("type") == "websocket.disconnect":
                break
            if m.get("bytes") is not None:
                hub.audio(role, m["bytes"])
            elif m.get("text"):
                await phone_cmd(role, m["text"])
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        if hub.phones.get(role) is c:
            hub.phones.pop(role, None)
            hub.logline(f"{role} phone disconnected", "warn")
            hub.push_state()
            if hub.s.state == "connected":
                asyncio.get_running_loop().create_task(grace_end(role, hub.s.id))
        c.close()


async def grace_end(role: str, call_id: str) -> None:
    """A phone that drops (network blip, tab switch) gets PHONE_GRACE_S to reconnect before the call ends."""
    await asyncio.sleep(PHONE_GRACE_S)
    if hub.s.id == call_id and hub.s.state == "connected" and role not in hub.phones:
        await hub.end_call(f"{role} (disconnected)")


async def phone_cmd(role: str, text: str) -> None:
    """A JSON command from a call-demo phone; each op is only accepted from the role that owns it."""
    try:
        m = json.loads(text)
    except ValueError:
        return
    if not isinstance(m, dict):
        return
    op = m.get("op")
    if op == "arm" and role == "caller":
        # the second device picks who it plays (real BoC agent / scammer) before calling
        if hub.s.state not in ("ringing", "connected") and m.get("scenario") in ("A", "B"):
            await hub.arm(m["scenario"], hub.s.caller_id or DEFAULT_CALLER_ID, hub.s.lang or "el")
    elif op == "registry_check" and role == "customer":
        await hub.registry_check()
    elif op == "dial" and role == "caller":
        await hub.dial()
    elif op == "answer" and role == "customer":
        await hub.answer()
    elif op == "hangup":
        if hub.s.state == "ringing" and role == "customer":
            hub.timeline("customer declined the call", "call")
        await hub.end_call(role)
    elif op == "consent_ack":
        hub.consent_ack(role)
    elif op == "opened_app" and role == "customer":
        hub.opened_app()
    elif op == "callback" and role == "customer":
        hub.timeline("customer requested an authenticated in-app call-back", "ok")
        hub.logline("in-app call-back requested → BoC agent queue (mock)")


# ---- payments (customer phone) ------------------------------------------------------------
def client_ip(req: Request) -> str:
    """Client IP for BoC's customerIP header (Cloudflare's header first), clipped to an IPv6 length."""
    return (req.headers.get("cf-connecting-ip") or (req.client.host if req.client else "0.0.0.0"))[:45]


@app.get("/api/account")
async def account():
    """Bank-app home on the simulated phone: balance (the same cached BoC read the payment check uses,
    so it costs at most one sandbox request per BOC_CACHE_S) + recent activity from the Lemon ledger (synthetic)."""
    try:
        bal = await hub.boc.balance()
    except Exception as e:  # noqa: BLE001  BocError with fallback off: the home screen shows no balance
        log.warning("account balance unavailable: %s", type(e).__name__)
        bal = None
    src = hub.boc.source.get(f"balance:{hub.boc.account_id()}", "mock")
    # entries saved before the rename carry the old default label: show the new name (data untouched)
    tx = [{"ts": e["ts"], "label": "Lemon payment" if e["label"] == "Fylax payment" else e["label"], "amount": e["amount"],
           "source": e.get("source", "seed")}
          for e in hub.ledger.entries[-14:][::-1]]
    return {"name": CUSTOMER["name"], "iban": fmt_iban(CUSTOMER["iban"]), "account_id": hub.boc.account_id(),
            "balance": bal, "balance_source": src, "boc_mode": hub.boc.mode, "card_id": CUSTOMER["card_id"],
            "card_frozen": CUSTOMER["card_id"] in mocks.FROZEN, "transactions": tx}


@app.get("/api/payees")
async def payees() -> dict:
    """The demo address book, the customer and the two demo accounts (safe / mule)."""
    return {"payees": hub.payees(), "customer": {"name": CUSTOMER["name"], "iban": fmt_iban(CUSTOMER["iban"]),
                                                 "trusted": CUSTOMER["trusted_contact"], "card_id": CUSTOMER["card_id"]},
            "demo": {"safe_account": {"name": DEMO_SAFE_ACCOUNT["name"], "iban": fmt_iban(DEMO_SAFE_ACCOUNT["iban"])},
                     "mule": {"name": DEMO_MULE["name"], "iban": fmt_iban(DEMO_MULE["iban"])}}}


async def _json_object(req: Request) -> dict | None:
    """The request body as a JSON object, or None when it is not one."""
    try:
        b = await req.json()
    except ValueError:
        return None
    return b if isinstance(b, dict) else None


@app.post("/api/pay/check")
async def pay_check(req: Request):
    """Risk-check a payment from the customer phone: IBAN + amount validated in Hub.check_payment, text fields clipped."""
    b = await _json_object(req)
    if b is None:
        return JSONResponse({"error": "invalid_body"}, 400)
    try:
        amount = float(str(b.get("amount", "0")).replace(",", "."))
    except ValueError:
        amount = 0
    return await hub.check_payment(str(b.get("iban", "")), str(b.get("name", "")), amount, str(b.get("details", "")),
                                   req.headers.get("user-agent", "")[:60], client_ip(req))


@app.post("/api/pay/{pid}/confirm")
async def pay_confirm(pid: str, req: Request):
    """Continue a checked payment (after cooling-off / scam questions) to SCA."""
    b = await _json_object(req)
    if b is None:
        return JSONResponse({"error": "invalid_body"}, 400)
    answers = b.get("answers")
    return await hub.confirm(pid, answers if isinstance(answers, dict) else None, req.headers.get("user-agent", "")[:60],
                             client_ip(req))


@app.post("/api/pay/{pid}/cancel")
async def pay_cancel(pid: str) -> dict:
    """The customer cancels a payment: /execute is never called."""
    return await hub.cancel(pid, "customer")


@app.post("/api/card/freeze")
async def card_freeze() -> dict:
    """Freeze the demo customer's card (mock card API)."""
    return hub.freeze()


@app.post("/api/card/unfreeze")
async def card_unfreeze() -> dict:
    """Unfreeze the demo customer's card (mock card API)."""
    return hub.unfreeze()


# ---- BoC: one-time subscription consent + SCA callback -----------------------------------
@app.get("/boc/connect")
async def boc_connect():
    """Start the one-time BoC sandbox subscription consent (redirects to the sandbox login)."""
    try:
        url = await hub.boc.start_subscription()
    except Exception as e:  # noqa: BLE001  shown to the operator: any failure here is a sandbox/setup problem
        return HTMLResponse(f"<pre>BoC sandbox: {type(e).__name__}: {html.escape(str(e))}</pre>", 502)
    return RedirectResponse(url, 302)


CANCELLED = ("<!doctype html><meta charset=utf-8>"
             "<body style='background:#000;color:#ff5f5f;font:16px monospace;padding:20px'>authorisation cancelled")


@app.get("/boc/callback")
async def boc_callback(code: str = "", state: str = "", error: str = ""):
    """OAuth redirect target: `state=sub` finishes the subscription consent, otherwise `state` is a payment id after SCA."""
    if error or not code:
        return HTMLResponse(CANCELLED)
    if state == "sub":
        try:
            await hub.boc.finish_subscription(code)
        except Exception as e:  # noqa: BLE001  shown to the operator (BocError, or an unexpected sandbox body)
            log.warning("BoC subscription activation failed: %s: %s", type(e).__name__, e)
            hub.logline(f"BoC subscription activation failed: {type(e).__name__}: {e}", "bad")
            return HTMLResponse(f"<pre>subscription failed: {type(e).__name__}: {html.escape(str(e))}</pre>", 500)
        return RedirectResponse("/dashboard", 303)
    res = await hub.sca_done(state, code)
    ok = "error" not in res
    msg = ("✓ authorised · εγκρίθηκε<br><span class=dim>payment executed (CPLT). Return to the Lemon tab.</span>" if ok
           else "<span class=bad>authorisation failed</span>")
    return HTMLResponse(f"""<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<link rel=stylesheet href="/static/style.css"><body class=sca><div class=sca-box>{msg}</div>
<script>setTimeout(()=>window.close(),1500)</script></body>""")


# ---- mocks (also callable directly; clearly labelled MOCK) ---------------------------------
@app.get("/mock/boc/authorize")
async def mock_authorize(paymentid: str, state: str):
    """MOCK stand-in for the sandbox SCA login: approve issues a one-time mock code for this payment."""
    p = hub.s.payments.get(state)
    amount = f"€{p.amount:,.2f} → {p.name} ({fmt_iban(p.iban)})" if p else "payment"
    code = hub.boc.mock_issue_code(paymentid)
    url = "/boc/callback?" + urlencode({"code": code, "state": state})
    return HTMLResponse(MOCK_SCA.format(amount=html.escape(amount), url=html.escape(url)))


MOCK_SCA = """<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>SCA (mock)</title><link rel=stylesheet href="/static/style.css"><body class=sca>
<div class=sca-box><div class=tag-mock>MOCK · sandbox SCA stand-in</div>
<h1>Strong customer authentication</h1><p class=dim>In real mode this is the BoC sandbox login (999999 / 112233).</p>
<p>{amount}</p><a class="btn ok" href="{url}">Approve payment</a>
<a class="btn" href="/boc/callback?error=rejected">Reject</a></div></body></html>"""


@app.get("/mock/boc-call-registry")
async def mock_registry(customer: str = CUSTOMER["id"]) -> dict:
    """MOCK BoC contact-centre registry: is the bank calling this customer right now?"""
    return hub.registry.lookup(customer[:40])


@app.get("/mock/telco/cli-risk")
async def mock_cli(msisdn: str, route: str = "intl_gateway") -> dict:
    """MOCK telco caller-ID risk (spoofed +357 number on an international route)."""
    return mocks.telco_cli_risk(msisdn[:20], route[:20])


@app.post("/mock/vop")
async def mock_vop(req: Request):
    """MOCK Verification of Payee: {iban, name} -> MATCH | CLOSE_MATCH | NO_MATCH | NOT_POSSIBLE."""
    b = await _json_object(req)
    if b is None:
        return JSONResponse({"error": "invalid_body"}, 400)
    return mocks.vop(str(b.get("iban", ""))[:64], str(b.get("name", ""))[:140])


@app.get("/mock/consortium/iban-risk")
async def mock_mule(iban: str) -> dict:
    """MOCK consortium mule list: looked up by a shared hash of the IBAN, never the IBAN itself."""
    return mocks.consortium_iban_risk(iban[:64])


@app.post("/mock/cards/{card_id}/freeze")
async def mock_freeze(card_id: str) -> dict:
    """MOCK card API: freeze a card."""
    return mocks.freeze_card(card_id[:40])
