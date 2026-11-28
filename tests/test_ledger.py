"""Ledger: IBAN check digits, hashing (no plain IBAN stored) and the payment-history features."""
import json
from datetime import datetime, timedelta

import pytest

from app.ledger import (
    DEMO_INVEST_SCAM,
    DEMO_MULE,
    DEMO_SAFE_ACCOUNT,
    MULE_LIST,
    SAVED_PAYEES,
    TZ,
    VOP_REGISTRY,
    Ledger,
    consortium_hash,
    fmt_iban,
    iban_check,
    iban_valid,
    norm_iban,
    payee_hash,
)


# ---- IBAN --------------------------------------------------------------------------------
@pytest.mark.parametrize("iban", [
    "GB82 WEST 1234 5698 7654 32",          # ECBS example
    "DE89370400440532013000",
    "CY17002001280000001200527600",
    "cy17 0020 0128 0000 0012 0052 7600",   # lower case + spaces are normalised
])
def test_known_valid_ibans(iban):
    assert iban_valid(iban)


@pytest.mark.parametrize("iban", [
    "GB82WEST12345698765433",                # one digit off: mod-97 fails
    "CY18002001280000001200527600",          # wrong check digits
    "GB82WEST",                              # too short
    "1282WEST12345698765432",                # country must be letters
    "GBXXWEST12345698765432",                # check digits must be digits
    "GB82WEST1234569876543-",                # punctuation
    "CY17" + "0" * 40,                       # longer than ISO 13616 allows
    "",
])
def test_invalid_ibans(iban):
    assert not iban_valid(iban)


def test_iban_check_builds_valid_check_digits():
    for bban in ("00200195000003570048291", "00500001000000123400991", "00800001000000048211570"):
        iban = iban_check("CY", bban)
        assert iban.startswith("CY") and iban.endswith(bban) and len(iban) == len(bban) + 4
        assert iban_valid(iban)
    assert iban_check("GB", "WEST12345698765432") == "GB82WEST12345698765432"


def test_every_demo_iban_is_valid():
    for p in SAVED_PAYEES:
        assert iban_valid(p["iban"]), p["id"]
    for acct in (DEMO_SAFE_ACCOUNT, DEMO_MULE, DEMO_INVEST_SCAM):
        assert iban_valid(acct["iban"]), acct["name"]


def test_norm_and_fmt():
    assert norm_iban(" lt34 3250 0457 1290 4471 ") == "LT343250045712904471"
    assert fmt_iban("LT343250045712904471") == "LT34 3250 0457 1290 4471"
    assert norm_iban(fmt_iban(DEMO_MULE["iban"])) == DEMO_MULE["iban"]


# ---- hashing + mule list -------------------------------------------------------------------
def test_payee_hash_is_stable_salted_and_format_independent():
    iban = DEMO_SAFE_ACCOUNT["iban"]
    h = payee_hash(iban)
    assert h == payee_hash(fmt_iban(iban).lower())
    assert len(h) == 16 and iban not in h
    assert h != payee_hash(DEMO_MULE["iban"])
    assert h != consortium_hash(iban)[:16]   # bank-local salt: not the network-wide hash


def test_consortium_hash_is_network_wide_and_unsalted():
    # every bank must compute the same value for the same IBAN, so it cannot depend on data/salt
    assert consortium_hash("LT34 3250 0457 1290 4471") == consortium_hash("LT343250045712904471")
    assert len(consortium_hash(DEMO_MULE["iban"])) == 20


def test_demo_mule_accounts_are_listed_and_safe_account_is_not():
    assert consortium_hash(DEMO_MULE["iban"]) in MULE_LIST
    assert MULE_LIST[consortium_hash(DEMO_INVEST_SCAM["iban"])]["kind"] == "investment scam"
    assert consortium_hash(DEMO_SAFE_ACCOUNT["iban"]) not in MULE_LIST
    for p in SAVED_PAYEES:
        assert consortium_hash(p["iban"]) not in MULE_LIST


def test_vop_registry_has_the_address_book():
    for p in SAVED_PAYEES:
        assert VOP_REGISTRY[norm_iban(p["iban"])] == p["name"]


# ---- ledger features -------------------------------------------------------------------------
def _ledger(tmp_path, entries):
    path = tmp_path / "ledger.json"
    path.write_text(json.dumps(entries))
    return Ledger(path)


def _entry(ts, amount, iban="CY17002001280000001200527600"):
    return {"ts": ts.isoformat(), "amount": amount, "payee_hash": payee_hash(iban), "label": "x", "source": "seed"}


def test_seeded_ledger_is_synthetic_and_hashed(tmp_path):
    led = Ledger(tmp_path / "seed.json")
    assert (tmp_path / "seed.json").exists()
    assert len(led.entries) > 30          # ~6 months of bills, rent and family transfers
    raw = (tmp_path / "seed.json").read_text()
    for p in SAVED_PAYEES:
        assert p["iban"] not in raw          # only hashed payees on disk
    assert led.known_payee(SAVED_PAYEES[0]["iban"])
    assert not led.known_payee(DEMO_MULE["iban"])
    assert led.entries == sorted(led.entries, key=lambda e: e["ts"])


def test_percentile_median_and_empty_history(tmp_path):
    now = datetime(2026, 11, 1, 10, 0, tzinfo=TZ)
    led = _ledger(tmp_path, [_entry(now + timedelta(days=i), float(a)) for i, a in enumerate(range(10, 210, 10))])
    assert led.median() == 105.0
    assert led.p95() == 190.0
    empty = _ledger(tmp_path, [])
    assert empty.p95() == 0.0 and empty.median() == 0.0 and empty.hour_share(3) == 1.0


def test_hour_share_wraps_round_midnight(tmp_path):
    base = datetime(2026, 11, 1, tzinfo=TZ)
    led = _ledger(tmp_path, [_entry(base.replace(hour=h), 10.0) for h in (23, 0, 1, 12)])
    assert led.hour_share(0) == 0.75        # 23, 0 and 1 are within one hour of midnight
    assert led.hour_share(12) == 0.25
    assert led.hour_share(6) == 0.0


def test_record_saves_hash_not_iban(tmp_path):
    led = _ledger(tmp_path, [])
    iban = DEMO_SAFE_ACCOUNT["iban"]
    led.record(iban, 123.456, ts=datetime(2026, 11, 2, 9, 30, tzinfo=TZ))
    saved = json.loads((tmp_path / "ledger.json").read_text())
    assert saved == [{"ts": "2026-11-02T09:30:00+02:00", "amount": 123.46, "payee_hash": payee_hash(iban),
                      "label": "Lemon payment", "source": "fylax"}]
    assert led.known_payee(fmt_iban(iban))


def test_statement_rows_have_no_time_or_counterparty(tmp_path):
    t = datetime(2026, 11, 5, 14, 7, tzinfo=TZ)
    led = _ledger(tmp_path, [_entry(t, 50.0), _entry(t - timedelta(days=400), 70.0)])
    rows = led.statement_rows(t - timedelta(days=30), t + timedelta(days=1))
    assert len(rows) == 1
    row = rows[0]
    assert row["postingDate"] == "05/11/2026" and row["transactionAmount"] == {"amount": 50.0, "currency": "EUR"}
    assert row["id"] == led.statement_rows(t - timedelta(days=30), t + timedelta(days=1))[0]["id"]   # stable id
    assert "payee_hash" not in row and "14:07" not in json.dumps(row)
