"""Optional LLM judge: every few seconds, the last ~30 s of transcript goes to Claude
Haiku 5.5, which returns strict JSON about WHAT IS BEING ASKED FOR. Only active when
ANTHROPIC_API_KEY is set; otherwise Lemon uses the rules alone.

Privacy: this sends call text to Anthropic's API (a third-party processor). The
transcript is not stored by Lemon; see README for the trade-off.
"""
from __future__ import annotations

import json
import logging
import os

log = logging.getLogger("fylax.judge")
TIMEOUT_S = 15.0
MAX_TOKENS = 1024

SYSTEM = """You are one signal inside Lemon. Lemon's goal is to end the endless race between scammers and security teams: instead of chasing specific scam tricks, it acts on the behaviour anomaly that every scam causes. So judge the behaviour the caller pushes for, even when the story or pretext is one you have never seen.
You check live phone-call transcripts for bank-impersonation and authorised-push-payment scam scripts in Cyprus (Greek, English, Russian; transcripts come from speech recognition and contain errors).
Judge ONLY what the caller is asking the customer to do or reveal: one-time codes, PINs or passwords; moving money to a "safe" or "protected" account; installing AnyDesk/TeamViewer or sharing the screen; secrecy; artificial urgency; police, PayPal, courier, fine or "suspicious transaction" pretexts; claiming to be the bank; or any other request that pulls the customer away from how a normal bank call goes (stay on the line, act now, move money or give access to someone new).
Do NOT judge emotion, stress, tone, voice, accent, or who the speaker is. Do not guess identities.
A real bank agent never asks for codes, PINs, remote access or transfers to a safe account; reminding the customer of that is benign.
Write explanation_el in simple Greek and explanation_en in simple English (one sentence each, plain language for the customer)."""

SCHEMA = {
    "type": "object",
    "properties": {
        "scam_likelihood": {"type": "number"},
        "cues": {"type": "array", "items": {"type": "string", "enum": [
            "otp_request", "safe_account", "remote_access", "secrecy", "urgency", "pretext", "bank_claim", "other"]}},
        "explanation_el": {"type": "string"},
        "explanation_en": {"type": "string"},
    },
    "required": ["scam_likelihood", "cues", "explanation_el", "explanation_en"],
    "additionalProperties": False,
}


class Judge:
    """Claude as one more (content) signal. Disabled without ANTHROPIC_API_KEY; errors return None, never raise."""

    def __init__(self, model: str):
        self.model = model
        self.enabled = bool(os.environ.get("ANTHROPIC_API_KEY"))
        self._client = None
        if self.enabled:
            import anthropic
            self._client = anthropic.AsyncAnthropic(timeout=TIMEOUT_S, max_retries=1)

    async def judge(self, transcript_window: str) -> dict | None:
        """Scam likelihood (clamped to [0, 1]), cue labels and a one-line explanation, or None (disabled / error / refusal)."""
        if not self.enabled or not transcript_window.strip():
            return None
        import anthropic
        try:
            r = await self._client.messages.create(
                model=self.model,
                max_tokens=MAX_TOKENS,
                system=SYSTEM,
                output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
                messages=[{"role": "user", "content": "Transcript (last ~30 s; CALLER = the person who phoned, CUSTOMER = bank customer):\n\n" + transcript_window}],
            )
        except anthropic.RateLimitError:
            log.warning("judge rate-limited")
            return None
        except anthropic.APIStatusError as e:
            log.warning("judge API error %s", e.status_code)
            return None
        except anthropic.APIConnectionError:
            log.warning("judge connection error")
            return None
        if r.stop_reason == "refusal":
            return None
        text = next((b.text for b in r.content if b.type == "text"), "")
        try:
            d = json.loads(text)
            d["scam_likelihood"] = max(0.0, min(1.0, float(d.get("scam_likelihood", 0))))
        except (ValueError, TypeError, AttributeError):   # not the JSON object the schema asks for
            log.warning("judge returned an unexpected body")
            return None
        return d
