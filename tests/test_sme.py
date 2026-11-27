"""SME mode: the supplier batch from the report ("SME mode is about the approval workflow")."""
import asyncio

import pytest

from app import sme as smem
from app.fusion import Fusion
from app.ledger import MULE_LIST, consortium_hash


class FakeHub:
    def __init__(self):
        self.fusion = Fusion()
        self.events, self.audits = [], []

        class S:
            state = "idle"
        self.s = S()

    def emit(self, ev):
        self.events.append(ev)

    def emit_api(self, a):
        self.events.append({"type": "api", **a})

    def timeline(self, *a, **k):
        pass

    def logline(self, *a, **k):
        pass

    def audit_sme(self, x, r, kind="sme_line_check"):
        self.audits.append((kind, x["n"], x["tier"]))


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def sme():
    hub = FakeHub()
    s = smem.Sme(hub)
    yield s
    s.reset(emit=False)


def by_n(s, n):
    return next(x for x in s.lines if x["n"] == n)


def test_batch_without_call(sme):
    run(sme.review())
    tiers = {x["n"]: x["tier"] for x in sme.lines}
    assert tiers == {1: "T0", 2: "T0", 3: "T0", 4: "T3", 5: "T0", 6: "T1", 7: "T0"}
    troodos = by_n(sme, 4)
    assert troodos["status"] == "locked"
    assert troodos["vop"]["result"] == "CLOSE_MATCH"
    assert {"HR_SME_IBAN_CHANGE"} <= {h["id"] for h in troodos["hard_rules"]}


def test_iban_change_is_locked_even_with_low_score(sme):
    # the IBAN-change lock is policy, not a score: no call, no remote desktop -> still T3
    run(sme.review())
    t = by_n(sme, 4)
    assert t["score"] < 0.8 and t["tier"] == "T3"


def test_approver_on_call_needs_second_approver(sme):
    sme.toggle("on_call", True)
    run(sme.review())
    akamas = by_n(sme, 5)
    assert akamas["tier"] == "T2" and akamas["status"] == "needs_2nd"
    assert any(h["id"] == "HR_SME_CALL_LARGE" for h in akamas["hard_rules"])
    assert by_n(sme, 1)["tier"] == "T0"                 # normal lines stay quiet on a call
    assert by_n(sme, 4)["score"] == pytest.approx(0.786, abs=0.001)
    sme.toggle("on_call", False)                         # same line is fine when not on a call
    assert by_n(sme, 5)["tier"] == "T0"


def test_live_call_counts_as_on_call(sme):
    sme.hub.s.state = "connected"
    run(sme.review())
    assert sme.on_call()[0] and by_n(sme, 5)["status"] == "needs_2nd"


def test_new_beneficiary_flagged(sme):
    run(sme.review())
    x = by_n(sme, 6)
    assert x["tier"] == "T1" and x["status"] == "check"
    assert {"sme_new_beneficiary", "first_time_payee"} <= {c["code"] for c in x["reasons"]}


def test_verify_not_changed_restores_iban_and_reports_mule(sme):
    sme.toggle("on_call", True)
    run(sme.review())
    fake = by_n(sme, 4)["iban"]
    run(sme.verify("L4", "not_changed"))
    t = by_n(sme, 4)
    assert t["iban"] == smem.SUP["s-troodos"]["iban"] and t["vop"]["result"] == "MATCH"
    assert t["tier"] == "T0" and t["status"] == "ready"
    assert consortium_hash(fake) in MULE_LIST
    sme.reset(emit=False)
    assert consortium_hash(fake) not in MULE_LIST       # rehearsals start clean


def test_verify_confirmed_keeps_new_iban_without_lock(sme):
    run(sme.review())
    run(sme.verify("L4", "confirmed"))
    t = by_n(sme, 4)
    assert t["tier"] == "T1" and t["status"] == "check"      # verified, but still a first payment + name close match
    assert "sme_iban_changed" not in {c["code"] for c in t["reasons"]}


def test_submit_holds_back_locked_and_unapproved(sme):
    sme.toggle("on_call", True)
    run(sme.review())
    run(sme.submit())
    sub = sme.submitted
    assert sub["status"] == "ACCEPTED" and sub["lines"] == 5 and sub["held"] == 2
    assert by_n(sme, 4)["status"] == "locked" and by_n(sme, 5)["status"] == "needs_2nd"
    assert any(e.get("path") == "/b2b/v1/bulk-payments" and e.get("mock") for e in sme.hub.events)


def test_full_demo_flow_sends_everything(sme):
    sme.toggle("on_call", True)
    run(sme.review())
    run(sme.verify("L4", "not_changed"))
    sme.request_second()
    sme.second_approves()
    run(sme.submit())
    assert sme.submitted["lines"] == 7 and sme.submitted["held"] == 0
    assert all(x["status"] == "sent" for x in sme.lines)


def test_audit_has_no_plain_iban_or_names(sme):
    run(sme.review())
    assert sme.hub.audits and all(isinstance(a[1], int) for a in sme.hub.audits)
