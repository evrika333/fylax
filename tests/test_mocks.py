"""The labelled MOCK services: VoP outcomes, telco caller-ID risk, call registry, mule list, card freeze."""
from app import mocks
from app.ledger import DEMO_INVEST_SCAM, DEMO_MULE, DEMO_SAFE_ACCOUNT, SAVED_PAYEES, consortium_hash, fmt_iban

RENT = SAVED_PAYEES[0]   # Kostas Ioannou


def test_vop_match_ignores_case_accents_and_punctuation():
    assert mocks.vop(RENT["iban"], "KOSTAS  ioannou")["result"] == "MATCH"
    assert mocks.vop(fmt_iban(RENT["iban"]), "Kóstas Ioannou.")["result"] == "MATCH"


def test_vop_close_match_suggests_the_holder():
    r = mocks.vop(RENT["iban"], "Kostas Ioanou")
    assert r["result"] == "CLOSE_MATCH" and r["suggested_name"] == "Kostas Ioannou"


def test_vop_no_match_and_unknown_account():
    assert mocks.vop(RENT["iban"], "Golden Grove Citrus")["result"] == "NO_MATCH"
    assert mocks.vop("DE89370400440532013000", "Anyone")["result"] == "NOT_POSSIBLE"


def test_telco_flags_a_spoofed_bank_number_on_an_international_route():
    r = mocks.telco_cli_risk("+357 22128000", "intl_gateway")
    assert r["spoofed"] and r["is_bank_number"] and r["risk"] > 0.9
    assert "Bank of Cyprus" in r["reason"]
    real = mocks.telco_cli_risk("22128000", "boc_trunk")
    assert not real["spoofed"] and real["is_bank_number"] and real["risk"] < 0.1
    other = mocks.telco_cli_risk("99123456", "domestic_mobile")
    assert not other["spoofed"] and not other["is_bank_number"]


def test_call_registry_write_lookup_clear():
    reg = mocks.CallRegistry()
    assert reg.lookup("CUST-1")["boc_calling"] is False
    tok = reg.write("CUST-1", "Maria K.", "22128000")
    hit = reg.lookup("CUST-1")
    assert hit["boc_calling"] and hit["agent"] == "Maria K." and hit["token"] == tok["token"]
    assert reg.lookup("CUST-2")["boc_calling"] is False   # per customer
    reg.clear("CUST-1")
    assert reg.lookup("CUST-1")["boc_calling"] is False
    reg.write("CUST-1", "a", "1")
    reg.write("CUST-2", "b", "2")
    reg.clear()
    assert not reg.tokens


def test_consortium_lookup_returns_only_a_hash():
    hit = mocks.consortium_iban_risk(fmt_iban(DEMO_INVEST_SCAM["iban"]))
    assert hit["listed"] and hit["reports"] == 12 and hit["banks"] == 4
    assert hit["iban_hash"] == consortium_hash(DEMO_INVEST_SCAM["iban"])
    assert DEMO_INVEST_SCAM["iban"] not in str(hit)
    assert mocks.consortium_iban_risk(DEMO_MULE["iban"])["listed"]
    miss = mocks.consortium_iban_risk(DEMO_SAFE_ACCOUNT["iban"])
    assert miss == {"iban_hash": consortium_hash(DEMO_SAFE_ACCOUNT["iban"]), "listed": False}


def test_freeze_and_unfreeze_card():
    r = mocks.freeze_card("CARD-TEST")
    assert r["status"] == "FROZEN" and "CARD-TEST" in mocks.FROZEN
    r = mocks.unfreeze_card("CARD-TEST")
    assert r["status"] == "ACTIVE" and "CARD-TEST" not in mocks.FROZEN
    mocks.unfreeze_card("CARD-NEVER-FROZEN")   # idempotent
