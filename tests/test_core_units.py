"""Small pure building blocks: fusion maths and tier bands, fuzzy stem matching, the STT ring buffer."""
import math

import numpy as np
import pytest

from app.cues import _lev, stem_match, strip_accents, tokenize
from app.fusion import TIERS, Fusion, load_config, logit, sigmoid
from app.stt import RingBuffer

F = Fusion()


# ---- fusion --------------------------------------------------------------------------------
def test_sigmoid_logit_are_inverse():
    for p in (0.01, 0.3, 0.5, 0.8, 0.99):
        assert math.isclose(sigmoid(logit(p)), p, rel_tol=1e-12)
    assert sigmoid(0) == 0.5


def test_tier_bands_follow_config_bounds():
    t = load_config()["tiers"]
    assert F.tier_of(0.0) == "T0"
    assert F.tier_of(t["T0"] - 1e-9) == "T0" and F.tier_of(t["T0"]) == "T1"   # upper bounds are exclusive
    assert F.tier_of(t["T1"]) == "T2"
    assert F.tier_of(t["T2"]) == "T3"
    assert F.tier_of(t["T3"]) == "T4" and F.tier_of(1.0) == "T4"
    for name in ("T0", "T1", "T2", "T3"):
        assert F.tier_of(F.upper_bound(name)) == name
    assert F.upper_bound("T4") == 1.0


def test_strength_is_clamped_and_zero_is_absent():
    over = F.fuse({"first_time_payee": 7.0})
    exact = F.fuse({"first_time_payee": 1.0})
    assert over.score == exact.score
    assert F.fuse({"first_time_payee": 0.0}).contributions == []
    assert F.fuse({"first_time_payee": -1.0}).score == F.fuse({}).score


def test_contributions_sorted_and_explained():
    r = F.fuse({"first_time_payee": 1, "remote_access": 1, "unusual_hour": 1})
    lo = [c["logodds"] for c in r.contributions]
    assert lo == sorted(lo, reverse=True)
    for c in r.contributions:
        assert c["el"] and c["en"] and c["group"] in ("call", "device", "payment", "content")


def test_to_dict_is_json_ready_and_tier_is_known():
    d = F.fuse({"no_boc_token": 1, "cue_otp": 1}).to_dict()
    assert d["tier"] in TIERS and 0 < d["score"] < 1
    assert d["score"] == round(d["score"], 4)
    assert set(d) >= {"score", "tier", "contributions", "hard_rules", "content_capped", "score_without_content"}


def test_every_signal_and_rule_in_config_is_well_formed():
    cfg = load_config()
    for code, s in cfg["signals"].items():
        assert s["w"] > 0, code
        assert s["group"] in ("call", "device", "payment", "content"), code
    for r in cfg.get("hard_rules", []):
        assert r["min_tier"] in TIERS
        assert all(code in cfg["signals"] for code in r["all"]), r["id"]


# ---- cue matching helpers ---------------------------------------------------------------------
def test_levenshtein_with_limit():
    assert _lev("kodiko", "kodiko", 1) == 0
    assert _lev("kodiko", "kodika", 1) == 1
    assert _lev("kodiko", "xxxxxx", 2) == 3        # beyond the limit: limit + 1
    assert _lev("ab", "abcdef", 1) == 2


def test_stem_match_exact_fuzzy_and_short_stems():
    assert stem_match("logariasmo", "logariasm") == 1.0
    assert stem_match("logarismo", "logariasm") == 0.8      # one letter dropped by the ASR
    assert stem_match("pim", "pin") == 0.0                  # short stems must match exactly
    assert stem_match("unrelated", "logariasm") == 0.0


def test_tokenize_folds_scripts_and_strips_accents():
    assert strip_accents("κωδικό") == "κωδικο"
    toks = tokenize("Πείτε μου τον ΚΩΔΙΚΟ!")
    assert [o for o, _ in toks] == ["Πείτε", "μου", "τον", "ΚΩΔΙΚΟ"]
    assert toks[-1][1].startswith("kodik")


# ---- STT ring buffer (RAM only, fixed size) ---------------------------------------------------
def test_ring_keeps_only_the_last_seconds():
    rb = RingBuffer(0.001)              # 16 samples at 16 kHz
    assert rb.n == 16
    rb.write(np.arange(10, dtype=np.int16))
    assert rb.read(0, 10).tolist() == list(range(10))
    rb.write(np.arange(10, 20, dtype=np.int16))   # wraps round
    assert rb.total == 20
    assert rb.read(0, 20).tolist() == list(range(4, 20))   # the first 4 samples are gone
    assert rb.read(15, 18).tolist() == [15, 16, 17]


def test_ring_large_write_and_empty_read():
    rb = RingBuffer(0.001)
    rb.write(np.arange(100, dtype=np.int16))
    assert rb.read(rb.total - 16, rb.total).tolist() == list(range(84, 100))   # the newest n samples survive
    assert rb.read(5, 5).size == 0


def test_ring_wipe_zeroes_in_place():
    rb = RingBuffer(0.001)
    rb.write(np.full(16, 1234, dtype=np.int16))
    assert rb.wipe() == 32
    assert not rb.buf.any()


@pytest.mark.parametrize("seconds", [1, 12])
def test_ring_size_is_fixed(seconds):
    rb = RingBuffer(seconds)
    before = rb.buf.nbytes
    for _ in range(5):
        rb.write(np.ones(16000 * seconds, dtype=np.int16))
    assert rb.buf.nbytes == before == seconds * 16000 * 2
