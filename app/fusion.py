"""Log-odds risk fusion with a content cap and deterministic hard rules.

score = sigmoid(prior + sum(w_i * s_i)), with s_i in [0, 1].
Content cues (live call content) are extra evidence, capped twice: their summed
log-odds at `content_cap`, and the score they can reach at just below the
`content_max_tier` ceiling (T2). Content never decides a hold or block on its own:
T3/T4 need call, device or payment evidence, or a hard rule. Hard rules then set a
minimum tier.
"""
from __future__ import annotations

import math
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

CONFIG_PATH = Path(__file__).resolve().parent.parent / "config.toml"
TIERS = ["T0", "T1", "T2", "T3", "T4"]
CEILING_EPS = 1e-4   # "just below" a tier's upper bound


def load_config(path: Path = CONFIG_PATH) -> dict:
    """Read config.toml (weights, tiers, hard rules, STT and LLM settings)."""
    with open(path, "rb") as f:
        return tomllib.load(f)


def sigmoid(z: float) -> float:
    """Logistic function: log-odds -> probability."""
    return 1.0 / (1.0 + math.exp(-z))


def logit(p: float) -> float:
    """Inverse of sigmoid, for 0 < p < 1."""
    return math.log(p / (1.0 - p))


@dataclass
class Result:
    """One fused score with its explanation (contributions, hard rules, content cap)."""

    score: float
    tier: str
    z: float
    score_without_content: float
    contributions: list = field(default_factory=list)  # [{code, group, w, s, logodds, el, en}]
    hard_rules: list = field(default_factory=list)     # [{id, min_tier, el, en}]
    content_logodds: float = 0.0
    content_applied: float = 0.0
    content_capped: bool = False
    tier_from_score: str = "T0"

    def to_dict(self) -> dict:
        """JSON-ready, rounded for display."""
        return {
            "score": round(self.score, 4), "tier": self.tier, "z": round(self.z, 3),
            "score_without_content": round(self.score_without_content, 4),
            "tier_from_score": self.tier_from_score,
            "contributions": self.contributions, "hard_rules": self.hard_rules,
            "content_logodds": round(self.content_logodds, 3),
            "content_applied": round(self.content_applied, 3),
            "content_capped": self.content_capped,
        }


class Fusion:
    """Log-odds fusion of signal strengths with the content cap and hard rules from config.toml."""

    def __init__(self, cfg: dict | None = None):
        self.cfg = cfg or load_config()
        f = self.cfg["fusion"]
        self.prior = float(f["prior"])
        self.content_cap = float(f["content_cap"])
        self.content_max_tier = f["content_max_tier"]
        t = self.cfg["tiers"]
        self.bounds = [(t["T0"], "T0"), (t["T1"], "T1"), (t["T2"], "T2"), (t["T3"], "T3")]
        self.signals = self.cfg["signals"]
        self.rules = self.cfg.get("hard_rules", [])

    def tier_of(self, p: float) -> str:
        """Score -> tier by the configured (exclusive) upper bounds."""
        for bound, name in self.bounds:
            if p < bound:
                return name
        return "T4"

    def upper_bound(self, tier: str) -> float:
        """Highest score that still maps to `tier` (just below its upper bound)."""
        for bound, name in self.bounds:
            if name == tier:
                return bound - CEILING_EPS
        return 1.0

    def fuse(self, active: dict[str, float]) -> Result:
        """active: signal code -> strength in [0, 1] (0/absent = not present)."""
        z_base, z_content = self.prior, 0.0
        contribs = []
        for code, s in active.items():
            if code not in self.signals:
                raise KeyError(f"unknown signal {code}")
            s = max(0.0, min(1.0, float(s)))
            if s <= 0:
                continue
            sig = self.signals[code]
            lo = sig["w"] * s
            contribs.append({"code": code, "group": sig["group"], "w": sig["w"], "s": round(s, 3),
                             "logodds": round(lo, 3), "el": sig["el"], "en": sig["en"]})
            if sig["group"] == "content":
                z_content += lo
            else:
                z_base += lo

        content_capped = False
        applied = z_content
        if applied > self.content_cap:
            applied, content_capped = self.content_cap, True
        p_base = sigmoid(z_base)
        p_full = sigmoid(z_base + applied)
        # Content may raise the score at most to just below the content_max_tier ceiling.
        # Holds and blocks (above it) need call/device/payment evidence.
        ceiling = self.upper_bound(self.content_max_tier)
        if p_base >= ceiling:
            if z_content > 0:
                content_capped = True
            applied, p_full = 0.0, p_base
        elif p_full > ceiling:
            p_full, applied, content_capped = ceiling, logit(ceiling) - z_base, True
        p = max(p_base, p_full)
        tier = self.tier_of(p)
        tier_from_score = tier

        fired = []
        present = {c["code"] for c in contribs}
        for r in self.rules:
            if all(code in present for code in r["all"]):
                fired.append({"id": r["id"], "min_tier": r["min_tier"], "el": r["el"], "en": r["en"]})
                if TIERS.index(r["min_tier"]) > TIERS.index(tier):
                    tier = r["min_tier"]
        contribs.sort(key=lambda c: -c["logodds"])
        return Result(score=p, tier=tier, z=z_base + applied, score_without_content=p_base,
                      contributions=contribs, hard_rules=fired, content_logodds=z_content,
                      content_applied=applied, content_capped=content_capped, tier_from_score=tier_from_score)
