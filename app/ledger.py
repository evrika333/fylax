"""Lemon payment ledger + demo address book.

The BoC statement has no time of day and no counterparty IBAN, so Lemon keeps its own
ledger of payments: timestamp, amount and a *hashed* payee IBAN. It is seeded with
6 months of synthetic history for the demo customer. Nothing from calls is stored here.
"""
from __future__ import annotations

import hashlib
import json
import os
import random
import secrets
import statistics
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parent.parent / "data"
TZ = ZoneInfo("Europe/Nicosia")
IBAN_MIN_LEN = 15      # shortest IBAN in use (Norway)
IBAN_MAX_LEN = 34      # ISO 13616 maximum
SEED_DAYS = 183        # ~6 months of synthetic history
SEED = 357             # fixed: the demo history is the same on every machine


def iban_check(country: str, bban: str) -> str:
    """Build an IBAN with correct mod-97 check digits (ISO 13616 / ISO 7064)."""
    s = bban + country + "00"
    num = "".join(str(int(c, 36)) for c in s)
    return f"{country}{98 - int(num) % 97:02d}{bban}"


def iban_valid(iban: str) -> bool:
    """Structure + mod-97 check: country letters, 2 check digits, alphanumeric BBAN, remainder 1."""
    i = iban.replace(" ", "").upper()
    if not (IBAN_MIN_LEN <= len(i) <= IBAN_MAX_LEN) or not i[:2].isalpha() or not i[2:4].isdigit() or not (i.isascii() and i.isalnum()):
        return False
    s = i[4:] + i[:4]
    try:
        return int("".join(str(int(c, 36)) for c in s)) % 97 == 1
    except ValueError:
        return False


def norm_iban(iban: str) -> str:
    """IBAN without spaces, upper case."""
    return iban.replace(" ", "").upper()


def fmt_iban(iban: str) -> str:
    """IBAN in groups of four for display."""
    i = norm_iban(iban)
    return " ".join(i[k:k + 4] for k in range(0, len(i), 4))


CUSTOMER = {
    "id": "CUST-0001", "name": "Andreas Michael", "account_id": "351012345671",
    "iban": "CY11002003510000000012345671", "card_id": "CARD-4921", "phone": "+357 99 123456",
    "trusted_contact": {"name": "Eleni Michael", "relation": "daughter / κόρη"},
}

# Demo address book (synthetic). Holder names feed the mock VoP registry.
SAVED_PAYEES = [
    {"id": "p-rent", "name": "Kostas Ioannou", "label": "Rent / Ενοίκιο", "iban": iban_check("CY", "00200195000003570048291"),
     "typical": (750, 750)},
    {"id": "p-eac", "name": "Electricity Authority of Cyprus", "label": "Electricity / ΑΗΚ",
     "iban": iban_check("CY", "00500001000000123400991"), "typical": (58, 142)},
    {"id": "p-cyta", "name": "CYTA", "label": "Telephone / ΣΤΚ", "iban": iban_check("CY", "00200195000003570011223"),
     "typical": (42, 49)},
    {"id": "p-water", "name": "Water Board of Nicosia", "label": "Water / Νερό", "iban": iban_check("CY", "00700001000000005550123"),
     "typical": (24, 41)},
    {"id": "p-eleni", "name": "Eleni Michael", "label": "Eleni (daughter / κόρη)", "iban": iban_check("CY", "00200195000003570099887"),
     "typical": (40, 220)},
    {"id": "p-gym", "name": "Olympus Fitness Ltd", "label": "Gym / Γυμναστήριο", "iban": iban_check("CY", "00500001000000777700001"),
     "typical": (45, 45)},
]

# Accounts that are not in the address book, for the demo (synthetic).
DEMO_SAFE_ACCOUNT = {"name": "Christos Nikolaou", "iban": iban_check("CY", "00800001000000048211570")}
DEMO_MULE = {"name": "UAB Greitas Pervedimas", "iban": iban_check("LT", "3250012345678901")}
# the pitch story: the IBAN in the sponsored "send €200, get €350 back" article (reported by other banks)
DEMO_INVEST_SCAM = {"name": "Golden Grove Citrus Ltd", "iban": iban_check("LT", "3250045712904471")}

# Mock VoP registry: IBAN -> registered holder name
VOP_REGISTRY = {norm_iban(p["iban"]): p["name"] for p in SAVED_PAYEES}
VOP_REGISTRY[norm_iban(DEMO_SAFE_ACCOUNT["iban"])] = DEMO_SAFE_ACCOUNT["name"]
VOP_REGISTRY[norm_iban(DEMO_MULE["iban"])] = DEMO_MULE["name"]


def _salt() -> bytes:
    """Per-installation salt for payee hashes (data/salt, 0600, created on first use)."""
    p = DATA / "salt"
    if not p.exists():
        DATA.mkdir(exist_ok=True)
        p.write_bytes(secrets.token_bytes(16))
        os.chmod(p, 0o600)
    return p.read_bytes()


def payee_hash(iban: str) -> str:
    """Salted hash of a payee IBAN: the ledger and the audit log never store the IBAN itself."""
    return hashlib.sha256(_salt() + norm_iban(iban).encode()).hexdigest()[:16]


