"""SME mode: a supplier payment batch checked line by line before the approver releases it.

Story (report: "SME mode is about the approval workflow"):
  * Mesaoria Foods Ltd pays this week's supplier invoices as one bulk batch. Source: e-invoices
    on Jinius (MOCK feed), released through BoC B2B bulk payments (MOCK, no sandbox access).
  * One supplier's IBAN was "changed" by an email from a lookalike domain (invoice redirection /
    BEC). The new account's name only CLOSE_MATCHes. Rule: locked until verified on the phone
    number already on file, never the one in the email.
  * A new beneficiary was slipped into the batch file. Flagged line by line.
  * The approver is on a call or video meeting while releasing an above-normal line → a second
    approver is required (the Arup deepfake-CFO pattern).

Same fusion engine, signals and hard rules as retail (config.toml). Persisted: audit records only
(score, tier, reason codes, hashed payee). The demo data is synthetic.
"""
from __future__ import annotations

import asyncio
import random
import time
import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from . import mocks
from .ledger import MULE_LIST, TZ, VOP_REGISTRY, consortium_hash, fmt_iban, iban_check, norm_iban

if TYPE_CHECKING:
    from .session import Hub

COMPANY = {
    "id": "BIZ-0420", "name": "Mesaoria Foods Ltd", "iban": iban_check("CY", "00200195000003570420042"),
    "approver": {"name": "Sofia Georgiou", "role": "finance manager"},
    "second": {"name": "Petros Andreou", "role": "director"},
}

# Supplier master data: IBAN + phone on file (from the supplier's verified profile), typical invoice.
SUPPLIERS = [
    {"id": "s-citrus", "name": "Paphos Citrus Growers Ltd", "iban": iban_check("CY", "00500001000000311200457"),
     "phone": "+357 26 811 430", "since": 2019, "typical": 3200},
    {"id": "s-dairy", "name": "Limassol Dairy Co-op", "iban": iban_check("CY", "00700001000000840011022"),
     "phone": "+357 25 340 118", "since": 2017, "typical": 2800},
    {"id": "s-kition", "name": "Kition Logistics Ltd", "iban": iban_check("CY", "00200195000003570077310"),
     "phone": "+357 24 650 902", "since": 2021, "typical": 1300},
    {"id": "s-troodos", "name": "Troodos Packaging Ltd", "iban": iban_check("CY", "00200195000003570051884"),
     "phone": "+357 25 871 200", "since": 2018, "typical": 6500},
    {"id": "s-akamas", "name": "Akamas Print & Label Ltd", "iban": iban_check("CY", "00500001000000227700118"),
     "phone": "+357 26 934 551", "since": 2020, "typical": 2400},
    {"id": "s-cold", "name": "Nicosia Cold Storage Ltd", "iban": iban_check("CY", "00800001000000066120093"),
     "phone": "+357 22 486 300", "since": 2016, "typical": 2100},
]
SUP = {s["id"]: s for s in SUPPLIERS}

# The fraudster's account (lookalike holder name -> VoP CLOSE_MATCH) and the email that "changed" it.
FAKE_TROODOS = {"iban": iban_check("CY", "01800001000000930044781"), "holder": "Troodos Packing Services Ltd"}
FAKE_CHANGE = {"requested": "26/11 16:52", "via": "email from accounts@troodos-packaging.co (on file: troodospackaging.com.cy)",
               "phone_in_email": "+44 20 7946 0321", "text_en": "\"We moved to a new bank, please pay INV-8812 to our new account today.\""}
NEW_BENEFICIARY = {"name": "A. Charalambous", "iban": iban_check("CY", "00700001000000519900736"),
                   "added": "added to the batch file by CSV import, 26/11 23:14"}

VOP_REGISTRY.update({norm_iban(s["iban"]): s["name"] for s in SUPPLIERS})
VOP_REGISTRY[norm_iban(FAKE_TROODOS["iban"])] = FAKE_TROODOS["holder"]
VOP_REGISTRY[norm_iban(NEW_BENEFICIARY["iban"])] = NEW_BENEFICIARY["name"]

