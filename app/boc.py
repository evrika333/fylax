"""Bank of Cyprus PSD2 sandbox client, with a mock mode that returns the same shapes.

Real flow (developer.bankofcyprus.com/docs/how-to-test-our-apis):
  POST /oauth2/token (client_credentials, TPPOAuth2Security)
  POST /v1/subscriptions -> GET /oauth2/authorize?...&subscriptionid= (login 999999/112233)
  POST /oauth2/token (authorization_code) -> PATCH /v1/subscriptions/{id} (selectedAccounts) -> ACTV
  GET /v1/accounts, /v1/accounts/{id}/balance, /v1/accounts/{id}/statement
  POST /jwssignverifyapi/sign -> POST /v1/payments/initiate -> GET /oauth2/authorize?...&paymentid=
  POST /oauth2/token (authorization_code) -> POST /v1/payments/{id}/execute -> CPLT

Credentials come from .env and are never logged; the API log shows method, path, status, latency.
"""
from __future__ import annotations

import asyncio
import json
import os
import random
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable
from urllib.parse import urlencode

import httpx

from .ledger import CUSTOMER, DATA, TZ, Ledger

HOST = "https://sandbox-apis.bankofcyprus.com/df-boc-org-sb/sb"
PSD2 = HOST + "/psd2"
SIGN = HOST + "/jwssignverifyapi/sign"
STATE_FILE = DATA / "boc_state.json"   # subscription id + selected accounts only (no tokens)

MOCK_BALANCE = 4820.55


class BocError(Exception):
    pass