def consortium_hash(iban: str) -> str:
    """Shared (unsalted per-bank, network-wide) hash used for the consortium lookup."""
    return hashlib.sha256(b"cy-scam-signal-v1|" + norm_iban(iban).encode()).hexdigest()[:20]


MULE_LIST = {
    consortium_hash(DEMO_MULE["iban"]): {"reports": 7, "first_seen": "2026-10-02", "banks": 3},
    consortium_hash(DEMO_INVEST_SCAM["iban"]): {"reports": 12, "first_seen": "2026-11-20", "banks": 4, "kind": "investment scam"},
}


class Ledger:
    """Lemon's own payment ledger (timestamp, amount, hashed payee), seeded with synthetic history."""

    def __init__(self, path: Path = DATA / "ledger.json"):
        self.path = path
        DATA.mkdir(exist_ok=True)
        if not path.exists():
            self.entries = self._seed()
            self.save()
        else:
            self.entries = json.loads(path.read_text())

    def save(self) -> None:
        """Atomic write (temp file + rename)."""
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.entries, indent=0))
        tmp.replace(self.path)

    def _seed(self) -> list[dict]:
        rnd = random.Random(SEED)   # synthetic demo data, not security
        now = datetime.now(TZ)
        start = now - timedelta(days=SEED_DAYS)
        out = []

        def add(day: datetime, payee: dict, amount: float):
            hour = rnd.choices([8, 9, 10, 11, 12, 13, 14, 17, 18, 19, 20],
                               weights=[4, 8, 10, 9, 7, 6, 5, 7, 8, 6, 3])[0]
            ts = day.replace(hour=hour, minute=rnd.randint(0, 59), second=rnd.randint(0, 59), microsecond=0)
            out.append({"ts": ts.isoformat(), "amount": round(amount, 2), "payee_hash": payee_hash(payee["iban"]),
                        "label": payee["label"], "source": "seed"})

        d = start
        while d < now - timedelta(days=1):
            p = {x["id"]: x for x in SAVED_PAYEES}
            if d.day == 2:
                add(d, p["p-rent"], 750)
                add(d, p["p-gym"], 45)
            if d.day == 12:
                add(d, p["p-eac"], rnd.uniform(*p["p-eac"]["typical"]))
            if d.day == 15:
                add(d, p["p-cyta"], rnd.uniform(*p["p-cyta"]["typical"]))
            if d.day == 20 and d.month % 2 == 0:
                add(d, p["p-water"], rnd.uniform(*p["p-water"]["typical"]))
            if d.day in (5, 18) or (d.day == 27 and rnd.random() < 0.5):
                add(d, p["p-eleni"], round(rnd.uniform(*p["p-eleni"]["typical"]) / 10) * 10)
            d += timedelta(days=1)
        out.sort(key=lambda e: e["ts"])
        return out

    # ---- features -------------------------------------------------------------
    def known_payee(self, iban: str) -> bool:
        """Has this customer paid this IBAN before?"""
        h = payee_hash(iban)
        return any(e["payee_hash"] == h for e in self.entries)

    def amounts(self) -> list[float]:
        """Every past payment amount."""
        return [e["amount"] for e in self.entries]

    def p95(self) -> float:
        """95th percentile of past amounts (nearest rank; 0 with no history)."""
        a = sorted(self.amounts())
        if not a:
            return 0.0
        k = max(0, min(len(a) - 1, int(round(0.95 * (len(a) - 1)))))
        return a[k]

    def median(self) -> float:
        """Median past amount (0 with no history)."""
        a = self.amounts()
        return statistics.median(a) if a else 0.0

    def hour_share(self, hour: int) -> float:
        """Share of past payments made within one hour of `hour` (wrapping round midnight); 1.0 with no history."""
        hrs = [datetime.fromisoformat(e["ts"]).astimezone(TZ).hour for e in self.entries]
        if not hrs:
            return 1.0
        near = sum(1 for h in hrs if min(abs(h - hour), 24 - abs(h - hour)) <= 1)
        return near / len(hrs)

    def record(self, iban: str, amount: float, ts: datetime | None = None, label: str = "Lemon payment") -> None:
        """Add a completed payment (hashed payee only) and save."""
        self.entries.append({"ts": (ts or datetime.now(TZ)).isoformat(), "amount": round(amount, 2),
                             "payee_hash": payee_hash(iban), "label": label, "source": "fylax"})
        self.save()

    def statement_rows(self, start: datetime, end: datetime) -> list[dict]:
        """Mock BoC statement rows (dd/mm/yyyy, no time, no counterparty) from the ledger."""
        rows = []
        for e in self.entries:
            t = datetime.fromisoformat(e["ts"])
            if start <= t <= end:
                row_id = hashlib.md5(e["ts"].encode(), usedforsecurity=False).hexdigest()[:20]   # stable mock row id
                rows.append({"id": f"mk{row_id}", "dcInd": "DEBIT",
                             "transactionAmount": {"amount": e["amount"], "currency": "EUR"},
                             "description": "Transfer", "postingDate": t.strftime("%d/%m/%Y"),
                             "valueDate": t.strftime("%d/%m/%Y"), "transactionType": "PAYMENT"})
        return rows