BATCH_LINES = [  # (supplier id | None, invoice, amount)
    ("s-citrus", "INV-2211", 3480.00),
    ("s-dairy", "INV-7740", 2915.60),
    ("s-kition", "INV-0932", 1240.00),
    ("s-troodos", "INV-8812", 6840.00),     # genuine invoice amount, redirected IBAN
    ("s-akamas", "INV-1187", 12400.00),     # annual catalogue print run: above this supplier's normal
    (None, "PAY-0045", 4300.00),            # slipped into the batch file
    ("s-cold", "INV-5520", 2150.00),
]

STATUS_OF_TIER = {"T0": "ready", "T1": "check", "T2": "needs_2nd", "T3": "locked", "T4": "blocked"}
TOGGLES = ("on_call", "remote_desktop")


def _history() -> dict[str, list[float]]:
    """12 months of synthetic invoice amounts per supplier (deterministic)."""
    rnd = random.Random(420)
    return {s["id"]: [round(s["typical"] * rnd.uniform(0.82, 1.18), 2) for _ in range(12)] for s in SUPPLIERS}


def _p95(a: list[float]) -> float:
    """95th percentile (nearest rank; 0 for no data)."""
    a = sorted(a)
    return a[int(round(0.95 * (len(a) - 1)))] if a else 0.0


