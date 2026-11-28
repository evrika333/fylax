"""One demo call at a time: call state, the two-party audio relay, the analysis
pipeline, risk fusion, payment holds and the end-of-call memory wipe.

Kept in RAM only: audio (fixed ring buffers in stt.SpeakerStream), transcript, cue
evidence. Persisted (data/audit.jsonl): score, tier, reason codes, timestamps,
hashed payee, action/outcome. Nothing else.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from fastapi import WebSocket

from . import mocks, texts
from .boc import BocClient, BocError
from .cues import detect
from .fusion import TIERS, Fusion, Result
from .judge import Judge
from .ledger import CUSTOMER, DATA, SAVED_PAYEES, TZ, Ledger, fmt_iban, iban_valid, norm_iban, payee_hash
from .sme import Sme
from .stt import Engine, SpeakerStream

log = logging.getLogger("fylax")

NODES = [
    ("call", "Call connected"), ("callerid", "Caller-ID check"), ("registry", "BoC call registry"),
    ("consent", "Consent notice"), ("transcript", "Live transcript"), ("cues", "Scam-cue detection"),
    ("llm", "LLM judge"), ("device", "Device signals"), ("payment", "Payment attempt"),
    ("boc", "BoC sandbox"), ("vop", "Name check (VoP)"), ("mule", "Mule-list lookup"),
    ("fusion", "Fused risk score"), ("tier", "Friction tier"), ("action", "Action → phone"),
    ("wipe", "Memory wipe"),
]
MOCK_NODES = {"callerid": True, "registry": True, "vop": True, "mule": True}
DEVICE_TOGGLES = ["remote_app", "screen_share", "boc_sms_link", "app_opened_mid_call"]
AUDIT = DATA / "audit.jsonl"

SEND_QUEUE_MAX = 4000        # per-socket backlog; a stalled screen drops events instead of growing RAM
HISTORY_MAX = 3000           # dashboard replay history (events), trimmed by HISTORY_TRIM when full
HISTORY_TRIM = 500
SNAPSHOT_HISTORY = 800       # events replayed to a newly opened dashboard
TRANSCRIPT_MAX = 200         # final transcript segments kept in RAM during a call
MAX_PAYMENT_EUR = 100_000    # the demo accepts 0 < amount <= this
STRONG_CUES = {"cue_otp", "cue_safe_account", "cue_remote_access"}
PAYMENT_SIGNALS = ("first_time_payee", "amount_p95", "balance_50", "vop_mismatch", "mule_list", "unusual_hour")


class Client:
    """A websocket with its own send queue (sends are never interleaved)."""

    def __init__(self, ws: WebSocket, kind: str):
        self.ws, self.kind = ws, kind
        self.sid = ""   # the page's random id: lets the same page reconnect to its phone slot
        self.q: asyncio.Queue = asyncio.Queue(maxsize=SEND_QUEUE_MAX)
        self.task = asyncio.get_running_loop().create_task(self._writer())

    async def _writer(self) -> None:
        try:
            while True:
                item = await self.q.get()
                if isinstance(item, (bytes, bytearray)):
                    await self.ws.send_bytes(item)
                else:
                    await self.ws.send_text(json.dumps(item, ensure_ascii=False))
        except Exception as e:  # noqa: BLE001  socket gone: the reader side cleans up
            log.debug("%s socket writer stopped: %s", self.kind, type(e).__name__)

    def send(self, item: dict | bytes) -> None:
        """Queue a JSON event or an audio frame; dropped (never blocks) when this screen is too far behind."""
        try:
            self.q.put_nowait(item)
        except asyncio.QueueFull:
            pass  # a stalled screen loses events rather than slowing the call for everyone

    def close(self) -> None:
        """Stop the writer task."""
        self.task.cancel()


@dataclass
class Payment:
    id: str
    iban: str
    name: str
    amount: float
    details: str
    created: float = field(default_factory=time.time)
    tier: str = "T0"
    score: float = 0.0
    status: str = "checking"   # checking|warn|cooling|held|blocked|initiated|sca|completed|cancelled|failed
    boc_payment_id: str | None = None
    vop: dict | None = None
    signals: dict = field(default_factory=dict)
    reasons: list = field(default_factory=list)
    cooling_until: float = 0.0
    answers: dict | None = None
    ref: str | None = None
    boc_mock: bool = False   # this payment ran on the labelled MOCK (mock mode, or BoC refused in real mode)

    def public(self) -> dict:
        """What screens may see of this payment."""
        return {"id": self.id, "iban": fmt_iban(self.iban), "name": self.name, "amount": self.amount, "tier": self.tier,
                "score": round(self.score, 3), "status": self.status, "boc_payment_id": self.boc_payment_id,
                "vop": self.vop, "ref": self.ref, "cooling_left": max(0, round(self.cooling_until - time.time())),
                "boc_mock": self.boc_mock}


class Hub:
    """The single demo session: connected screens, call state, payments, guardian and SME mode.

    Every screen gets the same event stream (emit); phones get their own messages (phone/phones_all).
    """

    def __init__(self, cfg: dict, public_base: str):
        self.cfg = cfg
        self.fusion = Fusion(cfg)
        self.ledger = Ledger()
        self.registry = mocks.CallRegistry()
        self.engine = Engine(cfg["stt"])
        self.judge = Judge(cfg["llm"]["model"])
        self.boc = BocClient(self.ledger, self.emit_api, public_base)
        self.dashboards: set[Client] = set()
        self.phones: dict[str, Client] = {}
        self.history: list[dict] = []
        self.clock_override: int | None = None  # demo clock hour (Europe/Nicosia)
        self.s = CallState.blank()
        self.sme = Sme(self)
        # guardian (Lemon level 7): someone the customer chose BEFORE anything happened; they approve or
        # block from their own phone (/guardian). Requests carry pattern labels only, never call words.
        self.guardian = {"name": CUSTOMER["trusted_contact"]["name"], "relation": "daughter", "phone": "+357 99 654321"}
        self.guardian_req: dict | None = None
        self.guardians: set[Client] = set()

    # ---- events ---------------------------------------------------------------------
    def rel(self) -> float:
        """Seconds since the call (or the SME batch) started, for event timestamps."""
        t0 = self.s.t0 or (self.sme.t0 if hasattr(self, "sme") else 0.0)   # SME events count from batch load
        return round(time.time() - t0, 2) if t0 else 0.0

    def emit(self, ev: dict) -> None:
        """Timestamp an event, keep it for replay and send it to every dashboard."""
        ev.setdefault("t", round(time.time(), 3))
        ev.setdefault("rel", self.rel())
        self.history.append(ev)
        if len(self.history) > HISTORY_MAX:
            del self.history[:HISTORY_TRIM]
        for d in list(self.dashboards):
            d.send(ev)

    def emit_api(self, a: dict) -> None:
        """One row of the dashboard's API log."""
        self.emit({"type": "api", **a})

    def logline(self, msg: str, level: str = "info") -> None:
        """One line of the dashboard's server log."""
        self.emit({"type": "log", "level": level, "msg": msg})

    def node(self, nid: str, status: str, evidence: str = "", ms: float | None = None, **extra: Any) -> None:
        """Update one pipeline node (pending | running | pass | warn | fail | skip)."""
        st = {"id": nid, "status": status, "evidence": evidence, "ms": None if ms is None else round(ms, 1),
              "mock": MOCK_NODES.get(nid, False), **extra}
        self.s.nodes[nid] = st
        self.emit({"type": "node", **st})

    def timeline(self, label: str, kind: str = "info") -> None:
        """One entry of the call timeline."""
        self.emit({"type": "timeline", "label": label, "kind": kind})

    def phone(self, role: str, msg: dict) -> None:
        """Send to one phone (caller | customer) if it is connected."""
        c = self.phones.get(role)
        if c:
            c.send(msg)

    def phones_all(self, msg: dict) -> None:
        """Send to every connected phone."""
        for c in self.phones.values():
            c.send(msg)

    def snapshot(self) -> dict:
        """Everything a newly opened dashboard needs to draw the current state."""
        return {"type": "snapshot", "state": self.public_state(), "nodes": self.s.nodes,
                "node_defs": [{"id": i, "label": label, "mock": MOCK_NODES.get(i, False)} for i, label in NODES],
                "history": self.history[-SNAPSHOT_HISTORY:], "risk": self.s.last_risk, "boc": self.boc.status(),
                "stt": {"ready": self.engine.ready, "label": self.engine.label(), "error": self.engine.error},
                "llm": {"enabled": self.judge.enabled, "model": self.judge.model},
                "device": self.s.device, "clock": self.clock_override,
                "payments": [p.public() for p in self.s.payments.values()], "sme": self.sme.public(),
                "guardian": self.guardian_public()}

    def public_state(self) -> dict:
        """Call state for dashboards."""
        s = self.s
        return {"call_id": s.id, "scenario": s.scenario, "caller_id": s.caller_id, "lang": s.lang, "state": s.state,
                "t0": s.t0, "registry": s.registry_hit, "telco": s.telco, "consent": sorted(s.consent_ack),
                "customer": {"name": CUSTOMER["name"], "trusted": CUSTOMER["trusted_contact"]},
                "phones": sorted(self.phones)}

    def push_state(self) -> None:
        """Broadcast the call state to dashboards and phones (and let SME mode re-score on a call change)."""
        st = {"type": "state", "state": self.public_state()}
        self.emit(st)
        self.phones_all({"type": "state", "state": self.phone_state()})
        self.sme.on_state()

    def phone_state(self) -> dict:
        """Call state for the phones (what the customer's screen shows, e.g. the saved contact name)."""
        s = self.s
        bank_number = s.caller_id.replace(" ", "").lstrip("+").removeprefix("357") in mocks.BOC_NUMBERS
        contact = "Τράπεζα Κύπρου · Bank of Cyprus" if bank_number else ""
        return {"call_id": s.id, "state": s.state, "caller_id": s.caller_id, "contact": contact, "scenario": s.scenario,
                "lang": s.lang, "registry": s.registry_hit, "banner": s.banner,
                "tier": s.last_risk.get("tier") if s.last_risk else "T0",
                "demo_label": texts.DEMO_LABEL, "consent_text": texts.CONSENT, "phones": sorted(self.phones)}

    # ---- scenario ---------------------------------------------------------------------
    async def arm(self, scenario: str, caller_id: str, lang: str) -> None:
        """Prepare call A (real BoC agent: registry token written) or B (scammer spoofing caller_id)."""
        if self.s.state in ("ringing", "connected"):
            await self.end_call("re-armed")
        self.s = CallState.blank()
        self.history.clear()
        self.guardian_clear()
        self.s.id = "call-" + uuid.uuid4().hex[:8]
        self.s.scenario, self.s.caller_id, self.s.lang = scenario, caller_id.strip() or "22128000", lang
        self.s.route = "boc_trunk" if scenario == "A" else "intl_gateway"
        self.s.state = "armed"
        self.registry.clear()
        if scenario == "A":
            tok = self.registry.write(CUSTOMER["id"], "Maria K. (Retail Banking)", self.s.caller_id)
            self.emit_api({"method": "POST", "path": "/mock/boc-call-registry", "status": 201, "ms": 1.2, "mock": True,
                           "note": "contact centre: calling " + CUSTOMER["id"]})
            self.logline(f"BoC CTI wrote call token {tok['token']} for {CUSTOMER['id']} (agent {tok['agent']})")
        for nid, _ in NODES:
            self.node(nid, "pending")
        name = {"A": "Call A: real BoC agent", "B": "Call B: scammer spoofing " + self.s.caller_id}[scenario]
        self.logline(f"armed {name} · lang={lang} · route={self.s.route}")
        self.timeline("armed: " + name)
        self.push_state()

    async def dial(self) -> None:
        """The caller dials: the customer phone rings."""
        if self.s.state not in ("armed", "ended", "idle"):
            return
        if self.s.state != "armed":
            await self.arm(self.s.scenario or "B", self.s.caller_id or "22128000", self.s.lang or "el")
        self.s.state = "ringing"
        self.s.t0 = time.time()
        self.timeline(f"ringing: {self.s.caller_id} → customer", "call")
        self.logline(f"incoming call presented as {self.s.caller_id}")
        self.push_state()

    async def answer(self) -> None:
        """The customer answers: start STT per speaker, run the caller-ID + registry checks, show consent, score."""
        if self.s.state != "ringing":
            return
        s = self.s
        s.state = "connected"
        s.t_connect = time.time()
        self.timeline("customer answered · call connected", "call")
        self.node("call", "pass", "2 parties joined · server relay up (16 kHz PCM over WebSocket)", 0.0)
        self.push_state()
        for role in ("caller", "customer"):
            s.streams[role] = SpeakerStream(role, self.engine, self.cfg["stt"], lambda: (None if s.lang == "auto" else s.lang),
                                            self.on_transcript)
        # caller-ID check (mock telco)
        self.node("callerid", "running")
        t = time.perf_counter()
        await asyncio.sleep(0.05)
        s.telco = mocks.telco_cli_risk(s.caller_id, s.route)
        ms = (time.perf_counter() - t) * 1000
        self.emit_api({"method": "GET", "path": f"/mock/telco/cli-risk?msisdn={s.caller_id}", "status": 200, "ms": ms, "mock": True})
        if s.telco["spoofed"]:
            self.node("callerid", "fail", s.telco["reason"] + " → spoofed", ms)
            s.signals["caller_id_risk"] = 1.0
        else:
            self.node("callerid", "pass", f"{s.telco['ingress']} · {s.telco['reason']}", ms)
        # BoC call registry
        self.node("registry", "running")
        t = time.perf_counter()
        await asyncio.sleep(0.03)
        reg = self.registry.lookup(CUSTOMER["id"])
        ms = (time.perf_counter() - t) * 1000
        self.emit_api({"method": "GET", "path": f"/mock/boc-call-registry?customer={CUSTOMER['id']}", "status": 200, "ms": ms,
                       "mock": True})
        s.registry_hit = reg
        if reg["boc_calling"]:
            self.node("registry", "pass", f"BoC IS calling: {reg['agent']} · token {reg['token']}", ms)
            s.banner = {"kind": "verified", **texts.VERIFIED, "agent": reg["agent"]}
        else:
            self.node("registry", "fail", "No BoC call to this customer right now → BoC is NOT on this call", ms)
            s.signals["no_boc_token"] = 1.0
            s.banner = {"kind": "not_calling", **texts.NOT_CALLING}
        self.phone("customer", {"type": "banner", "banner": s.banner})
        self.timeline(("✓ registry: BoC is calling" if reg["boc_calling"] else "✗ registry: BoC NOT calling"),
                      "ok" if reg["boc_calling"] else "bad")
        # consent notice on BOTH phones
        self.node("consent", "running", "beep + notice sent to both phones")
        self.phones_all({"type": "consent", "text": texts.CONSENT})
        self.node("transcript", "running", f"{self.engine.label()} · RAM ring {self.cfg['stt']['ring_seconds']} s per speaker"
                  if self.engine.ready else f"STT loading… ({self.engine.error or 'model warming up'})")
        self.node("cues", "running", "EL / Greeklish / EN / RU rules · no cues yet")
        if self.judge.enabled:
            llm = self.cfg["llm"]
            self.node("llm", "running", f"{self.judge.model} every {llm['every_s']} s on the last {llm['window_s']:.0f} s")
            s.judge_task = asyncio.get_running_loop().create_task(self.judge_loop(s.id))
        else:
            self.node("llm", "skip", "no ANTHROPIC_API_KEY → rules only")
        self.apply_device(log_change=False)
        self.push_state()
        self.recompute("call connected")

    def consent_ack(self, role: str) -> None:
        """A phone acknowledged the "this call is analysed" notice."""
        self.s.consent_ack.add(role)
        both = {"caller", "customer"} <= self.s.consent_ack
        self.node("consent", "pass" if both else "running",
                  f"beep + \"analysed by Lemon\" notice shown · acknowledged by: {', '.join(sorted(self.s.consent_ack))}")
        if both:
            self.timeline("consent notice played on both phones", "ok")
        self.push_state()

    # ---- audio relay -------------------------------------------------------------------
    def audio(self, role: str, data: bytes) -> None:
        """Relay one PCM frame to the other party (unless on hold) and feed this speaker's STT stream."""
        s = self.s
        if s.state != "connected":
            return
        other = "customer" if role == "caller" else "caller"
        c = self.phones.get(other)
        if c and not s.hold:   # on hold (Lemon level 5/6): the parties can't hear each other, Lemon still listens
            c.send(data)
        s.relay_bytes += len(data)
        st = s.streams.get(role)
        if st:
            st.feed(data)

    # ---- transcript + cues ----------------------------------------------------------------
    async def on_transcript(self, r: dict) -> None:
        """A partial/final STT result: show it, and score what the CALLER asks for (scam cues)."""
        s = self.s
        if s.state != "connected":
            return
        key = (r["role"], r["utt"])
        if key in s.finalised:
            return
        if r["final"]:
            s.finalised.add(key)
            s.transcript.append({"role": r["role"], "text": r["text"], "t": time.time(), "utt": r["utt"]})
            if len(s.transcript) > TRANSCRIPT_MAX:  # bounded
                s.transcript.pop(0)
            s.partials.pop(r["role"], None)
            s.lat.append(r["delay_ms"])
        else:
            s.partials[r["role"]] = r["text"]
        self.emit({"type": "transcript", **r})
        n = len(s.transcript)
        lat = sorted(s.lat)
        med = lat[len(lat) // 2] if lat else None
        self.node("transcript", "running", f"{n} final segments · ASR {r['asr_ms']} ms · delay median {med} ms"
                  if med is not None else f"partial · ASR {r['asr_ms']} ms")
        # cues: what the CALLER asks for (customer side is shown but not scored)
        if r["role"] != "caller":
            return
        t0 = time.perf_counter()
        hits = detect(r["text"])
        ms = (time.perf_counter() - t0) * 1000
        new = []
        for h in hits:
            if h.code == "cue_bank_claim" and s.registry_hit and s.registry_hit.get("boc_calling"):
                continue  # claim is true: verified by the registry token
            if h.code not in s.cues or h.confidence > s.cues[h.code]["confidence"]:
                fresh = h.code not in s.cues
                s.cues[h.code] = {"confidence": h.confidence, "evidence": h.evidence, "rel": self.rel()}
                s.signals[h.code] = h.confidence
                if fresh:
                    new.append(h)
        if new:
            for h in new:
                sig = self.cfg["signals"][h.code]
                self.emit({"type": "cue", "code": h.code, "confidence": h.confidence, "evidence": h.evidence,
                           "w": sig["w"], "el": sig["el"], "en": sig["en"], "final": r["final"]})
                self.timeline(f"cue: {sig['en']}", "warn")
            strong = STRONG_CUES & set(s.cues)
            status = "fail" if strong else "warn"
            self.node("cues", status, " · ".join(f"{c.replace('cue_', '')} ({s.cues[c]['confidence']:.1f})" for c in s.cues), ms)
            self.recompute("call content")

    async def judge_loop(self, call_id: str) -> None:
        """While the call lasts: send the last window of transcript to the LLM judge when it has grown."""
        every = float(self.cfg["llm"]["every_s"])
        window = float(self.cfg["llm"]["window_s"])
        last_n = 0
        while self.s.id == call_id and self.s.state == "connected":
            await asyncio.sleep(every)
            s = self.s
            if s.id != call_id or s.state != "connected" or len(s.transcript) == last_n:
                continue
            last_n = len(s.transcript)
            cutoff = time.time() - window
            win = "\n".join(f"{x['role'].upper()}: {x['text']}" for x in s.transcript if x["t"] >= cutoff)
            t = time.perf_counter()
            res = await self.judge.judge(win)
            ms = (time.perf_counter() - t) * 1000
            if s.id != call_id:
                return
            self.emit_api({"method": "POST", "path": "api.anthropic.com/v1/messages (" + self.judge.model + ")",
                           "status": 200 if res else "ERR", "ms": ms, "mock": False})
            if not res:
                continue
            lik = res["scam_likelihood"]
            s.llm = res
            s.signals["llm_judge"] = max(0.0, (lik - 0.5) * 2)
            self.node("llm", "fail" if lik >= 0.7 else ("warn" if lik >= 0.4 else "pass"),
                      f"likelihood {lik:.2f} · {', '.join(res['cues']) or 'no cues'} · {res['explanation_en']}", ms,
                      explanation_el=res["explanation_el"])
            self.recompute("LLM judge")

    # ---- device signals -------------------------------------------------------------------
    def set_device(self, key: str, on: bool) -> None:
        """Simulated device signal toggled on the dashboard (only the keys in DEVICE_TOGGLES)."""
        if key not in DEVICE_TOGGLES:
            return
        self.s.device[key] = bool(on)
        self.timeline(f"device: {key.replace('_', ' ')} {'ON' if on else 'off'}", "warn" if on else "info")
        self.apply_device()
        if self.s.state == "connected":
            self.recompute("device signal")

    def apply_device(self, log_change: bool = True) -> None:
        """Turn the device toggles into fusion signals and update the device node."""
        s, d = self.s, self.s.device
        in_call = s.state == "connected"
        s.signals["remote_access"] = 1.0 if (d.get("remote_app") or d.get("screen_share")) else 0.0
        s.signals["boc_sms_link"] = 1.0 if d.get("boc_sms_link") else 0.0
        s.signals["app_opened_mid_call"] = 1.0 if (d.get("app_opened_mid_call") and in_call) else 0.0
        on = [k for k in DEVICE_TOGGLES if d.get(k)]
        status = "fail" if (d.get("remote_app") or d.get("screen_share")) else ("warn" if on else "pass")
        self.node("device", status, ("simulated: " + ", ".join(k.replace("_", " ") for k in on)) if on
                  else "no remote access · no screen share · no BoC SMS with link (simulated)")
        self.emit({"type": "device", "device": d})

    def opened_app(self) -> None:
        """Customer opened the bank app while on the call: a real (not toggled) signal."""
        if self.s.state == "connected" and not self.s.device.get("app_opened_mid_call"):
            self.s.device["app_opened_mid_call"] = True
            self.timeline("banking app opened mid-call", "warn")
            self.apply_device()
            self.recompute("app opened mid-call")

    # ---- fusion + call-phase actions -------------------------------------------------------
    def active(self) -> dict:
        """The session's signals that are currently present (strength > 0)."""
        return {k: v for k, v in self.s.signals.items() if v and v > 0}

    def recompute(self, why: str, payment: Payment | None = None) -> Result:
        """Fuse the session signals (plus a payment's), publish the risk and, outside a payment, act on the phone."""
        s = self.s
        sig = self.active()
        if payment:
            sig.update({k: v for k, v in payment.signals.items() if v})
        t = time.perf_counter()
        r = self.fusion.fuse(sig)
        ms = (time.perf_counter() - t) * 1000
        d = r.to_dict()
        d["why"] = why
        d["fusion_ms"] = round(ms, 3)
        s.last_risk = d
        s.max_score = max(s.max_score, r.score)
        self.emit({"type": "risk", **d})
        top = ", ".join(c["code"] for c in r.contributions[:4]) or "prior only"
        self.node("fusion", {"T0": "pass", "T1": "warn", "T2": "warn"}.get(r.tier, "fail"),
                  f"σ({self.fusion.prior:+.1f} {r.z - self.fusion.prior:+.2f}) = {r.score:.2f} · {top}"
                  + (" · content capped" if r.content_capped else ""), ms)
        rules = "; ".join(h["id"] for h in r.hard_rules)
        self.node("tier", {"T0": "pass", "T1": "warn", "T2": "warn"}.get(r.tier, "fail"),
                  f"{r.tier} (score band {r.tier_from_score})" + (f" · hard rule {rules}" if rules else ""))
        if not payment:
            self.call_phase_action(r)
        return r

    def call_phase_action(self, r: Result) -> None:
        """During a call (no payment yet): T1 nudge banner or T2+ interstitial on the customer phone, once per change."""
        s = self.s
        if s.state != "connected":
            return
        rank = TIERS.index(r.tier)
        if rank <= TIERS.index(s.call_action_tier) and r.contributions[:1] == s.last_top[:1]:
            return
        top_code = next((c["code"] for c in r.contributions if c["code"] in texts.NUDGE), "default")
        s.last_top = r.contributions[:1]
        if rank < 1:
            if s.call_action_tier == "T0":
                self.node("action", "pass", "T0: silent · reason codes logged")
            return
        if rank <= TIERS.index(s.call_action_tier) and top_code == s.call_action_code:
            return
        s.call_action_tier, s.call_action_code = r.tier, top_code
        msg = texts.NUDGE[top_code]
        if r.tier == "T1":
            self.phone("customer", {"type": "nudge", "tier": "T1", **msg})
            self.node("action", "warn", f"T1 banner sent: “{msg['en']}”")
        else:
            reasons = [{"el": c["el"], "en": c["en"]} for c in r.contributions[:3]]
            self.phone("customer", {"type": "interstitial", "tier": r.tier, "title": texts.T2_TITLE, "nudge": msg,
                                    "reasons": reasons, "questions": texts.QUESTIONS})
            self.node("action", "warn" if r.tier == "T2" else "fail",
                      f"{r.tier} warning + questions sent: “{texts.T2_TITLE['en']}” · payments will need a "
                      f"{self.cfg['payment']['cooling_off_s']} s cooling-off")
        self.timeline(f"→ phone: {r.tier} {msg['en'][:60]}", "warn")

    # ---- payments --------------------------------------------------------------------------
    def payees(self) -> list[dict]:
        """The demo address book for the phone's payment screen."""
        return [{"id": p["id"], "name": p["name"], "label": p["label"], "iban": fmt_iban(p["iban"])} for p in SAVED_PAYEES]

    def now_hour(self) -> int:
        """Current hour in Nicosia, or the demo clock override."""
        return self.clock_override if self.clock_override is not None else datetime.now(TZ).hour

    async def check_payment(self, iban: str, name: str, amount: float, details: str, device: str, ip: str) -> dict:
        """Hold point 1 (before /payments/initiate): BoC balance + statement, VoP, mule list, fusion, then the tier's action."""
        s = self.s
        iban = norm_iban(iban)
        if not iban_valid(iban):
            return {"error": "invalid_iban", "el": "Μη έγκυρο IBAN", "en": "Invalid IBAN"}
        if not (0 < amount <= MAX_PAYMENT_EUR):
            return {"error": "invalid_amount", "el": "Μη έγκυρο ποσό", "en": "Invalid amount"}
        p = Payment(id="pay-" + uuid.uuid4().hex[:8], iban=iban, name=name.strip()[:70], amount=round(amount, 2),
                    details=details[:60])
        s.payments[p.id] = p
        in_call = s.state == "connected"
        self.timeline(f"payment attempt €{p.amount:,.2f} → {fmt_iban(iban)[:9]}…", "pay")
        self.node("payment", "running",
                  f"€{p.amount:,.2f} to {p.name} · {fmt_iban(iban)}" + (" · DURING A CALL" if in_call else ""))
        # BoC sandbox: balance + statement baseline (hold point 1 is before initiate)
        self.node("boc", "running", f"{self.boc.mode.upper()} · balance + statement")
        t = time.perf_counter()
        try:
            balance = await self.boc.balance()
            stmt = await self.boc.statement()
        except BocError as e:
            self.node("boc", "fail", f"sandbox error: {e}")
            p.status = "failed"
            return {"error": "boc", "el": "Σφάλμα τράπεζας", "en": f"Bank error: {e}"}
        bms = (time.perf_counter() - t) * 1000
        amounts = self.ledger.amounts()
        aid = self.boc.account_id()
        src_b, src_s = self.boc.source.get(f"balance:{aid}", "?"), self.boc.source.get(f"statement:{aid}", "?")
        real_data = self.boc.real and not src_s.startswith("mock")
        if real_data:
            amounts += [float(x["transactionAmount"]["amount"]) for x in stmt if x.get("dcInd", "DEBIT") == "DEBIT"]
        a_sorted = sorted(amounts)
        p95 = a_sorted[int(round(0.95 * (len(a_sorted) - 1)))] if a_sorted else 0
        med = a_sorted[len(a_sorted) // 2] if a_sorted else 0
        known = self.ledger.known_payee(iban)
        hour = self.now_hour()
        hshare = self.ledger.hour_share(hour)
        fell_back = self.boc.real and (src_b.startswith("mock") or src_s.startswith("mock"))
        label = ("REAL sandbox" if self.boc.real else "MOCK (same shapes)") + ("" if src_b in ("real", "mock") else f" · balance: {src_b}")
        if fell_back:
            label = f"REAL sandbox refused → labelled MOCK values ({src_b if src_b.startswith('mock') else src_s})"
            self.logline("BoC sandbox refused an account read → labelled MOCK values for this check", "warn")
        self.node("boc", "warn" if fell_back else "pass", f"{label} · available €{balance:,.2f} · "
                  f"{len(stmt)} statement rows · ledger p95 €{p95:,.0f}, median €{med:,.0f}", bms, mock=not real_data)
        # VoP + mule
        t = time.perf_counter(); await asyncio.sleep(0.04)
        p.vop = mocks.vop(iban, p.name)
        vms = (time.perf_counter() - t) * 1000
        self.emit_api({"method": "POST", "path": "/mock/vop", "status": 200, "ms": vms, "mock": True, "note": p.vop["result"]})
        self.node("vop", {"MATCH": "pass", "NOT_POSSIBLE": "warn"}.get(p.vop["result"], "fail"),
                  f"{p.vop['result']}: {p.vop['description']}", vms)
        t = time.perf_counter(); await asyncio.sleep(0.03)
        mule = mocks.consortium_iban_risk(iban)
        mms = (time.perf_counter() - t) * 1000
        self.emit_api({"method": "GET", "path": f"/mock/consortium/iban-risk?h={mule['iban_hash'][:10]}…", "status": 200, "ms": mms,
                       "mock": True})
        self.node("mule", "fail" if mule["listed"] else "pass",
                  (f"LISTED: {mule['reports']} reports from {mule['banks']} banks since {mule['first_seen']}" if mule["listed"]
                   else "not on the shared list") + " (hashed IBAN only)", mms)
        p.signals = {
            "first_time_payee": 0.0 if known else 1.0,
            "amount_p95": 1.0 if amount > p95 else 0.0,
            "balance_50": 1.0 if amount > 0.5 * balance else 0.0,
            "vop_mismatch": 1.0 if p.vop["result"] in ("NO_MATCH", "CLOSE_MATCH") else 0.0,
            "mule_list": 1.0 if mule["listed"] else 0.0,
            "unusual_hour": 1.0 if hshare < float(self.cfg["payment"]["unusual_hour_share"]) else 0.0,
        }
        facts = [("new payee" if not known else "known payee"), f"{amount / max(med, 1):.1f}× median",
                 f"{amount / max(balance, 1) * 100:.0f}% of balance", f"hour {hour:02d}:xx ({hshare * 100:.0f}% of history)"]
        self.node("payment", "warn" if any(p.signals.values()) or in_call else "pass",
                  f"€{p.amount:,.2f} to {p.name} · " + " · ".join(facts))
        r = self.recompute("payment attempt", payment=p)
        p.tier, p.score = r.tier, r.score
        p.reasons = [{"code": c["code"], "el": c["el"], "en": c["en"], "logodds": c["logodds"]} for c in r.contributions]
        # carry this payment's evidence into the session (latest payment context)
        for k in PAYMENT_SIGNALS:
            s.signals[k] = p.signals[k]
        self.audit("payment_check", p, r)
        res = await self.apply_tier(p, r, device, ip)
        self.emit({"type": "payment", "payment": p.public()})
        return res

    async def apply_tier(self, p: Payment, r: Result, device: str, ip: str) -> dict:
        """T4 block · T3 initiate but withhold SCA/execute (hold) · T2 cooling-off + questions · T1 nudge · T0 proceed."""
        s = self.s
        base = {"payment": p.public(), "tier": p.tier, "score": round(p.score, 3),
                "reasons": p.reasons[:4], "hard_rules": r.hard_rules, "registry": s.registry_hit,
                "not_calling": s.state == "connected" and not (s.registry_hit or {}).get("boc_calling")}
        top_code = next((c["code"] for c in r.contributions if c["code"] in texts.NUDGE), "default")
        if p.tier == "T4":
            p.status = "blocked"
            self.node("action", "fail", "T4: BLOCKED before /payments/initiate · card-freeze prompt sent · fraud team alerted (mock)")
            self.timeline("T4 BLOCK: payment stopped before initiate", "bad")
            self.logline(f"{p.id} BLOCKED (T4) · no BoC call made · card freeze offered", "bad")
            return {**base, "action": "block", "msg": texts.BLOCK, "card_id": CUSTOMER["card_id"]}
        if p.tier == "T3":
            await self.initiate(p, device, ip)
            if p.status == "failed":
                return {**base, "action": "error", "msg": {"el": "Σφάλμα τράπεζας", "en": "Bank error"}}
            p.status = "held"
            self.node("action", "fail", f"T3: HOLD · BoC payment {p.boc_payment_id[:8]}… initiated, SCA + /execute WITHHELD · "
                      f"trusted contact {CUSTOMER['trusted_contact']['name']} notified (mock push) · in-app call-back offered")
            self.timeline("T3 HOLD: /execute withheld, trusted contact notified", "bad")
            self.logline(f"push → trusted contact {CUSTOMER['trusted_contact']['name']} (mock): 'Andreas may be on a scam call'", "warn")
            return {**base, "action": "hold", "msg": texts.HOLD, "trusted": CUSTOMER["trusted_contact"]}
        if p.tier == "T2":
            p.status = "cooling"
            secs = int(self.cfg["payment"]["cooling_off_s"])
            p.cooling_until = time.time() + secs
            self.node("action", "warn", f"T2: {secs} s cooling-off + 3 scam questions on the phone · VoP result shown")
            self.timeline(f"T2: {secs} s cooling-off + questions", "warn")
            return {**base, "action": "questions", "cooling_off_s": secs, "questions": texts.QUESTIONS,
                    "msg": texts.NUDGE[top_code], "cooling": {k: v.format(s=secs) for k, v in texts.COOLING.items()}}
        if p.tier == "T1":
            p.status = "warn"
            self.node("action", "warn", f"T1 nudge: “{texts.NUDGE[top_code]['en']}”")
            return {**base, "action": "nudge", "msg": texts.NUDGE[top_code]}
        p.status = "warn"
        self.node("action", "pass", "T0: silent · reason codes logged · continue to SCA")
        return {**base, "action": "proceed", "msg": texts.OK}

    async def initiate(self, p: Payment, device: str, ip: str) -> None:
        """BoC /payments/initiate (JWS-signed); a refusal in real mode falls back to the labelled MOCK if allowed."""
        payload = self.boc.payment_payload(p.iban, p.amount, p.details or "Lemon checked payment")
        # customerSessionId is mandatory for BoC: the call id, or this payment's id when no call is live
        args = (device or "unknown", ip, self.s.id or f"app-{p.id}", int(self.s.t0 or time.time()))
        use_mock = not self.boc.real
        try:
            try:
                res = await self.boc.initiate(await self.boc.sign(payload, mock=use_mock), *args, mock=use_mock)
            except (BocError, KeyError, TypeError) as e:
                if use_mock or not self.boc.fallback:
                    raise
                # real sandbox refused (e.g. its per-subscription request cap): keep the demo honest + running
                use_mock = True
                self.node("boc", "warn", f"BoC sandbox refused /payments/initiate ({str(e)[:80]}) → this payment runs on the labelled MOCK",
                          mock=True)
                self.logline(f"{p.id}: BoC sandbox refused initiate → labelled MOCK fallback for this payment", "warn")
                res = await self.boc.initiate(await self.boc.sign(payload, mock=True), *args, mock=True)
            p.boc_payment_id = res["payment"]["paymentId"]
            p.boc_mock = use_mock
            p.status = "initiated"
            self.timeline(f"BoC /payments/initiate → {p.boc_payment_id[:8]}…" + (" (MOCK)" if use_mock else " (REAL sandbox)"), "pay")
        except (BocError, KeyError, TypeError) as e:
            p.status = "failed"
            self.node("boc", "fail", f"initiate failed: {e}")

    async def confirm(self, pid: str, answers: dict | None, device: str, ip: str) -> dict:
        """The customer continues: after cooling-off, a YES to any scam question escalates to a T3 hold; else on to SCA."""
        p = self.s.payments.get(pid)
        if not p:
            return {"error": "unknown payment"}
        if p.status == "cooling":
            if time.time() < p.cooling_until:
                return {"error": "cooling", "left": round(p.cooling_until - time.time())}
            p.answers = answers or {}
            if any(p.answers.get(q["id"]) for q in texts.QUESTIONS):
                # the customer confirms the scam script -> escalate to a hold
                p.tier = "T3"
                self.timeline("customer answered YES to a scam question → escalate to T3 hold", "bad")
                self.logline(f"{p.id}: scam-question answered yes → hold")
                r = self.fusion.fuse({**self.active(), **{k: v for k, v in p.signals.items() if v}})
                res = await self.apply_tier(p, r, device, ip)
                self.emit({"type": "payment", "payment": p.public()})
                return res
        if p.status in ("blocked", "held", "cancelled", "completed"):
            return {"error": f"payment is {p.status}"}
        if not p.boc_payment_id:
            await self.initiate(p, device, ip)
            if p.status == "failed":
                return {"error": "boc initiate failed"}
        return self.to_sca(p)

    def to_sca(self, p: Payment) -> dict:
        """Release a payment to the SCA redirect (BoC sandbox login, or the mock SCA page)."""
        p.status = "sca"
        url = self.boc.sca_url(p.boc_payment_id, state=p.id, mock=p.boc_mock)
        self.node("action", "pass" if p.tier in ("T0", "T1") else "warn",
                  f"{p.tier}: released to SCA redirect ({'mock SCA' if p.boc_mock else 'BoC sandbox login'})")
        self.timeline("→ SCA redirect", "pay")
        self.emit({"type": "payment", "payment": p.public()})
        return {"payment": p.public(), "action": "sca", "url": url}

    async def release(self, pid: str) -> dict:
        """The bank agent releases a held payment after an authenticated call-back."""
        p = self.s.payments.get(pid)
        if not p or p.status != "held":
            return {"error": "not held"}
        self.timeline("call-back done: agent released the hold", "ok")
        self.logline(f"{p.id} released after authenticated call-back")
        res = self.to_sca(p)
        self.phone("customer", {"type": "payment", "update": "released", **res})
        return res

    async def cancel(self, pid: str, by: str) -> dict:
        """Cancel a payment that has not completed (by the customer or the bank agent)."""
        p = self.s.payments.get(pid)
        if not p or p.status in ("completed", "cancelled"):
            return {"error": "not cancellable"}
        p.status = "cancelled"
        self.timeline(f"payment cancelled by {by} · /execute never called", "ok")
        self.node("action", "pass", f"payment cancelled by {by}: money never left the account")
        self.audit("payment_cancelled", p, None)
        self.phone("customer", {"type": "payment", "update": "cancelled", "payment": p.public()})
        self.emit({"type": "payment", "payment": p.public()})
        return {"payment": p.public()}

    async def sca_done(self, pid: str, code: str) -> dict:
        """SCA callback: execute the payment at BoC and record it in the ledger when completed."""
        p = self.s.payments.get(pid)
        if not p or p.status != "sca":
            return {"error": "no payment awaiting SCA"}
        try:
            res = await self.boc.execute(p.boc_payment_id, code, mock=p.boc_mock)
        except BocError as e:
            p.status = "failed"
            self.node("boc", "fail", f"execute failed: {e}")
            return {"error": str(e)}
        p.status = "completed" if res.get("code") == "CPLT" else "failed"
        p.ref = res.get("refNumber")
        if p.status == "completed":
            saved = next((x["label"] for x in SAVED_PAYEES if norm_iban(x["iban"]) == p.iban), None)
            self.ledger.record(p.iban, p.amount, label=saved or "Lemon payment")   # address-book label only, never a new payee's name
        self.timeline(f"/execute → {res.get('code')} ref {p.ref}", "ok" if p.status == "completed" else "bad")
        self.node("boc", "pass", f"/payments/{{id}}/execute → {res.get('code')} · ref {p.ref}")
        self.audit("payment_executed", p, None)
        self.phone("customer", {"type": "payment", "update": p.status, "payment": p.public()})
        self.emit({"type": "payment", "payment": p.public()})
        return {"payment": p.public()}

    def freeze(self) -> dict:
        """The customer freezes their card (mock card API)."""
        res = mocks.freeze_card(CUSTOMER["card_id"])
        self.emit_api({"method": "POST", "path": f"/mock/cards/{CUSTOMER['card_id']}/freeze", "status": 200, "ms": 2.0,
                       "mock": True})
        self.timeline("card frozen by customer", "ok")
        self.node("action", "fail", f"card {CUSTOMER['card_id']} FROZEN by the customer (mock) · fraud team outreach queued")
        return res

    def unfreeze(self) -> dict:
        """The customer unfreezes their card (mock card API)."""
        res = mocks.unfreeze_card(CUSTOMER["card_id"])
        self.emit_api({"method": "POST", "path": f"/mock/cards/{CUSTOMER['card_id']}/unfreeze", "status": 200, "ms": 2.0,
                       "mock": True})
        self.timeline("card unfrozen by customer", "info")
        return res

    async def reset(self) -> None:
        """Demo reset: end any call, start again from a blank state (level 1), unfreeze the demo
        card and refresh every open screen."""
        await self.end_call("reset")
        mocks.unfreeze_card(CUSTOMER["card_id"])
        self.s = CallState.blank()
        self.history.clear()
        self.guardian_clear()
        self.registry.clear()
        self.clock_override = None
        self.logline("demo reset: blank state, card unfrozen")
        snap = {**self.snapshot(), "reset": True}   # tells the phone to drop Lemon's overlays + lock
        for d in list(self.dashboards):
            d.send(snap)
        self.phones_all({"type": "state", "state": self.phone_state()})

    # ---- Lemon prevention ladder (L4 warning · L5 call on hold · L6 AI voice check · L7 guardian) ----
    PREVENT_STEPS = ("badge", "warn", "hold", "voice", "guardian", "owner")
    PREVENT_STATUS = ("on", "wait", "done", "skip")

    def prevent(self, step: str, status: str, note: str = "") -> None:
        """The phone reports what Lemon did on it, so every screen's prevention row follows."""
        if step not in self.PREVENT_STEPS or status not in self.PREVENT_STATUS:
            return
        self.emit({"type": "prevent", "step": step, "status": status, "note": note[:140]})
        if status in ("on", "wait"):
            self.timeline(f"Lemon {step}: {note or status}"[:160], "bad" if step in ("hold", "voice", "guardian", "owner") else "info")

    def set_hold(self, on: bool, by: str = "Lemon") -> None:
        """Put the caller on hold (the parties stop hearing each other; Lemon keeps listening) or resume."""
        s = self.s
        if s.state != "connected" or s.hold == on:
            return
        s.hold = on
        self.timeline(("⏸ Lemon put the caller on hold (Lemon keeps listening)" if on else "▶ call resumed") + f" · by {by}",
                      "bad" if on else "info")
        self.logline(f"call {'on hold' if on else 'resumed'} ({by}): audio relay {'paused' if on else 'on'}, speech checks continue")
        self.phone("caller", {"type": "hold", "on": on})
        self.emit({"type": "hold", "on": on})

    def guardian_public(self) -> dict:
        """Guardian state for screens: who, the open request (pattern labels only) and how many guardian screens are open."""
        return {"guardian": self.guardian, "req": self.guardian_req, "online": len(self.guardians),
                "customer": CUSTOMER["name"]}

    def guardian_push(self, status: str) -> None:
        """Broadcast the guardian state to dashboards and guardian phones."""
        g = {"type": "guardian", "status": status, **self.guardian_public()}
        self.emit(g)
        for c in list(self.guardians):
            c.send(g)

    def guardian_set(self, name: str, relation: str, phone: str = "") -> None:
        """Choose the guardian (whitespace collapsed, lengths clipped)."""
        name = " ".join(name.split())[:40]
        if not name:
            return
        self.guardian = {"name": name, "relation": " ".join(relation.split())[:30] or "family",
                         "phone": " ".join(phone.split())[:20] or self.guardian.get("phone", "")}
        self.logline(f"guardian set: {self.guardian['name']} ({self.guardian['relation']})")
        self.guardian_push("set")

    def guardian_request(self, level: int, reasons: list, why: str = "", amount: float | None = None) -> None:
        """Lemon asks the guardian to approve or block (one pending request at a time; fields clipped)."""
        if self.guardian_req and self.guardian_req["status"] == "pending":
            return
        self.guardian_req = {"id": "g-" + uuid.uuid4().hex[:6], "t": round(time.time(), 1), "status": "pending",
                             "level": max(1, min(7, int(level or 7))), "why": str(why)[:160],
                             "reasons": [str(r)[:80] for r in (reasons or [])][:6],
                             "amount": round(float(amount), 2) if isinstance(amount, (int, float)) else None}
        self.timeline(f"Lemon asked the guardian ({self.guardian['name']}) to approve or block", "bad")
        self.logline(f"guardian request → {self.guardian['name']}: {self.guardian_req['why'] or 'level 7'} "
                     f"({len(self.guardians)} guardian screen(s) open)", "warn")
        self.guardian_push("pending")

    def guardian_answer(self, rid: str, verdict: str, by: str = "guardian") -> None:
        """approve | block (freezes the card) | call (the request stays open while the guardian calls the customer)."""
        r = self.guardian_req
        if not r or r["status"] != "pending" or (rid and rid != r["id"]) or verdict not in ("approve", "block", "call"):
            return
        if verdict == "call":   # stays open: the guardian talks to the customer first, then approves or blocks
            r["calling"] = True
            self.timeline(f"guardian {self.guardian['name']} is calling the customer", "info")
            self.guardian_push("call")
            return
        r["status"], r["by"], r["answered"] = verdict, by, round(time.time(), 1)
        if verdict == "block":
            mocks.freeze_card(CUSTOMER["card_id"])
        outcome = {"approve": "approved ✓", "block": "BLOCKED + card frozen"}[verdict]
        self.timeline(f"guardian {self.guardian['name']}: {outcome}", "ok")
        self.guardian_push(verdict)

    def guardian_clear(self) -> None:
        """Drop the guardian request (new call or demo reset)."""
        if self.guardian_req:
            self.guardian_req = None
            for c in list(self.guardians):
                c.send({"type": "guardian", "status": "clear", **self.guardian_public()})

    async def registry_check(self) -> None:
        """The customer asks the Lemon app "is BoC calling me right now?": the same registry lookup as on answer."""
        t = time.perf_counter()
        await asyncio.sleep(0.03)
        reg = self.registry.lookup(CUSTOMER["id"])
        ms = (time.perf_counter() - t) * 1000
        self.emit_api({"method": "GET", "path": f"/mock/boc-call-registry?customer={CUSTOMER['id']}", "status": 200, "ms": ms,
                       "mock": True, "note": "asked from the Lemon app"})
        yes = reg["boc_calling"]
        self.timeline("Lemon app: customer asked \"is BoC calling me?\" → " + (f"YES ({reg['agent']})" if yes else "NO"),
                      "ok" if yes else "bad")
        self.phone("customer", {"type": "registry", "registry": reg, "text": texts.VERIFIED if yes else texts.NOT_CALLING})

    # ---- end of call: wipe ------------------------------------------------------------------
    async def end_call(self, by: str) -> None:
        """End the call and wipe it: audio rings zeroed, transcript + cue evidence + LLM output cleared, replay purged."""
        s = self.s
        if s.state not in ("ringing", "connected"):
            return
        prev = s.state
        s.state = "ended"
        if s.judge_task:
            s.judge_task.cancel()
        self.timeline(f"call ended by {by}", "call")
        if prev == "connected":
            self.node("call", "pass", f"ended by {by} after {time.time() - (s.t_connect or s.t0):.0f} s")
        await asyncio.sleep(0.05)
        t = time.perf_counter()
        ring = processed = 0
        for st in s.streams.values():
            w = st.wipe()
            ring += w["ring_bytes"]
            processed += w["audio_bytes_processed"]
        tx_bytes = sum(len(x["text"].encode()) for x in s.transcript) + sum(len(v.encode()) for v in s.partials.values())
        cue_bytes = sum(len(c["evidence"].encode()) for c in s.cues.values())
        llm_bytes = len(json.dumps(s.llm, ensure_ascii=False).encode()) if s.llm else 0
        segs = len(s.transcript)
        s.transcript.clear()
        s.partials.clear()
        s.streams.clear()
        s.finalised.clear()
        for c in s.cues.values():
            c["evidence"] = ""
        s.llm = None
        # purge transcript + evidence from the dashboard replay history
        purged = 0
        for ev in self.history:
            if ev.get("type") in ("transcript", "cue"):
                ev.clear()
                ev["type"] = "wiped"
                purged += 1
            elif ev.get("type") == "node" and ev.get("id") in ("llm",):
                ev["evidence"] = "(wiped)"
        median_delay = sorted(s.lat)[len(s.lat) // 2] if s.lat else "–"
        self.node("transcript", "pass", f"stopped · {segs} segments · median delay {median_delay} ms · wiped")
        if self.judge.enabled and "llm" in s.nodes:
            self.node("llm", s.nodes["llm"]["status"], "(wiped)")
        self.registry.clear(CUSTOMER["id"])
        ms = (time.perf_counter() - t) * 1000
        total = ring + tx_bytes + cue_bytes + llm_bytes
        wipe = {"ring_bytes": ring, "audio_processed_bytes": processed, "relay_bytes": s.relay_bytes,
                "transcript_bytes": tx_bytes, "segments": segs, "cue_evidence_bytes": cue_bytes, "llm_bytes": llm_bytes,
                "total_cleared_bytes": total, "history_events_purged": purged}
        self.node("wipe", "pass", f"Audio buffers and transcript wiped from memory. Nothing written to disk. "
                  f"{total:,} bytes cleared (audio ring {ring:,} B zeroed · transcript {tx_bytes:,} B · {segs} segments)", ms, wipe=wipe)
        self.emit({"type": "wipe", **wipe})
        self.timeline(f"memory wipe: {total:,} B cleared, nothing on disk", "ok")
        self.audit("call_end", None, None)
        self.push_state()

    def audit(self, kind: str, p: Payment | None, r: Result | None) -> None:
        """Persist ONLY: score, tier, reason codes, timestamps, hashed payee, action/outcome."""
        s = self.s
        rec = {"ts": datetime.now(TZ).isoformat(), "kind": kind, "call_id": s.id, "scenario": s.scenario}
        if p:
            rec.update({"payment_id": p.id, "payee_hash": payee_hash(p.iban), "tier": p.tier, "score": round(p.score, 4),
                        "reason_codes": [c["code"] for c in p.reasons], "status": p.status, "vop": (p.vop or {}).get("result")})
        if kind == "call_end":
            rec.update({"max_score": round(s.max_score, 4), "final_tier": (s.last_risk or {}).get("tier"),
                        "reason_codes": [c["code"] for c in (s.last_risk or {}).get("contributions", [])],
                        "registry_token": bool((s.registry_hit or {}).get("boc_calling"))})
        with open(AUDIT, "a") as f:
            f.write(json.dumps(rec) + "\n")

    def audit_sme(self, x: dict, r: Result | None, kind: str = "sme_line_check") -> None:
        """SME batch lines: same rule, only score, tier, reason codes, hashed payee, outcome."""
        rec = {"ts": datetime.now(TZ).isoformat(), "kind": kind, "batch_id": self.sme.batch_id, "line": x["n"],
               "payee_hash": payee_hash(x["iban"]), "tier": x["tier"], "score": x["score"],
               "reason_codes": [c["code"] for c in x["reasons"]], "status": x["status"], "verified": x["verified"],
               "vop": (x["vop"] or {}).get("result")}
        with open(AUDIT, "a") as f:
            f.write(json.dumps(rec) + "\n")


@dataclass
class CallState:
    """Everything about the current demo call. Only RAM: wiped at call end (see Hub.end_call)."""

    id: str = ""
    scenario: str = "B"
    caller_id: str = "22128000"
    lang: str = "el"
    route: str = "intl_gateway"
    state: str = "idle"
    t0: float = 0.0
    t_connect: float = 0.0
    nodes: dict = field(default_factory=dict)
    signals: dict = field(default_factory=dict)
    device: dict = field(default_factory=dict)
    cues: dict = field(default_factory=dict)
    transcript: list = field(default_factory=list)
    partials: dict = field(default_factory=dict)
    finalised: set = field(default_factory=set)
    lat: list = field(default_factory=list)
    streams: dict = field(default_factory=dict)
    telco: dict | None = None
    registry_hit: dict | None = None
    banner: dict | None = None
    consent_ack: set = field(default_factory=set)
    last_risk: dict | None = None
    max_score: float = 0.0
    call_action_tier: str = "T0"
    call_action_code: str = ""
    last_top: list = field(default_factory=list)
    payments: dict = field(default_factory=dict)
    relay_bytes: int = 0
    hold: bool = False
    llm: Any = None
    judge_task: Any = None

    @classmethod
    def blank(cls) -> CallState:
        return cls()
