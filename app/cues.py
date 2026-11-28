"""Scam-cue detection on (noisy) transcripts: what is being ASKED FOR, never emotion,
stress, voice or who the speaker is.

All text is folded to one Latin "skeleton" so the same rules match Greek (with or
without accents), Greeklish, English and Russian:  κωδικό / κωδικο / kwdiko / kodiko
-> "kodiko". Stems match token prefixes with a small edit-distance allowance, so ASR
errors (Greek WER 25-50%) still hit. A pattern is a set of stem groups that must all
appear within a short token window; a negation just before the match ("never give
the code", "μην δώσετε τον κωδικό") suppresses request-type cues.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

# --- normalisation ------------------------------------------------------------------
_GR_DIGRAPHS = [("ου", "u"), ("ει", "i"), ("οι", "i"), ("υι", "i"), ("αι", "e"), ("μπ", "b"), ("ντ", "d"),
                ("γκ", "g"), ("γγ", "g"), ("τσ", "ts"), ("τζ", "dz"), ("αυ", "av"), ("ευ", "ev")]
_GR = {"α": "a", "β": "v", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "i", "θ": "th", "ι": "i", "κ": "k",
       "λ": "l", "μ": "m", "ν": "n", "ξ": "ks", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "ς": "s", "τ": "t",
       "υ": "i", "φ": "f", "χ": "h", "ψ": "ps", "ω": "o"}
_RU = {"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z", "и": "i",
       "й": "i", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t",
       "у": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sh", "ъ": "", "ы": "i", "ь": "",
       "э": "e", "ю": "iu", "я": "ia"}
# Greeklish spellings folded the same way as the Greek letters above
_LATIN_FOLD = [("ou", "u"), ("ei", "i"), ("oi", "i"), ("ai", "e"), ("mp", "b"), ("nt", "d"), ("gk", "g"),
               ("th", "th"), ("ch", "h"), ("kh", "h"), ("w", "o"), ("y", "i"), ("x", "h"), ("8", "th"),
               ("3", "ks"), ("ck", "k"), ("c", "k"), ("q", "k"), ("ph", "f")]


def strip_accents(s: str) -> str:
    """Remove combining marks (Greek tonos, diaeresis, ...)."""
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def fold_token(tok: str) -> str:
    """One word -> its Latin skeleton (Greek, Russian and Greeklish fold to the same string)."""
    t = strip_accents(tok.lower())
    if any("Ͱ" <= c <= "Ͽ" for c in t):
        for a, b in _GR_DIGRAPHS:
            t = t.replace(a, b)
        t = "".join(_GR.get(c, c) for c in t)
    elif any("Ѐ" <= c <= "ӿ" for c in t):
        t = "".join(_RU.get(c, c) for c in t)
    else:
        for a, b in _LATIN_FOLD:
            t = t.replace(a, b)
    t = re.sub(r"(.)\1+", r"\1", t)  # collapse doubles (λλ, ss, ...)
    return t


_TOKEN_RE = re.compile(r"[\w']+", re.UNICODE)


def tokenize(text: str) -> list[tuple[str, str]]:
    """-> [(original, folded)]"""
    return [(m.group(0), fold_token(m.group(0))) for m in _TOKEN_RE.finditer(text)]


def _lev(a: str, b: str, limit: int) -> int:
    """Levenshtein distance with early exit: any value > limit is returned as limit + 1."""
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        best = cur[0]
        for j, cb in enumerate(b, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb))
            best = min(best, cur[j])
        if best > limit:
            return limit + 1
        prev = cur
    return prev[-1]


def stem_match(tok: str, stem: str) -> float:
    """1.0 exact prefix, 0.8 fuzzy prefix, 0 no match."""
    if tok.startswith(stem):
        return 1.0
    n = len(stem)
    if n < 5 or len(tok) < n - 1:
        return 0.0
    limit = 1 if n < 8 else 2
    for cut in (n - 1, n, n + 1):
        if cut <= len(tok) and _lev(tok[:cut], stem, limit) <= limit:
            return 0.8
    return 0.0


# --- rules ---------------------------------------------------------------------------
# Each cue: list of patterns; each pattern: list of groups; each group: alternative stems
# (written in any script; folded at load). Multi-word stems ("any desk") match adjacent tokens.
REQUEST_VERBS = ["read", "tell", "give", "send", "share", "say", "type", "enter", "confirm", "provide",
                 "διαβασ", "διαβαστ", "πειτε", "πες", "πειτ", "δωστ", "δωσε", "δωσετε", "στειλτ", "στειλε",
                 "υπαγορευσ", "επιβεβαιωσ", "πληκτρολογ", "λετε", "dose", "steile", "diavase", "peite",
                 "продиктуй", "скажит", "назовит", "сообщит", "отправьт", "пришлит", "подтверд", "введит"]
CODE_WORDS = ["code", "otp", "pin", "passcode", "password", "one time", "verification",
              "κωδικ", "οτπ", "πιν", "συνθηματικ", "κωδικο μιας χρησης", "kodik", "kwdik",
              "код", "пароль", "пин", "смс код"]
NEGATIONS = ["never", "not", "don't", "dont", "do not", "δεν", "μην", "ποτε", "ουτε", "den", "min", "pote",
             "не", "никогда", "нельзя"]

CUES = {
    "cue_otp": {
        "patterns": [
            [REQUEST_VERBS, CODE_WORDS],
            [["otp", "οτπ", "one time password", "κωδικο μιας χρησης", "одноразов"]],
            [["code", "κωδικ", "код"], ["sms", "μηνυμα", "message", "text", "смс", "сообщени", "ηρθε", "received", "πηρατε"]],
        ],
        "window": 8, "negatable": True,
    },
    "cue_safe_account": {
        "patterns": [
            [["safe", "secure", "protected", "ασφαλ", "προστατευμεν", "ασφαλισμεν", "safe account",
              "безопасн", "защищ", "резервн"], ["account", "λογαριασμ", "logariasm", "счет", "счёт"]],
            [["transfer", "move", "μεταφερ", "μεταφορ", "στειλτε τα χρηματα", "переве", "перевод"],
             ["protect", "προστατ", "ασφαλ", "safe", "защит", "сохран"]],
        ],
        "window": 7, "negatable": True,
    },
    "cue_remote_access": {
        "patterns": [
            [["anydesk", "any desk", "eni desk", "enidesk", "ani desk", "ενι ντεσκ", "ενιντεσκ", "εννι ντεσκ",
              "teamviewer", "team viewer", "τιμ βιουερ", "τιμβιουερ", "rustdesk", "quicksupport", "quick support",
              "энидеск", "тимвьюер", "teamviewer"]],
            [["install", "download", "κατεβαστ", "εγκαταστησ", "εγκαταστ", "κατεβασ", "katevaste", "установит",
              "скачайт", "скачать"], ["app", "application", "εφαρμογ", "efarmog", "приложени", "программ"]],
            [["share", "κοινη χρηση", "μοιραστ", "демонстрац", "покажит"], ["screen", "οθον", "othon", "экран"]],
        ],
        "window": 6, "negatable": True,
    },
    "cue_secrecy": {
        "patterns": [
            [["don't tell", "dont tell", "do not tell", "μην το πειτε", "μην πειτε", "μη πειτε", "min to peite",
              "никому не говорит", "не говорите никому", "не рассказывайт"]],
            [["secret", "confidential", "μυστικ", "εμπιστευτικ", "конфиденциальн", "секрет", "тайн"]],
            [["tell", "πειτε", "говорит"], ["anyone", "nobody", "κανεναν", "κανενα", "никому", "family", "οικογενει", "семь"]],
        ],
        "window": 6, "negatable": False,
    },
    "cue_urgency": {
        "patterns": [
            [["immediately", "right now", "urgent", "hurry", "asap", "αμεσως", "επειγοντ", "γρηγορα", "αμεσα",
              "amesos", "срочно", "немедленно", "прямо сейчас", "быстрее"]],
        ],
        "window": 4, "negatable": False,
    },
    "cue_pretext": {
        "patterns": [
            [["police", "αστυνομ", "полици", "paypal", "πει παλ", "πειπαλ", "пейпал", "courier", "κουριερ", "courrier",
              "acs", "parcel", "δεμα", "посылк", "курьер", "fine", "προστιμ", "штраф", "γεσυ", "gesy"]],
            [["suspicious", "υποπτ", "подозрительн", "fraud", "απατ", "мошенн"],
             ["transaction", "συναλλαγ", "activity", "κινηση", "операци", "транзакц", "payment", "πληρωμ"]],
        ],
        "window": 5, "negatable": False,
    },
    "cue_bank_claim": {
        "patterns": [
            [["bank", "τραπεζ", "trapez", "банк"], ["cyprus", "κυπρου", "kiprou", "кипр", "security", "ασφαλει",
                                                      "безопасност", "fraud", "department", "τμημα", "отдел"]],
        ],
        "window": 5, "negatable": False,
    },
}


def _fold_phrase(p: str) -> list[str]:
    return [fold_token(t) for t in _TOKEN_RE.findall(p)]


_COMPILED = {
    code: {
        **spec,
        "patterns": [[[_fold_phrase(stem) for stem in group] for group in pat] for pat in spec["patterns"]],
    }
    for code, spec in CUES.items()
}
_NEG = [_fold_phrase(n) for n in NEGATIONS]


def _phrase_at(folded: list[str], i: int, phrase: list[str]) -> float:
    if i + len(phrase) > len(folded):
        return 0.0
    if len(phrase) == 1:
        return stem_match(folded[i], phrase[0])
    # multi-word: every word must match; also try the words glued together ("any desk" ~ "anydesk")
    scores = [stem_match(folded[i + k], w) for k, w in enumerate(phrase)]
    if all(scores):
        return min(scores)
    return stem_match(folded[i], "".join(phrase))


@dataclass
class Hit:
    """One detected cue: signal code, confidence (0.8 fuzzy / 1.0 exact) and the matched token span."""

    code: str
    confidence: float
    evidence: str  # matched words only (RAM; shown on the dashboard, never logged)
    start: int
    end: int


def detect(text: str) -> list[Hit]:
    """All cues in one utterance, the best match per cue (negated request cues are skipped)."""
    toks = tokenize(text)
    if not toks:
        return []
    folded = [f for _, f in toks]
    hits: list[Hit] = []
    for code, spec in _COMPILED.items():
        best: Hit | None = None
        w = spec["window"]
        for pat in spec["patterns"]:
            # positions where each group matches
            pos = []
            for group in pat:
                gp = []
                for i in range(len(folded)):
                    sc = max((_phrase_at(folded, i, ph) for ph in group), default=0.0)
                    if sc:
                        gp.append((i, sc))
                pos.append(gp)
            if not all(pos):
                continue
            # anchor on first group, require others within the window
            for i0, s0 in pos[0]:
                chosen = [(i0, s0)]
                for gp in pos[1:]:
                    near = [(i, s) for i, s in gp if abs(i - i0) <= w]
                    if not near:
                        break
                    chosen.append(max(near, key=lambda x: x[1]))
                else:
                    lo, hi = min(i for i, _ in chosen), max(i for i, _ in chosen)
                    if spec["negatable"] and _negated(folded, lo):
                        continue
                    conf = min(s for _, s in chosen)
                    if best is None or conf > best.confidence:
                        best = Hit(code, conf, " ".join(o for o, _ in toks[lo:hi + 1][:12]), lo, hi)
        if best:
            hits.append(best)
    return hits


NEGATION_WINDOW = 4   # tokens before a match that are searched for a negation


def _negated(folded: list[str], start: int) -> bool:
    """A negation word within NEGATION_WINDOW tokens before `start`."""
    for j in range(max(0, start - NEGATION_WINDOW), start):
        for neg in _NEG:
            if folded[j:j + len(neg)] == neg:
                return True
    return False