class Sme:
    """The SME batch, its per-line scores and the approval workflow (state for the dashboard's SME panel)."""

    def __init__(self, hub: Hub):
        self.hub = hub
        self.history = _history()
        self.reset(emit=False)

    # ---- state ------------------------------------------------------------------------
    def reset(self, emit: bool = True) -> None:
        """Back to the unreviewed batch (also clears the fake IBAN from the shared mule list)."""
        self.batch_id = "B-2026-48"
        self.t0 = 0.0
        self.loaded = False
        self.reviewed = False
        self.submitted: dict | None = None
        self.second_requested = False
        self.toggles = {k: False for k in TOGGLES}
        self.iban_on_file = {s["id"]: s["iban"] for s in SUPPLIERS}
        self.paid_ibans = {norm_iban(s["iban"]) for s in SUPPLIERS}   # the company's own payment history
        self.last_on_call = False
        MULE_LIST.pop(consortium_hash(FAKE_TROODOS["iban"]), None)  # rehearsals start clean
        self.lines: list[dict] = []
        for n, (sid, inv, amount) in enumerate(BATCH_LINES, 1):
            s = SUP.get(sid)
            line = {"n": n, "id": f"L{n}", "supplier_id": sid, "invoice": inv, "amount": amount,
                    "payee": s["name"] if s else NEW_BENEFICIARY["name"],
                    "iban": (FAKE_TROODOS["iban"] if sid == "s-troodos" else s["iban"]) if s else NEW_BENEFICIARY["iban"],
                    "change": FAKE_CHANGE if sid == "s-troodos" else None,
                    "new_beneficiary": NEW_BENEFICIARY["added"] if not s else None,
                    "status": "pending", "tier": None, "score": None, "reasons": [], "hard_rules": [], "vop": None,
                    "approved2": False, "verified": None, "facts": []}
            self.lines.append(line)
        if emit:
            self.push()

    def on_call(self) -> tuple[bool, str]:
        """Is the approver on a call (a live demo call, or the simulated toggle), and why."""
        if self.hub.s.state == "connected":
            return True, "on a live call"
        if self.toggles["on_call"]:
            return True, "on a call (simulated)"
        return False, ""

    def public(self) -> dict:
        """Batch state for the dashboard (formatted IBANs, master data per line)."""
        on, why = self.on_call()
        lines = []
        for x in self.lines:
            s = SUP.get(x["supplier_id"])
            lines.append({**{k: v for k, v in x.items() if k not in ("signals",)},
                          "iban": fmt_iban(x["iban"]), "iban_on_file": fmt_iban(self.iban_on_file[s["id"]]) if s else None,
                          "phone_on_file": s["phone"] if s else None, "since": s["since"] if s else None,
                          "supplier_p95": _p95(self.history[s["id"]]) if s else None})
        total = sum(x["amount"] for x in self.lines)
        return {"company": COMPANY, "batch_id": self.batch_id, "loaded": self.loaded, "reviewed": self.reviewed,
                "toggles": self.toggles, "second_requested": self.second_requested, "on_call": on, "on_call_why": why,
                "lines": lines, "total": round(total, 2), "submitted": self.submitted}

    def push(self) -> None:
        """Send the batch state to the dashboards."""
        self.hub.emit({"type": "sme", "sme": self.public()})

    def line(self, lid: str) -> dict | None:
        """Line by id ("L1".."L7")."""
        return next((x for x in self.lines if x["id"] == lid), None)

    # ---- dashboard ops ----------------------------------------------------------------------
    async def load(self) -> None:
        """Load the batch from the (mock) e-invoicing feed."""
        self.t0 = time.time()
        t = time.perf_counter()
        await asyncio.sleep(random.uniform(0.06, 0.12))
        self.hub.emit_api({"method": "GET", "path": "/jinius/v1/invoices?status=pending&payer=BIZ-0420", "status": 200,
                           "ms": (time.perf_counter() - t) * 1000, "mock": True, "note": f"{len(self.lines)} invoices"})
        self.loaded = True
        self.hub.timeline(f"SME: batch {self.batch_id} loaded from Jinius · {len(self.lines)} lines", "pay")
        self.hub.logline(f"SME mode: {COMPANY['name']} · batch {self.batch_id} · {len(self.lines)} supplier payments "
                         f"€{sum(x['amount'] for x in self.lines):,.2f} awaiting {COMPANY['approver']['name']}'s approval")
        self.push()

    def toggle(self, key: str, on: bool) -> None:
        """Simulated approver context (on a call / remote desktop); re-scores a reviewed batch."""
        if key not in TOGGLES:
            return
        self.toggles[key] = bool(on)
        self.hub.timeline(f"SME: approver {key.replace('_', ' ')} {'ON' if on else 'off'} (simulated)", "warn" if on else "info")
        if self.reviewed:
            self.review_sync()
        self.push()

    def on_state(self) -> None:
        """Live call connected/ended: the approver-on-call signal changed -> re-score."""
        if self.reviewed and not self.submitted and self.on_call()[0] != self.last_on_call:
            self.review_sync()
            self.push()

    async def review(self) -> None:
        """Check every line: VoP, mule list, then fusion (audited)."""
        if not self.loaded:
            await self.load()
        # supplier master data from the verified profile (mock), then each line
        t = time.perf_counter()
        await asyncio.sleep(random.uniform(0.05, 0.1))
        self.hub.emit_api({"method": "GET", "path": "/jinius/v1/suppliers?payer=BIZ-0420 (verified profiles)", "status": 200,
                           "ms": (time.perf_counter() - t) * 1000, "mock": True, "note": f"{len(SUPPLIERS)} suppliers"})
        for x in self.lines:
            t = time.perf_counter()
            await asyncio.sleep(0.03)
            x["vop"] = mocks.vop(x["iban"], x["payee"])
            self.hub.emit_api({"method": "POST", "path": f"/mock/vop · line {x['n']}", "status": 200,
                               "ms": (time.perf_counter() - t) * 1000, "mock": True, "note": x["vop"]["result"]})
        t = time.perf_counter()
        await asyncio.sleep(0.04)
        self.hub.emit_api({"method": "GET", "path": f"/mock/consortium/iban-risk ×{len(self.lines)} (hashed)", "status": 200,
                           "ms": (time.perf_counter() - t) * 1000, "mock": True})
        self.review_sync(audit=True)
        self.reviewed = True
        worst = max(self.lines, key=lambda x: (TIERS_RANK[x["tier"]], x["score"]))
        flagged = [x for x in self.lines if x["tier"] != "T0"]
        self.hub.timeline(f"SME: {len(flagged)} of {len(self.lines)} lines flagged · worst line {worst['n']} {worst['tier']}",
                          "bad" if TIERS_RANK[worst["tier"]] >= 3 else "warn")
        for x in flagged:
            self.hub.logline(f"SME line {x['n']} {x['payee']}: {x['tier']} {STATUS_OF_TIER[x['tier']]} · "
                             + ", ".join(c["code"] for c in x["reasons"][:4]),
                             "bad" if TIERS_RANK[x["tier"]] >= 3 else "warn")
        self.push()

    def review_sync(self, quiet: bool = False, audit: bool = False) -> None:
        """Re-score every unsent line with the current approver context."""
        on, _ = self.on_call()
        self.last_on_call = on
        for x in self.lines:
            if x["status"] == "sent":
                continue
            self.score(x, on, audit)
        if not quiet:
            worst = max(self.lines, key=lambda x: (TIERS_RANK[x["tier"] or "T0"], x["score"] or 0))
            self.emit_risk(worst)

    def score(self, x: dict, on_call: bool, audit: bool = False) -> None:
        """Score one line with the retail fusion engine and set its status from the tier."""
        s = SUP.get(x["supplier_id"])
        iban = norm_iban(x["iban"])
        on_file = norm_iban(self.iban_on_file[s["id"]]) if s else None
        hist = self.history[s["id"]] if s else [a for v in self.history.values() for a in v]
        p95 = _p95(hist)
        paid_before = iban in self.paid_ibans
        mule = mocks.consortium_iban_risk(iban)
        x["mule"] = mule["listed"]
        vop = x["vop"] or mocks.vop(iban, x["payee"])
        sig = {
            "first_time_payee": 0.0 if paid_before else 1.0,
            "sme_iban_changed": 1.0 if (s and iban != on_file and x["verified"] != "confirmed") else 0.0,
            "sme_new_beneficiary": 1.0 if not s else 0.0,
            "vop_mismatch": 1.0 if vop["result"] in ("NO_MATCH", "CLOSE_MATCH") else 0.0,
            "amount_p95": 1.0 if x["amount"] > p95 else 0.0,
            "mule_list": 1.0 if mule["listed"] else 0.0,
            "approver_on_call": 1.0 if on_call else 0.0,
            "remote_access": 1.0 if self.toggles["remote_desktop"] else 0.0,
        }
        t = time.perf_counter()
        r = self.hub.fusion.fuse({k: v for k, v in sig.items() if v})
        x["fusion_ms"] = round((time.perf_counter() - t) * 1000, 3)
        x["signals"] = sig
        x["tier"], x["score"] = r.tier, round(r.score, 4)
        x["reasons"] = [{"code": c["code"], "el": c["el"], "en": c["en"], "logodds": c["logodds"]} for c in r.contributions]
        x["hard_rules"] = r.hard_rules
        x["risk"] = r.to_dict()
        x["facts"] = [f"{x['amount'] / max(_median(hist), 1):.1f}× this supplier's median" if s else "not in supplier master data",
                      ("IBAN on file" if paid_before else ("IBAN differs from the one on file" if s else "never paid before")),
                      f"VoP {vop['result']}" + (f" (account holder: {vop.get('suggested_name')})" if vop.get("suggested_name") else "")]
        if x["status"] != "sent":
            st = STATUS_OF_TIER[r.tier]
            if st == "needs_2nd" and x["approved2"]:
                st = "ready"
            x["status"] = st
        if audit:
            self.hub.audit_sme(x, r)

    def emit_risk(self, x: dict) -> None:
        """Show this line's risk breakdown on the dashboard."""
        d = dict(x["risk"])
        d["why"] = f"SME batch · line {x['n']} {x['payee']}"
        d["fusion_ms"] = x.get("fusion_ms", 0)
        self.hub.emit({"type": "risk", **d})

    def select(self, lid: str) -> None:
        """The dashboard selected a line: show its breakdown."""
        x = self.line(lid)
        if x and x.get("risk"):
            self.emit_risk(x)

    async def verify(self, lid: str, outcome: str) -> None:
        """Call-back on the phone number ON FILE (mock): the supplier did or did not change banks."""
        x = self.line(lid)
        if not x or not x["supplier_id"] or outcome not in ("not_changed", "confirmed"):
            return
        s = SUP[x["supplier_id"]]
        self.hub.timeline(f"SME: call-back to {s['name']} on the number on file {s['phone']}", "call")
        self.hub.logline(f"verification call to {s['phone']} (supplier master data since {s['since']}), "
                         f"NOT {FAKE_CHANGE['phone_in_email']} from the email (mock call)")
        await asyncio.sleep(0.3)
        if outcome == "not_changed":
            fake = x["iban"]
            x["iban"] = self.iban_on_file[s["id"]]
            x["verified"] = "not_changed"
            x["vop"] = None
            # network effect: the fraudster's IBAN goes to the shared (hashed) mule list
            MULE_LIST[consortium_hash(fake)] = {"reports": 1, "first_seen": datetime.now(TZ).strftime("%Y-%m-%d"), "banks": 1}
            t = time.perf_counter()
            await asyncio.sleep(0.05)
            self.hub.emit_api({"method": "POST", "path": "/mock/consortium/iban-report (hashed)", "status": 201,
                               "ms": (time.perf_counter() - t) * 1000, "mock": True, "note": "BEC redirection"})
            self.hub.timeline(f"SME: {s['name']} did NOT change banks → fake IBAN rejected + reported; paid to the IBAN on file", "ok")
            self.hub.logline(f"line {x['n']}: fake IBAN {fmt_iban(fake)[:9]}… reported to the shared mule list "
                             f"(hash {consortium_hash(fake)[:10]}…) · line restored to the IBAN on file", "warn")
        else:
            x["verified"] = "confirmed"
            self.iban_on_file[s["id"]] = x["iban"]
            self.hub.timeline(f"SME: {s['name']} confirmed the new IBAN on the number on file", "ok")
            self.hub.logline(f"line {x['n']}: IBAN change confirmed by phone, master data updated")
        x["vop"] = mocks.vop(x["iban"], x["payee"])
        self.score(x, self.on_call()[0], audit=True)
        self.emit_risk(x)
        self.push()

    def request_second(self) -> None:
        """Ask the second approver for the lines that need one."""
        need = [x for x in self.lines if x["status"] == "needs_2nd"]
        if not need:
            return
        sec = COMPANY["second"]
        self.second_requested = True
        self.hub.timeline(f"SME: second approval requested from {sec['name']} ({sec['role']})", "warn")
        self.hub.logline(f"push → {sec['name']} (mock): approve {len(need)} line(s) €{sum(x['amount'] for x in need):,.2f} · "
                         "reason: approver on a call + above-normal amount")
        self.push()

    def second_approves(self) -> None:
        """The second approver approves (simulated)."""
        need = [x for x in self.lines if x["status"] == "needs_2nd"]
        for x in need:
            x["approved2"] = True
            x["status"] = "ready"
        if need:
            self.hub.timeline(f"SME: {COMPANY['second']['name']} approved {len(need)} line(s) (simulated)", "ok")
            self.push()

    async def submit(self) -> None:
        """Release the ready lines as one bulk payment (mock B2B); held lines stay back."""
        if not self.reviewed or self.submitted:
            return
        go = [x for x in self.lines if x["status"] in ("ready", "check")]
        held = [x for x in self.lines if x["status"] in ("needs_2nd", "locked", "blocked")]
        if not go:
            return
        bulk = "BLK-" + uuid.uuid4().hex[:8].upper()
        total = round(sum(x["amount"] for x in go), 2)
        t = time.perf_counter()
        await asyncio.sleep(random.uniform(0.09, 0.18))
        self.hub.emit_api({"method": "POST", "path": "/b2b/v1/bulk-payments", "status": 201, "ms": (time.perf_counter() - t) * 1000,
                           "mock": True, "note": f"{len(go)} lines · PENDING_AUTHORIZATION"})
        t = time.perf_counter()
        await asyncio.sleep(random.uniform(0.07, 0.14))
        self.hub.emit_api({"method": "POST", "path": f"/b2b/v1/bulk-payments/{bulk}/authorize", "status": 200,
                           "ms": (time.perf_counter() - t) * 1000, "mock": True, "note": "ACCEPTED"})
        for x in go:
            x["status"] = "sent"
            self.hub.audit_sme(x, None, kind="sme_line_sent")
        self.submitted = {"bulk_id": bulk, "lines": len(go), "total": total, "held": len(held),
                          "held_total": round(sum(x["amount"] for x in held), 2), "status": "ACCEPTED"}
        self.hub.timeline(f"SME: bulk {bulk} sent · {len(go)} lines €{total:,.2f} · {len(held)} held back", "ok")
        self.hub.logline(f"B2B bulk {bulk}: {len(go)} lines €{total:,.2f} ACCEPTED (mock) · held back: "
                         + (", ".join(f"line {x['n']} ({x['status']})" for x in held) or "none"))
        self.push()


TIERS_RANK = {"T0": 0, "T1": 1, "T2": 2, "T3": 3, "T4": 4, None: -1}


def _median(a: list[float]) -> float:
    """Upper median (0 for no data)."""
    a = sorted(a)
    return a[len(a) // 2] if a else 0.0
