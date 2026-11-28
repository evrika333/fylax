"""Mock services (clearly labelled MOCK on the dashboard): VoP name check, BoC call
registry, telco caller-ID risk, consortium mule list, card freeze."""
from __future__ import annotations

import difflib
import time
import unicodedata
from datetime import UTC, datetime

from .ledger import MULE_LIST, VOP_REGISTRY, consortium_hash, norm_iban

BOC_NUMBERS = {"22128000", "+35722128000", "80000500"}  # BoC customer-service numbers


def _n(s: str) -> str:
    """Name for comparison: lower case, no accents, punctuation -> spaces, whitespace collapsed."""
    s = "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")
    return " ".join("".join(c if c.isalnum() else " " for c in s).split())


def vop(iban: str, name: str) -> dict:
    """Verification of Payee, BoC's four outcomes."""
    holder = VOP_REGISTRY.get(norm_iban(iban))
    if holder is None:
        return {"result": "NOT_POSSIBLE", "description": "Verification not possible (account unknown to the scheme)"}
    a, b = _n(name), _n(holder)
    if a == b:
        return {"result": "MATCH", "description": "Name matches the account holder"}
    ratio = difflib.SequenceMatcher(None, a, b).ratio()
    tokens = set(a.split()) & set(b.split())
    if ratio >= 0.75 or (tokens and ratio >= 0.55):
        return {"result": "CLOSE_MATCH", "description": "Close match", "suggested_name": holder}
    return {"result": "NO_MATCH", "description": "Name does not match the account holder"}


class CallRegistry:
    """BoC contact-centre CTI: "BoC is calling this customer now, agent X"."""

    def __init__(self) -> None:
        self.tokens: dict[str, dict] = {}

    def write(self, customer: str, agent: str, number: str) -> dict:
        """The contact centre starts a call to `customer`: store a call token."""
        tok = {"customer": customer, "agent": agent, "number": number,
               "token": f"boc-cti-{int(time.time() * 1000):x}", "since": datetime.now(UTC).isoformat()}
        self.tokens[customer] = tok
        return tok

    def clear(self, customer: str | None = None) -> None:
        """Drop one customer's call token, or all of them."""
        if customer:
            self.tokens.pop(customer, None)
        else:
            self.tokens.clear()

    def lookup(self, customer: str) -> dict:
        """Is BoC calling this customer right now (and which agent)?"""
        t = self.tokens.get(customer)
        return {"customer": customer, "boc_calling": bool(t), "agent": t["agent"] if t else None,
                "token": t["token"] if t else None, "since": t["since"] if t else None}


def telco_cli_risk(msisdn: str, route: str) -> dict:
    """route is what the (mock) network saw: 'boc_trunk' | 'intl_gateway' | 'domestic_mobile'."""
    num = msisdn.replace(" ", "")
    is_boc_number = num in BOC_NUMBERS or num.lstrip("+").removeprefix("357") in BOC_NUMBERS
    if route == "intl_gateway":
        return {"msisdn": msisdn, "presented_cc": "+357", "ingress": "international gateway",
                "spoofed": True, "risk": 0.95, "is_bank_number": is_boc_number,
                "reason": "International route presenting a Cypriot (+357) number" +
                          (" that belongs to Bank of Cyprus" if is_boc_number else "")}
    if route == "boc_trunk":
        return {"msisdn": msisdn, "presented_cc": "+357", "ingress": "BoC contact-centre SIP trunk",
                "spoofed": False, "risk": 0.02, "is_bank_number": is_boc_number, "reason": "Domestic trunk owned by the number holder"}
    return {"msisdn": msisdn, "presented_cc": "+357", "ingress": "domestic mobile", "spoofed": False,
            "risk": 0.3, "is_bank_number": False, "reason": "Unknown domestic caller"}


def consortium_iban_risk(iban: str) -> dict:
    """Shared mule-list lookup by the network-wide IBAN hash: {iban_hash, listed, reports?, banks?, first_seen?, kind?}."""
    h = consortium_hash(iban)
    hit = MULE_LIST.get(h)
    return {"iban_hash": h, "listed": bool(hit), **(hit or {})}


FROZEN: dict[str, str] = {}


def freeze_card(card_id: str) -> dict:
    """Mock card API: freeze."""
    FROZEN[card_id] = datetime.now(UTC).isoformat()
    return {"cardId": card_id, "status": "FROZEN", "at": FROZEN[card_id]}


def unfreeze_card(card_id: str) -> dict:
    """Mock card API: unfreeze."""
    FROZEN.pop(card_id, None)
    return {"cardId": card_id, "status": "ACTIVE", "at": datetime.now(UTC).isoformat()}
