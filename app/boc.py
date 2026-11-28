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
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import quote, urlencode

import httpx

from .ledger import CUSTOMER, DATA, TZ, Ledger

HOST = "https://sandbox-apis.bankofcyprus.com/df-boc-org-sb/sb"
PSD2 = HOST + "/psd2"
SIGN = HOST + "/jwssignverifyapi/sign"
STATE_FILE = DATA / "boc_state.json"   # subscription id + selected accounts only (no tokens)

MOCK_BALANCE = 4820.55
DEFAULT_CACHE_S = 1800        # account reads are cached this long (the sandbox caps requests per subscription)
TOKEN_REFRESH_MARGIN_S = 60   # renew the app token this long before it expires
STATEMENT_DAYS = 183          # ~6 months of history for the amount baseline
SUBSCRIPTION_LIMITS = {"limit": 99999999, "currency": "EUR", "amount": 999999999}   # sandbox example values
ACCOUNT_SCOPES = {"transactionHistory": True, "balance": True, "details": True, "checkFundsAvailability": True}


class BocError(Exception):
    """A BoC sandbox call failed (transport error or HTTP >= 400). The message never contains credentials."""


class BocClient:
    """PSD2 + B2B client for the BoC sandbox. In mock mode every call returns the same shapes, labelled MOCK in the API log."""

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
        # The sandbox caps requests per subscription (balance refused after ~4 calls, 2026-11-27), so account
        # reads are cached, and a refused call falls back to the cache or a labelled MOCK instead of failing.
        self.cache_s = float(os.environ.get("BOC_CACHE_S", str(DEFAULT_CACHE_S)))
        self.fallback = os.environ.get("BOC_FALLBACK", "1").strip() != "0"
        self._cache: dict[str, tuple[float, object]] = {}
        self.source: dict[str, str] = {}   # what served the last balance/statement: real | cache | mock | mock-fallback

    # ---- mode -----------------------------------------------------------------
    async def probe(self) -> dict:
        """Decide the mode: mock (forced or no credentials), real (token OK + subscription active), real-pending or real-error."""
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
        """Mode + subscription status for the dashboard (no secrets)."""
        return {"mode": self.mode, "reason": self.mode_reason, "subscription": self.state.get("subscription_id"),
                "subscription_status": self.state.get("subscription_status"), "redirect_uri": self.redirect_uri}

    @property
    def real(self) -> bool:
        """True when calls go to the real sandbox."""
        return self.mode == "real"

    @property
    def redirect_uri(self) -> str:
        """OAuth redirect target registered with the sandbox app."""
        return self.public_base + "/boc/callback"

    # ---- HTTP plumbing ------------------------------------------------------------
    def _log(self, method: str, path: str, status: int | str, ms: float, mock: bool, note: str = "") -> None:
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

    def _hdr(self, token: str, **extra: str) -> dict:
        h = {"Authorization": f"Bearer {token}", "Content-Type": "application/json",
             "journeyId": str(uuid.uuid4()), "timeStamp": str(int(time.time()))}
        h.update(extra)
        return h

    async def _mock(self, method: str, path: str, body: Any, lo: float = 60, hi: float = 180, status: int = 200) -> Any:
        """Simulated latency + an API-log row labelled MOCK, then the canned body."""
        ms = random.uniform(lo, hi)
        await asyncio.sleep(ms / 1000)
        self._log(method, path, status, ms, True)
        return body

    async def _token_cc(self, force: bool = False) -> str:
        if not force and self._app_token and self._app_token[1] > time.time() + TOKEN_REFRESH_MARGIN_S:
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

    def _save_state(self) -> None:
        STATE_FILE.write_text(json.dumps(self.state))
        os.chmod(STATE_FILE, 0o600)

    # ---- subscription (one-time consent) ----------------------------------------------
    async def start_subscription(self) -> str:
        """Create a subscription and return the sandbox consent URL (state=sub)."""
        tok = await self._token_cc()
        body = {"accounts": dict(ACCOUNT_SCOPES), "payments": dict(SUBSCRIPTION_LIMITS)}
        sub = await self._req("POST", PSD2 + "/v1/subscriptions", label="/v1/subscriptions", json=body,
                              headers=self._hdr(tok, tppId="singpaymentdata"))
        self.state = {"subscription_id": sub["subscriptionId"], "subscription_status": sub.get("status")}
        self._save_state()
        return self.authorize_url(subscription_id=sub["subscriptionId"], state="sub")

    def authorize_url(self, subscription_id: str | None = None, payment_id: str | None = None, state: str = "") -> str:
        """The sandbox /oauth2/authorize URL for a subscription consent or a payment SCA."""
        # redirect_uri goes RAW (as in BoC's guide). The sandbox's consent app rebuilds this query with the
        # value decoded and the gateway checks it against its rstate: a percent-encoded redirect_uri comes
        # back as error=badstate (verified 2026-11-27).
        # The parameter ORDER matters for the same reason: the consent app returns
        #   subscriptions: ...&client_id&state&subscriptionid   payments: ...&client_id&paymentid&state
        q = [("response_type", "code"), ("redirect_uri", self.redirect_uri), ("scope", "UserOAuth2Security"),
             ("client_id", self.client_id)]
        if payment_id:
            q += [("paymentid", payment_id), ("state", state)]
        else:
            q.append(("state", state))
            if subscription_id:
                q.append(("subscriptionid", subscription_id))
        return PSD2 + "/oauth2/authorize?" + "&".join(
            f"{k}={v if k == 'redirect_uri' else quote(str(v), safe='-_.~')}" for k, v in q)

    async def finish_subscription(self, code: str) -> dict:
        """Consent callback: user token, read the subscription, PATCH the selected accounts, re-probe (-> real)."""
        utok = await self._token_code(code)
        sid = self.state["subscription_id"]
        sub = await self._req("GET", PSD2 + f"/v1/subscriptions/{sid}", label="/v1/subscriptions/{id}",
                              headers=self._hdr(utok))
        if isinstance(sub, list):  # the 2026 sandbox may wrap it in a list (the guide shows an object)
            sub = next((x for x in sub if isinstance(x, dict)), {})
        accts = [{"accountId": a["accountId"]} for a in (sub.get("selectedAccounts") or [])
                 if isinstance(a, dict) and a.get("accountId")]
        if not accts:
            try:
                accts = [{"accountId": a["accountId"]} for a in await self._accounts_real(utok, sid) if a.get("accountId")]
            except BocError:
                accts = []
        if not accts:
            accts = [{"accountId": CUSTOMER["account_id"]}]  # the account picked on the consent screen
        # PATCH body as in BoC's "How to test" example
        patch = {"subscriptionId": sid, "status": sub.get("status", "PENDING"), "description": sub.get("description", "SUBSCRIPTION"),
                 "selectedAccounts": accts, "accounts": sub.get("accounts") or dict(ACCOUNT_SCOPES),
                 "payments": sub.get("payments") or dict(SUBSCRIPTION_LIMITS)}
        if sub.get("expirationDate"):
            patch["expirationDate"] = sub["expirationDate"]
        res = await self._req("PATCH", PSD2 + f"/v1/subscriptions/{sid}", label="PATCH /v1/subscriptions/{id}",
                              json=patch, headers=self._hdr(utok))
        self.state.update({"subscription_status": res.get("status"), "accounts": [a["accountId"] for a in accts]})
        self._save_state()
        await self.probe()
        return res

    async def _accounts_real(self, tok: str, sid: str) -> list[dict]:
        b = await self._req("GET", PSD2 + "/v1/accounts", label="/v1/accounts", headers=self._hdr(tok, subscriptionId=sid))
        return b if isinstance(b, list) else b.get("accounts", [])

    # ---- account information --------------------------------------------------------
    async def accounts(self) -> list[dict]:
        """GET /v1/accounts (real or mock)."""
        if self.real:
            return await self._accounts_real(await self._token_cc(), self.state["subscription_id"])
        return await self._mock("GET", "/v1/accounts", [{
            "bankId": "12345671", "accountId": CUSTOMER["account_id"], "accountAlias": "ANDREAS", "accountType": "CURRENT",
            "accountName": CUSTOMER["name"].upper(), "IBAN": CUSTOMER["iban"], "currency": "EUR",
            "infoTimeStamp": str(int(time.time())), "balances": []}])

    def account_id(self) -> str:
        """The selected sandbox account in real mode, else the demo customer's account."""
        acc = self.state.get("accounts") or []
        return acc[0] if (self.real and acc) else CUSTOMER["account_id"]

    async def _cached(self, key: str, fetch: Callable[[], Awaitable[Any]], mock_fetch: Callable[[], Awaitable[Any]]) -> Any:
        """Real read through a cache; on a refusal use the (stale) cache, else a labelled MOCK fallback."""
        if not self.real:
            self.source[key] = "mock"
            return await mock_fetch()
        hit = self._cache.get(key)
        if hit and time.time() - hit[0] < self.cache_s:
            self.source[key] = f"cache ({int(time.time() - hit[0])} s old)"
            return hit[1]
        try:
            val = await fetch()
        except BocError as e:
            if hit:
                self.source[key] = f"cache (BoC refused: {str(e)[:60]})"
                return hit[1]
            if not self.fallback:
                raise
            self.source[key] = f"mock-fallback (BoC refused: {str(e)[:60]})"
            return await mock_fetch()
        self._cache[key] = (time.time(), val)
        self.source[key] = "real"
        return val

    async def balance(self) -> float:
        """Available balance (cached real read, or the labelled mock)."""
        aid = self.account_id()
        return await self._cached(f"balance:{aid}", self._balance_real, self._balance_mock)

    async def _balance_mock(self) -> float:
        aid = self.account_id() if not self.real else CUSTOMER["account_id"]
        await self._mock("GET", "/v1/accounts/{id}/balance", [{"accountId": aid, "balances": [
            {"amount": MOCK_BALANCE, "balanceType": "AVAILABLE"}, {"amount": MOCK_BALANCE, "balanceType": "CURRENT"}]}])
        return MOCK_BALANCE

    async def _balance_real(self) -> float:
        aid = self.account_id()
        b = await self._req("GET", PSD2 + f"/v1/accounts/{aid}/balance", label="/v1/accounts/{id}/balance",
                            headers=self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"]))
        rows = b if isinstance(b, list) else [b]
        for acc in rows:
            for bal in acc.get("balances", []):
                if bal.get("balanceType") == "AVAILABLE":
                    return float(bal["amount"])
        raise BocError("no AVAILABLE balance")

    async def statement(self, days: int = STATEMENT_DAYS) -> list[dict]:
        """Statement rows for the last `days` (cached real read, or mock rows built from the ledger)."""
        end = datetime.now(TZ)
        start = end - timedelta(days=days)

        async def real():
            q = {"startDate": start.strftime("%d/%m/%Y"), "endDate": end.strftime("%d/%m/%Y"), "maxCount": 500}
            b = await self._req("GET", PSD2 + f"/v1/accounts/{self.account_id()}/statement", label="/v1/accounts/{id}/statement",
                                params=q, headers=self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"]))
            return b.get("transaction", []) if isinstance(b, dict) else []

        async def mock():
            rows = self.ledger.statement_rows(start, end)
            await self._mock("GET", "/v1/accounts/{id}/statement", {"transaction": rows}, 90, 240)
            return rows
        return await self._cached(f"statement:{self.account_id()}", real, mock)

    # ---- payments ---------------------------------------------------------------------
    @staticmethod
    def creditor_bic(iban: str) -> str:
        """The sandbox rejects an empty creditor bankId ("Invalid object syntax", verified 2026-11-27).
        Known Cypriot bank codes get their BIC; otherwise SEPA's standard 'NOTPROVIDED'."""
        i = iban.replace(" ", "").upper()
        if i.startswith("CY") and len(i) >= 7:
            return {"002": "BCYPCY2N", "005": "HEBACY2N"}.get(i[4:7], "NOTPROVIDED")
        return "NOTPROVIDED"

    def payment_payload(self, creditor_iban: str, amount: float, details: str) -> dict:
        """The /payments/initiate body (signed with sign() first)."""
        return {"debtor": {"bankId": "", "accountId": self.account_id()},
                "creditor": {"bankId": self.creditor_bic(creditor_iban), "accountId": creditor_iban.replace(" ", "")},
                "transactionAmount": {"amount": round(amount, 2), "currency": "EUR"},
                "paymentDetails": details[:60]}

    def _use_real(self, mock: bool | None) -> bool:
        return self.real if mock is None else (not mock)

    async def sign(self, payload: dict, mock: bool | None = None) -> dict:
        """JWS-sign a payment body (sandbox signing service, or a mock signature)."""
        if self._use_real(mock):
            return await self._req("POST", SIGN, label="/jwssignverifyapi/sign", json=payload,
                                   headers={"Content-Type": "application/json", "tppId": "singpaymentdata"})
        return await self._mock("POST", "/jwssignverifyapi/sign", {
            "payload": "eyJtb2NrIjp0cnVlfQ", "signatures": [{"protected": "eyJhbGciOiJSUzI1NiJ9", "signature": "mock"}]}, 40, 90)

    async def initiate(self, signed: dict, device: str, ip: str, session_id: str, login_ts: int, mock: bool | None = None) -> dict:
        """POST /v1/payments/initiate with BoC's mandatory customer-context headers."""
        extra = {"customerDevice": device[:60], "customerIP": ip, "customerSessionId": session_id,
                 "loginTimeStamp": str(login_ts)}
        if self._use_real(mock):
            return await self._req("POST", PSD2 + "/v1/payments/initiate", label="/v1/payments/initiate", json=signed,
                                   headers=self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"], **extra))
        pid = str(uuid.uuid4())
        self._mock_payments[pid] = {"status": "PDNG"}
        return await self._mock("POST", "/v1/payments/initiate", {
            "authCodeNeeded": True, "payment": {"paymentId": pid, "charges": [{"name": "Transfer_charges", "value": "0"}]}})

    # ---- B2B mass payment (SME batch) ----------------------------------------------------
    async def mass_payment(self, lines: list[dict], filename: str, session_id: str) -> dict:
        """Release supplier lines as ONE BoC B2B mass payment: JWS-signed POST /v1/massPayments, then
        GET /v1/massPayments?filename= for the bank's per-line result. Verified against the sandbox
        2026-11-27 (signed body -> 200; the unsigned body -> 500). lines: [{iban, name, amount, ref}].
        Returns {real, filename, valid, invalid, total, payments: [{paymentId, endToEndId, amount}]}.
        A refusal in real mode falls back to a labelled MOCK result when BOC_FALLBACK is on."""
        today = datetime.now(TZ).strftime("%d/%m/%Y")
        body = {"filename": filename, "numberOfTransactions": len(lines), "massPayments": [{
            "debtor": {"bankId": "", "accountId": self.account_id()},
            "massPaymentCreditor": {"bankId": self.creditor_bic(x["iban"]), "accountId": x["iban"].replace(" ", ""),
                                    "beneficiaryName": x["name"][:70]},
            "amount": {"amount": round(float(x["amount"]), 2), "currency": "EUR"},
            "description": {"line1": str(x.get("ref", ""))[:35]}, "transactionType": "SEPA",
            "endToEndId": str(x.get("ref", ""))[:35], "executionDate": today} for x in lines]}
        if self.real:
            try:
                return await self._mass_real(body, filename, session_id)
            except BocError as e:
                if not self.fallback:
                    raise
                self.source["mass"] = f"mock-fallback (BoC refused: {str(e)[:60]})"
        else:
            self.source["mass"] = "mock"
        await self._mock("POST", "/v1/massPayments (B2B, signed)", {}, 90, 180)
        pays = [{"paymentId": str(uuid.uuid4()), "endToEndId": m["endToEndId"], "amount": m["amount"]["amount"]}
                for m in body["massPayments"]]
        await self._mock("GET", "/v1/massPayments?filename=…", {}, 60, 140)
        return {"real": False, "filename": filename, "valid": len(pays), "invalid": 0,
                "total": round(sum(p["amount"] for p in pays), 2), "payments": pays}

    async def _mass_real(self, body: dict, filename: str, session_id: str) -> dict:
        signed = await self.sign(body, mock=False)
        hdr = self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"], originUserId="fylax-sme-approver",
                        customerSessionId=session_id, customerIP="127.0.0.1", customerDevice="fylax-dashboard",
                        loginTimeStamp=str(int(time.time())))
        await self._req("POST", PSD2 + "/v1/massPayments", label="/v1/massPayments (B2B, signed)", json=signed, headers=hdr)
        st = await self._req("GET", PSD2 + "/v1/massPayments", label="/v1/massPayments?filename=…", params={"filename": filename},
                             headers=self._hdr(await self._token_cc(), subscriptionId=self.state["subscription_id"],
                                               originUserId="fylax-sme-approver"))
        pays = [{"paymentId": (m.get("massPayment") or {}).get("paymentId"), "endToEndId": (m.get("massPayment") or {}).get("endToEndId"),
                 "amount": ((m.get("massPayment") or {}).get("amount") or {}).get("amount")} for m in st.get("massPaymentStatus", [])]
        self.source["mass"] = "real"
        return {"real": True, "filename": filename, "valid": int(st.get("numberOfValidPayments", len(pays)) or 0),
                "invalid": int(st.get("numberOfInvalidPayments", 0) or 0),
                "total": float(st.get("totalAmountOfValidPayments", 0) or 0), "payments": pays}

    def sca_url(self, payment_id: str, state: str, mock: bool | None = None) -> str:
        """Where the phone goes for SCA: the sandbox login, or the relative mock SCA page."""
        if self._use_real(mock):
            return self.authorize_url(payment_id=payment_id, state=state)
        return "/mock/boc/authorize?" + urlencode({"paymentid": payment_id, "state": state})  # relative: same host as the phone

    def mock_issue_code(self, payment_id: str) -> str:
        """A one-time mock authorisation code bound to this payment id."""
        code = "MOCK" + uuid.uuid4().hex[:16]
        self._mock_codes[code] = payment_id
        return code

    async def execute(self, payment_id: str, code: str, mock: bool | None = None) -> dict:
        """POST /v1/payments/{id}/execute after SCA (mock: the code must be the one issued for this payment)."""
        if self._use_real(mock):
            utok = await self._token_code(code)
            return await self._req("POST", PSD2 + f"/v1/payments/{payment_id}/execute", label="/v1/payments/{id}/execute",
                                   json={}, headers=self._hdr(utok, subscriptionId=self.state.get("subscription_id", "")))
        if self._mock_codes.pop(code, None) != payment_id:
            raise BocError("invalid mock authorisation code")
        await self._mock("POST", "/oauth2/token (authorization_code)", {"token_type": "bearer"}, 40, 90)
        self._mock_payments.setdefault(payment_id, {})["status"] = "CPLT"
        return await self._mock("POST", "/v1/payments/{id}/execute", {
            "code": "CPLT", "description": ["The transaction has passed all validations and was successfully posted in bank systems"],
            "refNumber": str(random.randint(10_000_000, 99_999_999))})
