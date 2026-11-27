"""Fusion + hard-rule tests, using the report's example scenarios
(tier table in "AI fraud flagging system BoC hackathon.md" and the simulator in
fylax-scam-guard.html, whose default ticks give 0.82 / T3)."""
import math

import pytest

from app.fusion import Fusion, sigmoid

F = Fusion()


def fuse(*codes, **strengths):
    active = {c: 1.0 for c in codes}
    active.update(strengths)
    return F.fuse(active)


def test_prior_only_is_t0():
    r = fuse()
    assert r.tier == "T0"
    assert r.score == pytest.approx(sigmoid(-3.0))  # 0.047


def test_t0_usual_payee_usual_amount():
    # report T0 example: "Usual payee, usual amount", no call
    r = fuse()
    assert r.tier == "T0" and not r.hard_rules


def test_t1_new_payee_while_on_call():
    # report T1 example: "New payee while on a call" (BoC not calling)
    r = fuse("no_boc_token", "first_time_payee")
    assert r.score == pytest.approx(sigmoid(-0.4), abs=1e-4)  # 0.40
    assert r.tier == "T1"


def test_simulator_default_is_082_t3():
    # simulator default ticks: on a call + unknown caller ID + first-time payee + amount > p95
    r = fuse("no_boc_token", "caller_id_risk", "first_time_payee", "amount_p95")
    assert round(r.score, 2) == 0.82
    assert r.tier == "T3"
    assert [h["id"] for h in r.hard_rules] == ["HR_CALL_NEWPAYEE_LARGE"]


def test_t2_on_call_new_payee_balance_drain():
    # report T2 example family: on a call + new payee + large share of balance (below p95)
    r = fuse("no_boc_token", "first_time_payee", "balance_50", "caller_id_risk")
    assert r.tier == "T2"
    assert 0.6 <= r.score < 0.8


def test_t3_unverified_caller_code_request_balance_drain():
    # report T3 example: unverified "bank" caller + OTP-request context + balance drain.
    # Under the content cap the code request alone can't make it a hold (T2) ...
    r = fuse("no_boc_token", "caller_id_risk", "cue_otp", "balance_50")
    assert r.tier == "T2" and r.content_capped
    # ... a drain is a transfer to a new "safe account" above the usual amount -> hold
    r = fuse("no_boc_token", "caller_id_risk", "cue_otp", "balance_50", "first_time_payee", "amount_p95")
    assert r.tier in ("T3", "T4")
    # payment evidence alone (no content): new payee + drain, below p95
    r = fuse("no_boc_token", "caller_id_risk", "balance_50", "first_time_payee", "app_opened_mid_call")
    assert 0.8 <= r.score < 0.9 and r.tier == "T3"


def test_t4_vop_nomatch_remote_access():
    # report T4 example: VoP no-match + (foreign BIC) + remote-access app active
    r = fuse("vop_mismatch", "first_time_payee", "remote_access", "no_boc_token")
    assert r.tier == "T4" and r.score > 0.9


def test_hard_rule_call_newpayee_large_forces_t3_even_with_low_score():
    # strengths below 1 keep the score low, but the rule fires on presence
    r = F.fuse({"no_boc_token": 0.3, "first_time_payee": 0.3, "amount_p95": 0.3})
    assert r.tier_from_score in ("T0", "T1")
    assert r.tier == "T3"


def test_hard_rule_mule_always_t4():
    r = fuse("mule_list")
    assert r.score < 0.9  # score alone would be T1 (sigmoid(-0.5) = 0.38)
    assert r.tier == "T4"
    assert any(h["id"] == "HR_MULE" for h in r.hard_rules)


def test_hard_rule_vop_mismatch_new_payee_at_least_t1():
    r = F.fuse({"vop_mismatch": 0.2, "first_time_payee": 0.2})
    assert r.tier_from_score == "T0"
    assert r.tier == "T1"


def test_content_alone_cannot_pass_t2():
    # Call B before any payment: no token + spoofed ID + every content cue
    r = fuse("no_boc_token", "caller_id_risk", "cue_otp", "cue_safe_account", "cue_remote_access",
             "cue_secrecy", "cue_urgency", "cue_pretext", "llm_judge")
    assert r.tier == "T2"
    assert r.score < 0.8
    assert r.content_capped


def test_content_alone_without_call_context_cannot_pass_t2():
    r = fuse("cue_otp", "cue_safe_account", "cue_remote_access", "cue_secrecy")
    assert r.tier in ("T1", "T2") and r.score < 0.8


def test_content_sum_capped():
    r = fuse("cue_otp", "cue_safe_account", "cue_remote_access", "first_time_payee")
    assert r.content_logodds == pytest.approx(4.8)
    assert r.content_applied == pytest.approx(F.content_cap)


def test_content_raises_score_up_to_t2_ceiling():
    base = fuse("no_boc_token", "first_time_payee")  # 0.40, T1
    with_content = fuse("no_boc_token", "first_time_payee", "cue_urgency")
    assert with_content.score == pytest.approx(sigmoid(-3 + 1.6 + 1.0 + 0.5), abs=1e-4)
    assert with_content.score > base.score and not with_content.content_capped
    capped = fuse("no_boc_token", "first_time_payee", "cue_otp", "cue_safe_account")
    assert capped.tier == "T2" and capped.content_capped


def test_content_never_lifts_a_hold_to_block():
    hold = fuse("no_boc_token", "caller_id_risk", "first_time_payee", "amount_p95")
    loud = fuse("no_boc_token", "caller_id_risk", "first_time_payee", "amount_p95",
                "cue_otp", "cue_safe_account", "cue_remote_access", "llm_judge")
    assert hold.tier == loud.tier == "T3"
    assert loud.score == pytest.approx(hold.score)


def test_call_a_verified_boc_known_payee_stays_t0():
    # Call A: BoC token present -> no no_boc_token; caller ID fine; usual payee + amount
    r = fuse()
    assert r.tier == "T0"


def test_demo_call_b_ladder():
    # The 5-minute demo: T1 on connect -> T2 from content -> T3 hold -> T4 mule
    connect = fuse("no_boc_token", "caller_id_risk")
    assert connect.tier == "T1"
    talk = fuse("no_boc_token", "caller_id_risk", "cue_otp", "cue_safe_account")
    assert talk.tier == "T2"
    # 1st transfer: new payee, €2,000 (> p95, < 50% balance), with the content cues still active
    pay = F.fuse({"no_boc_token": 1, "caller_id_risk": 1, "first_time_payee": 1, "amount_p95": 1,
                  "cue_otp": 1, "cue_safe_account": 1})
    assert pay.tier == "T3"
    mule = F.fuse({"no_boc_token": 1, "caller_id_risk": 1, "first_time_payee": 1, "amount_p95": 1,
                   "balance_50": 1, "mule_list": 1})
    assert mule.tier == "T4"


def test_no_single_weak_signal_exceeds_t1():
    for code, sig in F.signals.items():
        if code in ("mule_list", "sme_iban_changed"):  # deterministic hard rules by design
            continue
        r = F.fuse({code: 1.0})
        assert r.tier in ("T0", "T1"), (code, r.score)


def test_unknown_signal_rejected():
    with pytest.raises(KeyError):
        F.fuse({"emotion_stress": 1.0})