class BocClient:
    def __init__(self, ledger: Ledger, emit_api: Callable[[dict], None], public_base: str):
        self.ledger = ledger
        self.emit_api = emit_api
        self.public_base = public_base.rstrip("/")
        self.client_id = os.environ.get("BOC_CLIENT_ID", "")
        self.client_secret = os.environ.get("BOC_CLIENT_SECRET", "")
        self.mode_pref = os.environ.get("BOC_MODE", "auto").lower()  # auto | mock | real
        self.mode = "mock"
        self.mode_reason = "not checked yet"
        self._app_token: tuple[str, float] | None = None
        self._user_token: tuple[str, float] | None = None
        self.state = json.loads(STATE_FILE.read_text()) if STATE_FILE.exists() else {}
        self.http = httpx.AsyncClient(timeout=20)
        self._mock_payments: dict[str, dict] = {}
        self._mock_codes: dict[str, str] = {}

    # ---- mode -----------------------------------------------------------------
    async def probe(self) -> dict:
        if self.mode_pref == "mock" or not (self.client_id and self.client_secret):
            self.mode = "mock"
            self.mode_reason = "forced by BOC_MODE=mock" if self.mode_pref == "mock" else "no credentials in .env"
            return self.status()
        try:
            await self._token_cc(force=True)
            if self.state.get("subscription_status") == "ACTV":
                self.mode, self.mode_reason = "real", "sandbox token OK, subscription active"
            else:
                self.mode, self.mode_reason = "real-pending", "sandbox token OK; connect the subscription (one-time login 999999/112233)"
        except BocError as e:
            self.mode = "mock" if self.mode_pref == "auto" else "real-error"
            self.mode_reason = f"sandbox token failed: {e}"
        return self.status()

    def status(self) -> dict:
        return {"mode": self.mode, "reason": self.mode_reason, "subscription": self.state.get("subscription_id"),
                "subscription_status": self.state.get("subscription_status"), "redirect_uri": self.redirect_uri}

    @property
    def real(self) -> bool:
        return self.mode == "real"

    @property
    def redirect_uri(self) -> str:
        return self.public_base + "/boc/callback"

    # ---- HTTP plumbing ------------------------------------------------------------
    def _log(self, method, path, status, ms, mock, note=""):
        self.emit_api({"method": method, "path": path, "status": status, "ms": round(ms, 1),
                       "mock": mock, "note": note})

    async def _req(self, method: str, url: str, *, label: str, **kw) -> dict:
        t = time.perf_counter()
        try:
            r = await self.http.request(method, url, **kw)
        except httpx.HTTPError as e:
            self._log(method, label, "ERR", (time.perf_counter() - t) * 1000, False, type(e).__name__)
            raise BocError(f"{type(e).__name__}") from None
        ms = (time.perf_counter() - t) * 1000
        try:
            body = r.json()
        except ValueError:
            body = {"raw": r.text[:300]}
        note = ""
        if r.status_code >= 400:
            try:
                det = body.get("error", {}).get("additionalDetails", [{}])[0].get("description", "")
            except (AttributeError, IndexError):
                det = ""
            note = det or str(body)[:120]
        self._log(method, label, r.status_code, ms, False, note)
        if r.status_code >= 400:
            raise BocError(f"{r.status_code} {note}".strip())
        return body

    def _hdr(self, token: str, **extra) -> dict:
        h = {"Authorization": f"Bearer {token}", "Content-Type": "application/json",
             "journeyId": str(uuid.uuid4()), "timeStamp": str(int(time.time()))}
        h.update(extra)
        return h

    async def _mock(self, method, path, body, lo=60, hi=180, status=200):
        ms = random.uniform(lo, hi)
        await asyncio.sleep(ms / 1000)
        self._log(method, path, status, ms, True)
        return body

    async def _token_cc(self, force=False) -> str:
        if not force and self._app_token and self._app_token[1] > time.time() + 60:
            return self._app_token[0]
        b = await self._req("POST", PSD2 + "/oauth2/token", label="/oauth2/token (client_credentials)",
                            data={"grant_type": "client_credentials", "client_id": self.client_id,
                                  "client_secret": self.client_secret, "scope": "TPPOAuth2Security"},
                            headers={"accept": "application/json"})
        self._app_token = (b["access_token"], time.time() + float(b.get("expires_in", 3600)))
        return self._app_token[0]

    async def _token_code(self, code: str) -> str:
        b = await self._req("POST", PSD2 + "/oauth2/token", label="/oauth2/token (authorization_code)",
                            data={"grant_type": "authorization_code", "client_id": self.client_id,
                                  "client_secret": self.client_secret, "code": code, "scope": "UserOAuth2Security"},
                            headers={"accept": "application/json"})
        self._user_token = (b["access_token"], time.time() + float(b.get("expires_in", 3600)))
        return self._user_token[0]

    def _save_state(self):
        STATE_FILE.write_text(json.dumps(self.state))
        os.chmod(STATE_FILE, 0o600)

    # ---- subscription (one-time consent) ----------------------------------------------
    async def start_subscription(self) -> str:
        tok = await self._token_cc()
        body = {"accounts": {"transactionHistory": True, "balance": True, "details": True, "checkFundsAvailability": True},
                "payments": {"limit": 99999999, "currency": "EUR", "amount": 999999999}}
        sub = await self._req("POST", PSD2 + "/v1/subscriptions", label="/v1/subscriptions", json=body,
                              headers=self._hdr(tok, tppId="singpaymentdata"))
        self.state = {"subscription_id": sub["subscriptionId"], "subscription_status": sub.get("status")}
        self._save_state()
        return self.authorize_url(subscription_id=sub["subscriptionId"], state="sub")

    def authorize_url(self, subscription_id=None, payment_id=None, state="") -> str:
        q = {"response_type": "code", "redirect_uri": self.redirect_uri, "scope": "UserOAuth2Security",
             "client_id": self.client_id, "state": state}
        if subscription_id:
            q["subscriptionid"] = subscription_id
        if payment_id:
            q["paymentid"] = payment_id
        return PSD2 + "/oauth2/authorize?" + urlencode(q)

    async def finish_subscription(self, code: str) -> dict:
        utok = await self._token_code(code)
        sid = self.state["subscription_id"]
        sub = await self._req("GET", PSD2 + f"/v1/subscriptions/{sid}", label="/v1/subscriptions/{id}",
                              headers=self._hdr(utok))
        accts = sub.get("selectedAccounts") or []
        if not accts:
            accts = [{"accountId": a["accountId"]} for a in await self._accounts_real(utok, sid)]
        patch = {k: v for k, v in sub.items() if k not in ("SubscriptionId",)}
        patch.update({"subscriptionId": sid, "selectedAccounts": accts})
        res = await self._req("PATCH", PSD2 + f"/v1/subscriptions/{sid}", label="PATCH /v1/subscriptions/{id}",
                              json=patch, headers=self._hdr(utok))
        self.state.update({"subscription_status": res.get("status"), "accounts": [a["accountId"] for a in accts]})
        self._save_state()
        await self.probe()
        return res

    async def _accounts_real(self, tok, sid):
        b = await self._req("GET", PSD2 + "/v1/accounts", label="/v1/accounts", headers=self._hdr(tok, subscriptionId=sid))
        return b if isinstance(b, list) else b.get("accounts", [])

    # ---- account information --------------------------------------------------------
    async def accounts(self) -> list[dict]:
        if self.real:
            return await self._accounts_real(await self._token_cc(), self.state["subscription_id"])
        return await self._mock("GET", "/v1/accounts", [{
            "bankId": "12345671", "accountId": CUSTOMER["account_id"], "accountAlias": "ANDREAS", "accountType": "CURRENT",
            "accountName": CUSTOMER["name"].upper(), "IBAN": CUSTOMER["iban"], "currency": "EUR",
            "infoTimeStamp": str(int(time.time())), "balances": []}])

    def account_id(self) -> str:
        acc = self.state.get("accounts") or []
        return acc[0] if (self.real and acc) else CUSTOMER["account_id"]

    async def balance(self) -> float:
        aid = self.account_id()
        if self.real:
            b = await self._req("GET", PSD2 + f"/v1/accounts/{aid}/balance", label="/v1/accounts/{id}/balance",
                                headers=self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"]))
            rows = b if isinstance(b, list) else [b]
            for acc in rows:
                for bal in acc.get("balances", []):
                    if bal.get("balanceType") == "AVAILABLE":
                        return float(bal["amount"])
            raise BocError("no AVAILABLE balance")
        await self._mock("GET", "/v1/accounts/{id}/balance", [{"accountId": aid, "balances": [
            {"amount": MOCK_BALANCE, "balanceType": "AVAILABLE"}, {"amount": MOCK_BALANCE, "balanceType": "CURRENT"}]}])
        return MOCK_BALANCE

    async def statement(self, days: int = 183) -> list[dict]:
        aid = self.account_id()
        end = datetime.now(TZ)
        start = end - timedelta(days=days)
        q = {"startDate": start.strftime("%d/%m/%Y"), "endDate": end.strftime("%d/%m/%Y"), "maxCount": 500}
        if self.real:
            b = await self._req("GET", PSD2 + f"/v1/accounts/{aid}/statement", label="/v1/accounts/{id}/statement",
                                params=q, headers=self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"]))
            return b.get("transaction", []) if isinstance(b, dict) else []
        rows = self.ledger.statement_rows(start, end)
        await self._mock("GET", "/v1/accounts/{id}/statement", {"transaction": rows}, 90, 240)
        return rows

    # ---- payments ---------------------------------------------------------------------
    def payment_payload(self, creditor_iban: str, amount: float, details: str) -> dict:
        return {"debtor": {"bankId": "", "accountId": self.account_id()},
                "creditor": {"bankId": "", "accountId": creditor_iban.replace(" ", "")},
                "transactionAmount": {"amount": round(amount, 2), "currency": "EUR"},
                "paymentDetails": details[:60]}

    async def sign(self, payload: dict) -> dict:
        if self.real:
            return await self._req("POST", SIGN, label="/jwssignverifyapi/sign", json=payload,
                                   headers={"Content-Type": "application/json", "tppId": "singpaymentdata"})
        return await self._mock("POST", "/jwssignverifyapi/sign", {
            "payload": "eyJtb2NrIjp0cnVlfQ", "signatures": [{"protected": "eyJhbGciOiJSUzI1NiJ9", "signature": "mock"}]}, 40, 90)

    async def initiate(self, signed: dict, device: str, ip: str, session_id: str, login_ts: int) -> dict:
        extra = {"customerDevice": device[:60], "customerIP": ip, "customerSessionId": session_id,
                 "loginTimeStamp": str(login_ts)}
        if self.real:
            return await self._req("POST", PSD2 + "/v1/payments/initiate", label="/v1/payments/initiate", json=signed,
                                   headers=self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"], **extra))
        pid = str(uuid.uuid4())
        self._mock_payments[pid] = {"status": "PDNG"}
        return await self._mock("POST", "/v1/payments/initiate", {
            "authCodeNeeded": True, "payment": {"paymentId": pid, "charges": [{"name": "Transfer_charges", "value": "0"}]}})

    def sca_url(self, payment_id: str, state: str) -> str:
        if self.real:
            return self.authorize_url(payment_id=payment_id, state=state)
        return "/mock/boc/authorize?" + urlencode({"paymentid": payment_id, "state": state})  # relative: same host as the phone

    def mock_issue_code(self, payment_id: str) -> str:
        code = "MOCK" + uuid.uuid4().hex[:16]
        self._mock_codes[code] = payment_id
        return code

    async def execute(self, payment_id: str, code: str) -> dict:
        if self.real:
            utok = await self._token_code(code)
            return await self._req("POST", PSD2 + f"/v1/payments/{payment_id}/execute", label="/v1/payments/{id}/execute",
                                   json={}, headers=self._hdr(utok, subscriptionId=self.state.get("subscription_id", "")))
        if self._mock_codes.pop(code, None) != payment_id:
            raise BocError("invalid mock authorisation code")
        await self._mock("POST", "/oauth2/token (authorization_code)", {"token_type": "bearer"}, 40, 90)
        self._mock_payments[payment_id]["status"] = "CPLT"
        return await self._mock("POST", "/v1/payments/{id}/execute", {
            "code": "CPLT", "description": ["The transaction has passed all validations and was successfully posted in bank systems"],
            "refNumber": str(random.randint(10_000_000, 99_999_999))})
