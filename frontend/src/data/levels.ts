/**
 * Lemon's behaviour model, as data: the 7 threat levels, the 144 behaviour patterns, the "do this now"
 * steps, the prevention ladder, the level-6 voice-check script and the 10 playable scenarios.
 * The UI draws everything from this file; to plug in new research, edit it here.
 *
 * Pattern weights (`w`, log-odds) come from, in order of preference (`wFrom`):
 *   model     the bank risk model's weight for the pattern's live signal (config.toml [signals.*] w)
 *   research  the strength of its research signal (`ref`): strong 1.8 · medium 1.2 · weak 0.7
 *             (level-1 patterns are reassuring: −0.5 × that)
 *   level     a default per level: 1 −0.6 · 2 0.5 · 3 1.0 · 4 0.9 · 5 1.4 · 6 1.3 · 7 2.0
 * `own` = how much a pattern lowers the owner match ("is the person holding the phone the owner?").
 */
import type { Level, Pattern, Source, SourceId, ActionStep, PreventStep, VoiceScript, Scenario } from './types';

/** Where a pattern is observed: icon + name per source. */
export const SOURCES: Record<SourceId, Source> = {
  "call": {
    "icon": "☎",
    "name": "call"
  },
  "msg": {
    "icon": "✉",
    "name": "messages"
  },
  "app": {
    "icon": "▣",
    "name": "app use"
  },
  "device": {
    "icon": "◎",
    "name": "phone sensors"
  },
  "typing": {
    "icon": "⌨",
    "name": "typing"
  },
  "login": {
    "icon": "↪",
    "name": "login"
  },
  "account": {
    "icon": "⚙",
    "name": "account"
  },
  "payment": {
    "icon": "€",
    "name": "payment"
  }
};

/** The 7 threat levels, 1 Calm … 7 Loss: name (+ Greek), colour, one-line meaning. */
export const LEVELS: Level[] = [
  {
    "n": 1,
    "id": "calm",
    "name": "Calm",
    "el": "Ηρεμία",
    "color": "#f5d000",
    "line": "Nothing unusual. Lemon is watching quietly in the background."
  },
  {
    "n": 2,
    "id": "contact",
    "name": "Contact",
    "el": "Επαφή",
    "color": "#f2b705",
    "line": "Someone reached out unexpectedly."
  },
  {
    "n": 3,
    "id": "impersonation",
    "name": "Impersonation",
    "el": "Πλαστοπροσωπία",
    "color": "#ee9f0a",
    "line": "They are pretending to be the bank or the police."
  },
  {
    "n": 4,
    "id": "pressure",
    "name": "Pressure",
    "el": "Πίεση",
    "color": "#e8820f",
    "line": "Rush and secrecy, so you don't stop to check."
  },
  {
    "n": 5,
    "id": "access",
    "name": "Access grab",
    "el": "Πρόσβαση",
    "color": "#ec6a1f",
    "line": "They want your codes or control of your phone."
  },
  {
    "n": 6,
    "id": "money",
    "name": "Money move",
    "el": "Μεταφορά",
    "color": "#e04a2a",
    "line": "Money is about to leave your account."
  },
  {
    "n": 7,
    "id": "loss",
    "name": "Loss",
    "el": "Απώλεια",
    "color": "#c62828",
    "line": "The money is heading to a scam account. Stop now."
  }
];

/** Every behaviour pattern Lemon knows, with its level, weight (`w`) and live signals. */
export const PATTERNS: Pattern[] = [
  {
    "id": "investment_lure",
    "level": 1,
    "src": "app",
    "label": "Read an investment promise",
    "hint": "an article promising a fixed high return (€200 → €350 after the lemon harvest). Alone it's just reading",
    "w": 0.3,
    "wFrom": "level"
  },
  {
    "id": "iban_copied",
    "level": 2,
    "src": "app",
    "label": "Copied an IBAN from an article",
    "hint": "a bank account copied out of a news article: people don't copy IBANs from the news",
    "w": 0.6,
    "wFrom": "level"
  },
  {
    "id": "bank_after_news",
    "level": 3,
    "src": "app",
    "label": "Bank app opened right after the article",
    "hint": "the bank app opened minutes after reading a promise of money",
    "w": 0.7,
    "wFrom": "level"
  },
  {
    "id": "lure_to_payment",
    "level": 4,
    "src": "app",
    "label": "From the article to a new recipient",
    "hint": "a transfer to a new recipient opened soon after reading an investment promise",
    "w": 1.0,
    "wFrom": "level"
  },
  {
    "id": "iban_from_article",
    "level": 5,
    "src": "typing",
    "label": "IBAN taken from the article",
    "hint": "the recipient's IBAN was pasted (or typed) straight from the investment article",
    "w": 1.3,
    "wFrom": "level"
  },
  {
    "id": "hesitates_after_article",
    "level": 6,
    "src": "app",
    "label": "Hesitates on the transfer",
    "hint": "a long pause on a transfer to the article's payee: unsure, half-convinced",
    "w": 1.2,
    "wFrom": "level"
  },
  {
    "id": "rechecks_article",
    "level": 6,
    "src": "app",
    "label": "Goes back to the article mid-transfer",
    "hint": "leaves the half-filled transfer to re-read the promise and the IBAN",
    "w": 1.2,
    "wFrom": "level"
  },
  {
    "id": "ignores_warning",
    "level": 7,
    "src": "payment",
    "label": "Sends anyway after Lemon's warnings",
    "hint": "presses Send on a payment Lemon warned about (tip, question, \"please don't send\"): stopped on behaviour alone",
    "w": 1.2,
    "wFrom": "level",
    "sticky": true
  },
  {
    "id": "confirms_article",
    "level": 6,
    "src": "app",
    "label": "Confirms: the payee is from the article",
    "hint": "asked by Lemon, he confirms the IBAN comes from the article promising returns",
    "w": 1.5,
    "wFrom": "level"
  },
  {
    "id": "verified",
    "level": 1,
    "src": "call",
    "label": "Bank call verified",
    "hint": "the bank's own registry confirms it is calling",
    "signals": [
      "call_verified"
    ],
    "ref": "CALL-04",
    "w": -0.9,
    "wFrom": "research"
  },
  {
    "id": "normal_pay",
    "level": 1,
    "src": "payment",
    "label": "Usual payee & amount",
    "hint": "a saved payee, a normal amount",
    "signals": [
      "payment_ok"
    ],
    "ref": "TXN-01",
    "w": -0.6,
    "wFrom": "research"
  },
  {
    "id": "usual_device",
    "level": 1,
    "src": "login",
    "label": "Usual phone & place",
    "hint": "your own device, your usual area",
    "ref": "DEV-09",
    "w": -0.6,
    "wFrom": "research"
  },
  {
    "id": "usual_rhythm",
    "level": 1,
    "src": "typing",
    "label": "Normal typing rhythm",
    "hint": "typing speed in your usual range",
    "ref": "BEH-01",
    "w": -0.35,
    "wFrom": "research"
  },
  {
    "id": "usual_hours",
    "level": 1,
    "src": "app",
    "label": "Usual time of day",
    "hint": "banking at the hours you normally do",
    "ref": "CTX-01",
    "w": -0.35,
    "wFrom": "research"
  },
  {
    "id": "trusted_contact",
    "level": 1,
    "src": "account",
    "label": "Trusted contact set",
    "hint": "someone to check with before big payments",
    "ref": "CTX-04",
    "w": -0.6,
    "wFrom": "research"
  },
  {
    "id": "protections_on",
    "level": 1,
    "src": "device",
    "label": "Phone protections on",
    "hint": "Play Protect on, recent security patch, genuine store app",
    "ref": "DEV-12",
    "w": -0.35,
    "wFrom": "research"
  },
  {
    "id": "genuine_app",
    "level": 1,
    "src": "device",
    "label": "Genuine bank app",
    "hint": "the app passes Play Integrity / App Attest checks",
    "ref": "DEV-04",
    "w": -0.6,
    "wFrom": "research"
  },
  {
    "id": "number_bound",
    "level": 1,
    "src": "device",
    "label": "Your number, your SIM",
    "hint": "the bank-registered number matches the SIM in this phone",
    "ref": "CALL-10",
    "w": -0.6,
    "wFrom": "research"
  },
  {
    "id": "extra_protection",
    "level": 1,
    "src": "account",
    "label": "Extra protection on",
    "hint": "you chose extra checks for large or new payments (opt-in)",
    "ref": "CTX-04",
    "w": -0.6,
    "wFrom": "research"
  },
  {
    "id": "standard_transfer",
    "level": 1,
    "src": "payment",
    "label": "Standard transfer",
    "hint": "not instant: there is time to recall it",
    "ref": "TXN-11",
    "w": -0.6,
    "wFrom": "research"
  },
  {
    "id": "unexpected_call",
    "level": 2,
    "src": "call",
    "label": "Unexpected call",
    "hint": "an inbound call the bank has not confirmed",
    "signals": [
      "call_live"
    ],
    "unless": [
      "call_verified"
    ],
    "ref": "CALL-01",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "spoofed_id",
    "level": 2,
    "src": "call",
    "label": "Spoofed number",
    "hint": "caller ID can be faked to look like the bank",
    "signals": [
      "caller_id_risk"
    ],
    "ref": "CALL-03",
    "w": 0.8,
    "wFrom": "model"
  },
  {
    "id": "sms_link",
    "level": 2,
    "src": "msg",
    "label": "\"Bank\" SMS with a link",
    "hint": "Bank of Cyprus never sends links",
    "signals": [
      "boc_sms_link"
    ],
    "ref": "CALL-06",
    "w": 1.5,
    "wFrom": "model"
  },
  {
    "id": "intl_call",
    "level": 2,
    "src": "call",
    "label": "Call from abroad",
    "hint": "international number with a local-sounding story",
    "ref": "CALL-03",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "lookalike_email",
    "level": 2,
    "src": "msg",
    "label": "Look-alike email",
    "hint": "sender domain imitates the bank",
    "w": 0.5,
    "wFrom": "level"
  },
  {
    "id": "chat_unknown",
    "level": 2,
    "src": "msg",
    "label": "Chat from a stranger",
    "hint": "WhatsApp / Viber \"bank support\"",
    "ref": "CALL-07",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "missed_burst",
    "level": 2,
    "src": "call",
    "label": "Burst of missed calls",
    "hint": "same number, several times in minutes",
    "w": 0.5,
    "wFrom": "level"
  },
  {
    "id": "ad_click",
    "level": 2,
    "src": "app",
    "label": "Clicked a \"bank\" ad",
    "hint": "sponsored search result to a copy site",
    "w": 0.5,
    "wFrom": "level"
  },
  {
    "id": "old_patch",
    "level": 2,
    "src": "device",
    "label": "Old security patch",
    "hint": "the phone has not had a security update for months",
    "ref": "DEV-02",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "sideloaded_app",
    "level": 2,
    "src": "device",
    "label": "App from outside the store",
    "hint": "an app installed from a link or file, not the Play Store",
    "ref": "DEV-03",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "rooted",
    "level": 2,
    "src": "device",
    "label": "Rooted or jailbroken",
    "hint": "the phone's built-in protections are switched off",
    "ref": "DEV-04",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "no_screen_lock",
    "level": 2,
    "src": "device",
    "label": "No screen lock",
    "hint": "anyone who picks the phone up can open it",
    "ref": "DEV-11",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "dev_options",
    "level": 2,
    "src": "device",
    "label": "USB debugging on",
    "hint": "developer options or debugging are enabled",
    "ref": "DEV-11",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "vpn_proxy",
    "level": 2,
    "src": "login",
    "label": "VPN or proxy on",
    "hint": "the connection hides where the phone really is",
    "ref": "DEV-10",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "roaming",
    "level": 2,
    "src": "login",
    "label": "Roaming abroad",
    "hint": "the phone is on a foreign network",
    "ref": "DEV-10",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "withheld_number",
    "level": 2,
    "src": "call",
    "label": "Withheld number",
    "hint": "the caller hides their number",
    "ref": "CALL-03",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "call_before_login",
    "level": 2,
    "src": "call",
    "label": "Call started before login",
    "hint": "you were already on a call when you opened the bank app",
    "ref": "CALL-02",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "breach_exposure",
    "level": 2,
    "src": "account",
    "label": "Your data was leaked",
    "hint": "your email or number appears in a known data breach (opt-in)",
    "ref": "CTX-09",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "past_victim",
    "level": 2,
    "src": "account",
    "label": "Scammed before",
    "hint": "a confirmed scam in the last 12 months: scammers re-target victims",
    "ref": "CTX-03",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "life_event",
    "level": 2,
    "src": "account",
    "label": "Big life change (you told us)",
    "hint": "bereavement, a move, a new job: you asked for extra care (opt-in)",
    "ref": "CTX-06",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "self_check",
    "level": 2,
    "src": "app",
    "label": "You asked \"is this a scam?\"",
    "hint": "you used Lemon's scam check: something worried you",
    "ref": "CTX-10",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "bank_claim",
    "level": 3,
    "src": "call",
    "label": "Claims to be the bank",
    "hint": "the claim is not backed by the bank",
    "signals": [
      "cue_bank_claim"
    ],
    "ref": "CALL-04",
    "w": 0.3,
    "wFrom": "model"
  },
  {
    "id": "not_bank",
    "level": 3,
    "src": "call",
    "label": "Bank is NOT calling",
    "hint": "registry: no Bank of Cyprus call to you",
    "signals": [
      "no_boc_token"
    ],
    "ref": "CALL-04",
    "w": 1.6,
    "wFrom": "model"
  },
  {
    "id": "pretext",
    "level": 3,
    "src": "call",
    "label": "Scam story",
    "hint": "police, courier, \"suspicious transaction\"",
    "signals": [
      "cue_pretext"
    ],
    "w": 0.4,
    "wFrom": "model"
  },
  {
    "id": "knows_details",
    "level": 3,
    "src": "call",
    "label": "Knows your details",
    "hint": "name, address, last card digits (from leaks)",
    "w": 1,
    "wFrom": "level"
  },
  {
    "id": "second_caller",
    "level": 3,
    "src": "call",
    "label": "Passed to a \"colleague\"",
    "hint": "\"fraud department\" or \"police\" joins",
    "w": 1,
    "wFrom": "level"
  },
  {
    "id": "asks_id",
    "level": 3,
    "src": "call",
    "label": "Asks to \"verify\" you",
    "hint": "ID number, date of birth, card number",
    "w": 1,
    "wFrom": "level"
  },
  {
    "id": "fake_site",
    "level": 3,
    "src": "app",
    "label": "Fake login page",
    "hint": "looks like the bank, isn't the bank",
    "w": 1,
    "wFrom": "level"
  },
  {
    "id": "operator_flag",
    "level": 3,
    "src": "call",
    "label": "Operator flags the call",
    "hint": "the mobile network marks this call as a likely scam",
    "ref": "CALL-05",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "bank_not_calling_check",
    "level": 3,
    "src": "call",
    "label": "You checked: bank isn't calling",
    "hint": "the in-app check says no Bank of Cyprus agent is calling",
    "ref": "CALL-04",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "fake_app",
    "level": 3,
    "src": "device",
    "label": "Copy of the bank app",
    "hint": "a look-alike app with the bank's name, not from the bank",
    "ref": "DEV-04",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "callback_refused",
    "level": 3,
    "src": "call",
    "label": "\"Don't call the bank back\"",
    "hint": "the caller talks you out of hanging up and checking",
    "ref": "CALL-04",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "urgency",
    "level": 4,
    "src": "call",
    "label": "Time pressure",
    "hint": "\"right now\", \"in the next 10 minutes\"",
    "signals": [
      "cue_urgency"
    ],
    "w": 0.5,
    "wFrom": "model"
  },
  {
    "id": "secrecy",
    "level": 4,
    "src": "call",
    "label": "Asks for secrecy",
    "hint": "\"don't tell anyone, not even the branch\"",
    "signals": [
      "cue_secrecy"
    ],
    "w": 0.7,
    "wFrom": "model"
  },
  {
    "id": "script",
    "level": 4,
    "src": "call",
    "label": "Known scam script",
    "hint": "the AI judge recognises the playbook",
    "signals": [
      "llm_judge"
    ],
    "w": 1.5,
    "wFrom": "model"
  },
  {
    "id": "threat",
    "level": 4,
    "src": "call",
    "label": "Threats",
    "hint": "account closure, fines, arrest",
    "w": 0.9,
    "wFrom": "level"
  },
  {
    "id": "stay_on_line",
    "level": 4,
    "src": "call",
    "label": "\"Stay on the line\"",
    "hint": "told not to hang up or call anyone",
    "w": 0.9,
    "wFrom": "level"
  },
  {
    "id": "long_call",
    "level": 4,
    "src": "call",
    "label": "Very long call",
    "hint": "15+ minutes while using the phone",
    "ref": "CALL-02",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "app_switching",
    "level": 4,
    "src": "app",
    "label": "Rapid app switching",
    "hint": "jumping between call, SMS and bank app",
    "ref": "BEH-10",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "night_contact",
    "level": 4,
    "src": "call",
    "label": "Late-night contact",
    "hint": "calls or messages at unusual hours",
    "ref": "CTX-01",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "snatch",
    "level": 4,
    "src": "device",
    "label": "Phone snatched",
    "hint": "accelerometer + gyro: a sudden jolt and spin. Lemon goes into lockdown",
    "own": 60,
    "w": 0.9,
    "wFrom": "level",
    "sticky": true
  },
  {
    "id": "new_place",
    "level": 4,
    "src": "login",
    "label": "Unfamiliar place",
    "hint": "far from your usual places, moving fast",
    "own": 10,
    "ref": "DEV-10",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "long_session",
    "level": 4,
    "src": "app",
    "label": "Very long banking session",
    "hint": "30+ minutes in the app, mostly waiting",
    "ref": "BEH-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "idle_gaps",
    "level": 4,
    "src": "app",
    "label": "Long idle gaps",
    "hint": "the app is open but nothing is touched for minutes",
    "ref": "BEH-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "odd_hour_app",
    "level": 4,
    "src": "app",
    "label": "Banking at an odd hour",
    "hint": "far outside the hours you usually bank",
    "ref": "CTX-01",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "switch_in_payment",
    "level": 4,
    "src": "app",
    "label": "Leaves the payment to check SMS",
    "hint": "switches apps in the middle of a payment, again and again",
    "ref": "BEH-10",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "otp",
    "level": 5,
    "src": "call",
    "label": "Asks for a code",
    "hint": "OTP, PIN, SMS code",
    "signals": [
      "cue_otp"
    ],
    "ref": "CALL-11",
    "w": 1.5,
    "wFrom": "model"
  },
  {
    "id": "install",
    "level": 5,
    "src": "call",
    "label": "Asks to install an app",
    "hint": "AnyDesk, TeamViewer, screen sharing",
    "signals": [
      "cue_remote_access"
    ],
    "ref": "DEV-06",
    "w": 1.5,
    "wFrom": "model"
  },
  {
    "id": "remote_on",
    "level": 5,
    "src": "device",
    "label": "Remote control active",
    "hint": "remote app or screen sharing on the phone",
    "signals": [
      "remote_access"
    ],
    "own": 25,
    "ref": "DEV-06",
    "w": 2,
    "wFrom": "model"
  },
  {
    "id": "otp_on_call",
    "level": 5,
    "src": "msg",
    "label": "Code arrives mid-call",
    "hint": "an OTP lands while someone is talking to you",
    "ref": "CALL-11",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "accessibility",
    "level": 5,
    "src": "device",
    "label": "Accessibility access",
    "hint": "a new app can read and tap your screen",
    "ref": "DEV-05",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "new_device",
    "level": 5,
    "src": "login",
    "label": "Login from a new device",
    "hint": "a phone or PC you have never used",
    "ref": "DEV-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "sim_swap",
    "level": 5,
    "src": "device",
    "label": "SIM just changed",
    "hint": "your number moved to a new SIM / eSIM",
    "ref": "CALL-08",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "pw_reset",
    "level": 5,
    "src": "account",
    "label": "Password or PIN reset",
    "hint": "during or right after a call",
    "ref": "TXN-10",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "grip_unfamiliar",
    "level": 5,
    "src": "device",
    "label": "Held differently",
    "hint": "gyro + touch: grip, tilt and swipes are not yours",
    "own": 25,
    "ref": "BEH-07",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "nav_unfamiliar",
    "level": 5,
    "src": "app",
    "label": "Unfamiliar app use",
    "hint": "straight to transfers and limits; you always check the balance first",
    "own": 15,
    "ref": "BEH-08",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "typing_unfamiliar",
    "level": 5,
    "src": "typing",
    "label": "Typing rhythm not yours",
    "hint": "keystroke timing does not match your profile",
    "own": 30,
    "ref": "BEH-01",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "overlay",
    "level": 5,
    "src": "device",
    "label": "Screen overlay app",
    "hint": "an app can draw over the bank app (fake screens)",
    "ref": "DEV-07",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "malware",
    "level": 5,
    "src": "device",
    "label": "Malware found",
    "hint": "Play Protect reports a harmful app",
    "ref": "DEV-08",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "protect_off",
    "level": 5,
    "src": "device",
    "label": "Play Protect turned off",
    "hint": "phone scanning was switched off recently",
    "ref": "DEV-08",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "install_mid_call",
    "level": 5,
    "src": "device",
    "label": "App installed during the call",
    "hint": "a new app appeared while you were on the phone",
    "ref": "DEV-03",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "screen_recording",
    "level": 5,
    "src": "device",
    "label": "Screen being recorded",
    "hint": "screen capture is on while the bank app is open",
    "ref": "DEV-06",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "emulator",
    "level": 5,
    "src": "device",
    "label": "Bank app in an emulator",
    "hint": "the app is running on a virtual phone, not a real one",
    "ref": "DEV-04",
    "own": 20,
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "modified_app",
    "level": 5,
    "src": "device",
    "label": "Modified bank app",
    "hint": "the bank app has been tampered with or repackaged",
    "ref": "DEV-04",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "reinstall",
    "level": 5,
    "src": "login",
    "label": "Bank app just reinstalled",
    "hint": "reinstalled and re-registered, then straight to payments",
    "ref": "DEV-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "binding_break",
    "level": 5,
    "src": "login",
    "label": "Device binding broken",
    "hint": "the app is no longer tied to your registered phone",
    "ref": "DEV-09",
    "own": 15,
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "foreign_login",
    "level": 5,
    "src": "login",
    "label": "Login from another country",
    "hint": "IP address far from where the phone is",
    "ref": "DEV-10",
    "own": 10,
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "non_human_input",
    "level": 5,
    "src": "app",
    "label": "Taps not from a finger",
    "hint": "mouse-like, perfectly straight or instant input: remote control",
    "ref": "BEH-11",
    "own": 20,
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "hidden_window_touch",
    "level": 5,
    "src": "device",
    "label": "Touches through a hidden window",
    "hint": "input arrives while the screen is covered by another app",
    "ref": "BEH-11",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "swipe_unfamiliar",
    "level": 5,
    "src": "typing",
    "label": "Swipes and taps not yours",
    "hint": "tap and swipe dynamics differ from your history",
    "ref": "BEH-02",
    "own": 15,
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "own_data_unfamiliar",
    "level": 5,
    "src": "typing",
    "label": "Hesitates over own details",
    "hint": "pastes or slowly types your own phone number or address",
    "ref": "BEH-05",
    "own": 15,
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "device_swap",
    "level": 5,
    "src": "device",
    "label": "Number moved to a new phone",
    "hint": "your number was just registered on another handset",
    "ref": "CALL-08",
    "own": 15,
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "call_forwarding",
    "level": 5,
    "src": "device",
    "label": "Call forwarding switched on",
    "hint": "calls to your number go somewhere else: a call-back would reach them",
    "ref": "CALL-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "number_mismatch",
    "level": 5,
    "src": "device",
    "label": "Number not on this SIM",
    "hint": "the bank's number for you is not the one in this phone",
    "ref": "CALL-10",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "otp_elsewhere",
    "level": 5,
    "src": "login",
    "label": "Code used on another device",
    "hint": "the code sent to you was redeemed somewhere else",
    "ref": "CALL-11",
    "own": 10,
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "new_wallet",
    "level": 5,
    "src": "account",
    "label": "Card added to a new wallet",
    "hint": "your card was added to Apple / Google Pay on another phone",
    "ref": "CALL-11",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "new_authenticator",
    "level": 5,
    "src": "account",
    "label": "New authenticator",
    "hint": "a new soft token or device approved for payments",
    "ref": "TXN-10",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "wrong_pin",
    "level": 5,
    "src": "login",
    "label": "Wrong passcode tries",
    "hint": "someone who doesn't know the code tries to unlock the phone after a lockdown",
    "own": 10,
    "w": 1.4,
    "wFrom": "level",
    "sticky": true
  },
  {
    "id": "contact_change",
    "level": 5,
    "src": "account",
    "label": "Email or phone changed",
    "hint": "your contact details were changed just now",
    "ref": "TXN-10",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "app_mid_call",
    "level": 6,
    "src": "app",
    "label": "Bank app opened on the call",
    "hint": "opened while the caller is talking",
    "signals": [
      "app_opened_mid_call"
    ],
    "unless": [
      "call_verified"
    ],
    "ref": "CALL-01",
    "w": 0.6,
    "wFrom": "model"
  },
  {
    "id": "safe_account",
    "level": 6,
    "src": "call",
    "label": "\"Safe account\" request",
    "hint": "there is no such thing",
    "signals": [
      "cue_safe_account"
    ],
    "w": 1.8,
    "wFrom": "model"
  },
  {
    "id": "new_payee",
    "level": 6,
    "src": "payment",
    "label": "New payee",
    "hint": "first payment to this account",
    "signals": [
      "first_time_payee"
    ],
    "ref": "TXN-01",
    "w": 1,
    "wFrom": "model"
  },
  {
    "id": "name_mismatch",
    "level": 6,
    "src": "payment",
    "label": "Name doesn't match",
    "hint": "the name check on the IBAN failed",
    "signals": [
      "vop_mismatch"
    ],
    "ref": "TXN-08",
    "w": 1.4,
    "wFrom": "model"
  },
  {
    "id": "big_amount",
    "level": 6,
    "src": "payment",
    "label": "Unusual amount or time",
    "hint": "above your normal, over half the balance, late at night",
    "signals": [
      "amount_p95",
      "balance_50",
      "unusual_hour"
    ],
    "ref": "TXN-02",
    "w": 1.1,
    "wFrom": "model"
  },
  {
    "id": "phone_at_ear",
    "level": 6,
    "src": "device",
    "label": "Phone at ear while paying",
    "hint": "gyro + proximity: someone is talking you through it",
    "ref": "BEH-06",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "slow_typing",
    "level": 6,
    "src": "typing",
    "label": "Slow, hesitant typing",
    "hint": "much slower than your normal: being dictated to",
    "ref": "BEH-04",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "pasted_iban",
    "level": 6,
    "src": "typing",
    "label": "IBAN pasted or dictated",
    "hint": "not picked from your saved payees",
    "ref": "BEH-05",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "limit_raise",
    "level": 6,
    "src": "account",
    "label": "Transfer limit raised",
    "hint": "daily limit increased just now",
    "ref": "TXN-10",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "savings_break",
    "level": 6,
    "src": "account",
    "label": "Savings broken early",
    "hint": "deposit moved to the current account",
    "ref": "TXN-03",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "new_loan",
    "level": 6,
    "src": "account",
    "label": "New loan or overdraft",
    "hint": "credit taken right before a transfer",
    "w": 1.3,
    "wFrom": "level"
  },
  {
    "id": "crypto_payee",
    "level": 6,
    "src": "payment",
    "label": "Crypto exchange payee",
    "hint": "first payment to a crypto platform",
    "ref": "TXN-05",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "split_payments",
    "level": 6,
    "src": "payment",
    "label": "Split payments",
    "hint": "several payments just under the limit",
    "ref": "TXN-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "idle_on_review",
    "level": 6,
    "src": "app",
    "label": "Frozen on the review screen",
    "hint": "long dead time before Confirm: waiting for instructions",
    "ref": "BEH-03",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "taps_pile_up",
    "level": 6,
    "src": "app",
    "label": "Taps piling up on Confirm",
    "hint": "repeated taps in one spot on the review screen",
    "ref": "BEH-03",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "review_back_forth",
    "level": 6,
    "src": "app",
    "label": "Back and forth on the payment",
    "hint": "review → edit → review, several times",
    "ref": "BEH-03",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "guided_nav",
    "level": 6,
    "src": "app",
    "label": "Guided, step-by-step navigation",
    "hint": "pause, exact tap, pause: someone is telling you where to press",
    "ref": "BEH-08",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "call_just_ended",
    "level": 6,
    "src": "call",
    "label": "Payment right after a long call",
    "hint": "a new-payee payment minutes after a long call ended",
    "ref": "CALL-02",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "foreign_payee",
    "level": 6,
    "src": "payment",
    "label": "First payment abroad",
    "hint": "payee bank in another country, a first for you",
    "ref": "TXN-04",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "emi_payee",
    "level": 6,
    "src": "payment",
    "label": "E-money / neobank payee",
    "hint": "the payee account is at an e-money institution",
    "ref": "TXN-05",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "own_new_account",
    "level": 6,
    "src": "payment",
    "label": "To your \"own\" new account",
    "hint": "a new account in your name at another provider (me-to-me staging)",
    "ref": "TXN-05",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "instant_payment",
    "level": 6,
    "src": "payment",
    "label": "Instant payment",
    "hint": "instant transfer chosen: it cannot be recalled",
    "ref": "TXN-11",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "odd_reference",
    "level": 6,
    "src": "payment",
    "label": "Odd payment reference",
    "hint": "\"safe account\", \"investment\", \"release fee\", \"tax\"",
    "ref": "TXN-13",
    "w": 0.7,
    "wFrom": "research"
  },
  {
    "id": "rising_payments",
    "level": 6,
    "src": "payment",
    "label": "Rising payments to one payee",
    "hint": "each payment bigger than the last",
    "ref": "TXN-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "payment_burst",
    "level": 6,
    "src": "payment",
    "label": "Many payments in minutes",
    "hint": "payment velocity far above your normal",
    "ref": "TXN-09",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "vop_close",
    "level": 6,
    "src": "payment",
    "label": "Name only a close match",
    "hint": "Verification of Payee: close match, not the name you typed",
    "ref": "TXN-08",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "genuine_login_odd_pay",
    "level": 6,
    "src": "payment",
    "label": "Your login, unusual payment",
    "hint": "it is really you, but the payment is not like you: coached scam",
    "ref": "TXN-14",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "purpose_mismatch",
    "level": 6,
    "src": "payment",
    "label": "Purpose doesn't fit",
    "hint": "the reason you gave doesn't match the payee or amount",
    "ref": "BEH-12",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "warning_override",
    "level": 6,
    "src": "app",
    "label": "Pushed past a warning",
    "hint": "continued after a specific Lemon warning",
    "ref": "BEH-12",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "cooloff_skip",
    "level": 6,
    "src": "app",
    "label": "Tries to skip the wait",
    "hint": "asks to cancel the cooling-off delay right away",
    "ref": "BEH-12",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "recovery_payee",
    "level": 6,
    "src": "payment",
    "label": "\"Recovery\" firm payee",
    "hint": "a firm promising to get earlier scam losses back",
    "ref": "CTX-03",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "stranger_credit",
    "level": 6,
    "src": "account",
    "label": "Money from a stranger",
    "hint": "a credit from a sender you have never had",
    "ref": "TXN-12",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "mule",
    "level": 7,
    "src": "payment",
    "label": "Known scam account",
    "hint": "payee is on the shared mule list",
    "signals": [
      "mule_list"
    ],
    "ref": "TXN-06",
    "w": 2.5,
    "wFrom": "model",
    "sticky": true
  },
  {
    "id": "stopped",
    "level": 7,
    "src": "payment",
    "label": "Payment stopped",
    "hint": "the bank held or blocked it",
    "signals": [
      "payment_held"
    ],
    "w": 2,
    "wFrom": "level",
    "sticky": true
  },
  {
    "id": "drain",
    "level": 7,
    "src": "payment",
    "label": "Account almost emptied",
    "hint": "over 80% of the balance leaving",
    "ref": "TXN-03",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "retry_after_block",
    "level": 7,
    "src": "payment",
    "label": "Retry after a block",
    "hint": "new attempt via another payee or card",
    "w": 2,
    "wFrom": "level"
  },
  {
    "id": "cash_out",
    "level": 7,
    "src": "payment",
    "label": "Large cash withdrawal",
    "hint": "unusual ATM or branch cash",
    "w": 2,
    "wFrom": "level"
  },
  {
    "id": "card_handover",
    "level": 7,
    "src": "call",
    "label": "Card handed to a \"courier\"",
    "hint": "card or cash collected at your door",
    "w": 2,
    "wFrom": "level"
  },
  {
    "id": "mule_velocity",
    "level": 7,
    "src": "payment",
    "label": "Money moved on instantly",
    "hint": "the receiving account empties within minutes",
    "ref": "TXN-12",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "payee_network_risk",
    "level": 7,
    "src": "payment",
    "label": "Payee rated high-risk",
    "hint": "the payments network scores the receiving account in the top band",
    "ref": "TXN-07",
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "fake_call_with_payment",
    "level": 7,
    "src": "call",
    "label": "Fake bank call + payment",
    "hint": "the bank confirms it is not calling while money is being sent",
    "ref": "CALL-04",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "remote_while_paying",
    "level": 7,
    "src": "device",
    "label": "Controlled while paying",
    "hint": "screen shared or remote control during a payment on a call",
    "ref": "DEV-06",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "pass_through",
    "level": 7,
    "src": "account",
    "label": "Money in, straight out",
    "hint": "your account is being used to pass money on (mule)",
    "ref": "TXN-12",
    "w": 1.8,
    "wFrom": "research"
  },
  {
    "id": "sim_then_login",
    "level": 7,
    "src": "login",
    "label": "SIM swap, then new device",
    "hint": "a SIM swap followed by a new-device login or code use",
    "ref": "CALL-08",
    "own": 20,
    "w": 1.2,
    "wFrom": "research"
  },
  {
    "id": "two_red_flags",
    "level": 7,
    "src": "payment",
    "label": "Two red flags at once",
    "hint": "two independent level-6 signals in the same session",
    "ref": "TXN-14",
    "w": 1.2,
    "wFrom": "research"
  },
  // ---- the customer's answers at Lemon's decision points (DECISION_TREE in data/logic.ts)
  { "id": "heeds_tip", "level": 4, "src": "app", "label": "Stops after Lemon's tip", "hint": "closes the transfer when Lemon's tip asks him to think first: the suspicion seen so far halves", "w": -0.8, "wFrom": "level", "choice": "safe", "relief": 0.5 },
  { "id": "continues_after_tip", "level": 4, "src": "app", "label": "Carries on after Lemon's tip", "hint": "reads the tip and goes on with the payment to the new payee", "w": 0.3, "wFrom": "level", "choice": "risky" },
  { "id": "hangs_up", "level": 5, "src": "call", "label": "Hangs up on the caller", "hint": "ends the call when Lemon holds the caller or the voice check finds a scam", "w": -1.0, "wFrom": "level", "choice": "safe", "relief": 0.6 },
  { "id": "resumes_call", "level": 5, "src": "call", "label": "Takes the held caller back", "hint": "resumes the call Lemon put on hold", "w": 0.5, "wFrom": "level", "choice": "risky" },
  { "id": "denies_article", "level": 6, "src": "app", "label": "Says the IBAN isn't from the article", "hint": "answers \"no\" although Lemon saw the IBAN come from the article: a sign of coaching or of not wanting to be stopped", "w": 1.3, "wFrom": "level", "choice": "risky" },
  { "id": "cancels_payment", "level": 6, "src": "payment", "label": "Cancels the payment Lemon warned about", "hint": "presses Cancel instead of Send anyway: most of the suspicion clears and the level steps down", "w": -1.2, "wFrom": "level", "choice": "safe", "relief": 0.65 },
  { "id": "voice_ok", "level": 6, "src": "call", "label": "Voice check: sounds like a normal call", "hint": "the answers to Lemon's voice check don't fit a scam", "w": -0.8, "wFrom": "level", "choice": "safe", "relief": 0.5 },
  { "id": "continues_anyway", "level": 7, "src": "call", "label": "Goes on after the voice check found a scam", "hint": "chooses \"continue anyway\" after Lemon's voice check said this is a scam", "w": 1.3, "wFrom": "level", "choice": "risky" },
  { "id": "guardian_ok", "level": 7, "src": "account", "label": "The guardian approved", "hint": "the guardian looked at it and said it's fine: the block lifts", "w": -1.0, "wFrom": "level", "choice": "safe", "relief": 0.75 },
  { "id": "owner_back", "level": 5, "src": "device", "label": "The owner unlocked with the passcode", "hint": "the right passcode on the lockdown screen: it's the owner again", "w": -1.0, "wFrom": "level", "choice": "safe", "relief": 0.9 },
];

/** "Do this now" steps per level (what the customer should do). */
export const ACTIONS: Record<number, ActionStep[]> = {
  "1": [
    {
      "t": "Nothing to do",
      "s": "Lemon checks calls against the bank's own registry, not the caller ID."
    },
    {
      "t": "Remember the two rules",
      "s": "The bank never asks for a code, and never asks you to move money to keep it safe."
    }
  ],
  "2": [
    {
      "t": "Hang up if unsure",
      "s": "A real bank call can always wait for you to call back.",
      "do": "hangup",
      "btn": "hang up",
      "when": "call_live"
    },
    {
      "t": "Ask Lemon if it's really the bank",
      "s": "Caller ID is easy to fake.",
      "do": "ask",
      "btn": "ask Lemon"
    },
    {
      "t": "Delete the \"bank\" SMS",
      "s": "Don't tap the link.",
      "do": "deletesms",
      "btn": "delete",
      "when": "boc_sms_link"
    }
  ],
  "3": [
    {
      "t": "Hang up now",
      "s": "The bank is not on this call.",
      "do": "hangup",
      "btn": "hang up",
      "when": "call_live"
    },
    {
      "t": "Get a call-back in the app",
      "s": "A real agent calls you back where the caller can't be faked.",
      "do": "callback",
      "btn": "call-back"
    },
    {
      "t": "Confirm nothing",
      "s": "Not your ID, not your card number, not \"just the last digits\"."
    }
  ],
  "4": [
    {
      "t": "End the call",
      "s": "Urgency is the scam. You lose nothing by hanging up.",
      "do": "hangup",
      "btn": "hang up",
      "when": "call_live"
    },
    {
      "t": "Tell someone you trust",
      "s": "Secrecy is how they keep you alone."
    }
  ],
  "5": [
    {
      "t": "Never read out a code",
      "s": "A code read out = they sign in as you."
    },
    {
      "t": "Remove the remote-access app",
      "s": "They can see and control your bank app.",
      "do": "uninstall",
      "btn": "uninstall",
      "when": "remote_app"
    },
    {
      "t": "Stop sharing your screen",
      "s": "They can see every code that arrives.",
      "do": "stopshare",
      "btn": "stop",
      "when": "screen_share"
    },
    {
      "t": "Hang up",
      "s": "",
      "do": "hangup",
      "btn": "hang up",
      "when": "call_live"
    }
  ],
  "6": [
    {
      "t": "Stop the payment",
      "s": "There is no \"safe account\". Your money is safe where it is."
    },
    {
      "t": "Talk to the real bank first",
      "s": "An agent calls you back before any money moves.",
      "do": "callback",
      "btn": "call-back"
    },
    {
      "t": "Hang up",
      "s": "",
      "do": "hangup",
      "btn": "hang up",
      "when": "call_live"
    }
  ],
  "7": [
    {
      "t": "Freeze your card",
      "s": "Instant, and you can undo it later.",
      "do": "freeze",
      "btn": "freeze"
    },
    {
      "t": "Hang up",
      "s": "Don't let them try another way.",
      "do": "hangup",
      "btn": "hang up",
      "when": "call_live"
    },
    {
      "t": "Call the bank yourself",
      "s": "Use the number on the back of your card."
    },
    {
      "t": "Report it",
      "s": "Cyprus Police: 1460 (or 112)."
    }
  ]
};

/** The prevention ladder's rungs: what Lemon does on the phone, by level range. */
export const PREVENT: PreventStep[] = [
  {
    "id": "badge",
    "from": 1,
    "to": 3,
    "icon": "●",
    "name": "Watching",
    "s": "small Lemon badge on the phone"
  },
  {
    "id": "warn",
    "from": 4,
    "to": 4,
    "icon": "!",
    "name": "Warning",
    "s": "notification on the phone"
  },
  {
    "id": "hold",
    "from": 5,
    "to": 5,
    "icon": "❚❚",
    "name": "Call on hold",
    "s": "Lemon cuts the caller off"
  },
  {
    "id": "voice",
    "from": 6,
    "to": 6,
    "icon": "∿",
    "name": "AI voice check",
    "s": "Lemon talks to you first"
  },
  {
    "id": "guardian",
    "from": 7,
    "to": 7,
    "icon": "♥",
    "name": "Guardian",
    "s": "your guardian approves or blocks"
  }
];

/**
 * The evidence a level needs before the session reaches it: the summed weight (w) of the patterns
 * seen at that level must pass its threshold. Strong signals pass alone (a known scam account, the
 * bank's registry saying it is NOT calling, a snatch); weak ones must combine, as the research advises.
 */
export const LEVEL_THRESHOLD: Record<number, number> = { 1: 0, 2: 0.5, 3: 0.6, 4: 0.9, 5: 1.2, 6: 1.2, 7: 1.2 };

/** owner match below this = "not the owner": money actions lock and the guardian is asked */
export const OWNER_LOCK = 40;

/** The level-6 voice check: what Lemon says, the yes/no questions, and its replies. */
export const VOICE: VoiceScript = {
  "intro": "Hi {name}, it's Lemon. I've paused the call for a moment, because money is about to leave your account. This takes thirty seconds.",
  "questions": [
    {
      "id": "someone",
      "say": "Is someone on the phone with you right now, telling you what to do?",
      "yes": "who",
      "no": "secret"
    },
    {
      "id": "who",
      "say": "Did they say they are from the bank, or from the police?",
      "yes": "scam",
      "no": "secret"
    },
    {
      "id": "secret",
      "say": "Did anyone ask you to keep this secret, or to hurry?",
      "yes": "scam",
      "no": "payee"
    },
    {
      "id": "payee",
      "say": "Last question. Do you know the person you are paying, and did you add them yourself?",
      "yes": "ok",
      "no": "scam"
    }
  ],
  "scam": "Thank you, {name}. This is a scam. Bank of Cyprus and the police will never ask you to move money, or to keep it secret. I've stopped the payment. Please hang up now. Your money is safe where it is.",
  "ok": "Thank you. That sounds fine. You can carry on, and I'll keep watching.",
  "none": "I didn't hear an answer. To keep you safe, I'm asking {guardian} to check.",
  "answer_s": 14
};

/** The playable scam stories: each step lights one pattern, with a line of narration. */
export const SCENARIOS: Scenario[] = [
  {
    "id": "safe_account",
    "name": "Fake bank call → \"safe account\"",
    "blurb": "The classic: a spoofed bank number, a scary story, a code, then a transfer.",
    "steps": [
      {
        "id": "unexpected_call",
        "note": "The phone rings. The screen says 22 12 80 00, the bank's real number."
      },
      {
        "id": "spoofed_id",
        "note": "The number is spoofed: it came in through a foreign gateway."
      },
      {
        "id": "bank_claim",
        "note": "\"Good afternoon, this is Bank of Cyprus security.\""
      },
      {
        "id": "not_bank",
        "note": "Lemon asks the bank's registry: no Bank of Cyprus agent is calling you."
      },
      {
        "id": "pretext",
        "note": "\"We blocked a suspicious €1,900 payment from your card.\""
      },
      {
        "id": "urgency",
        "note": "\"We have to secure your money in the next 10 minutes.\""
      },
      {
        "id": "otp_on_call",
        "note": "A one-time code arrives by SMS while the caller is talking."
      },
      {
        "id": "otp",
        "note": "\"Please read me the code so I can cancel the payment.\""
      },
      {
        "id": "app_mid_call",
        "note": "You open the banking app while still on the call."
      },
      {
        "id": "phone_at_ear",
        "note": "Gyro + proximity: the phone is at your ear while you type."
      },
      {
        "id": "safe_account",
        "note": "\"Move your savings to this safe account for now.\""
      },
      {
        "id": "new_payee",
        "note": "A brand-new payee is added."
      },
      {
        "id": "pasted_iban",
        "note": "The IBAN is typed digit by digit, as dictated."
      },
      {
        "id": "big_amount",
        "note": "€4,800: more than half of the balance, far above your normal."
      },
      {
        "id": "mule",
        "note": "The IBAN is on the shared mule list."
      },
      {
        "id": "stopped",
        "note": "The bank blocks the payment. Lemon offers to freeze the card."
      }
    ]
  },
  {
    "id": "remote",
    "name": "Remote-access \"tech support\"",
    "blurb": "They get you to install a remote app, then move money themselves.",
    "steps": [
      {
        "id": "unexpected_call",
        "note": "\"Hello, bank IT department, your online banking was hacked.\""
      },
      {
        "id": "pretext",
        "note": "\"We need to check your phone for a virus.\""
      },
      {
        "id": "install",
        "note": "\"Please install AnyDesk so I can help you.\""
      },
      {
        "id": "accessibility",
        "note": "The new app asks for accessibility access: it can read and tap the screen."
      },
      {
        "id": "remote_on",
        "note": "Remote control is active. They can see everything."
      },
      {
        "id": "app_switching",
        "note": "You jump between the call, SMS and the bank app."
      },
      {
        "id": "app_mid_call",
        "note": "The banking app is open, with someone watching."
      },
      {
        "id": "slow_typing",
        "note": "Typing is much slower than your normal: you are being guided."
      },
      {
        "id": "new_payee",
        "note": "A new payee appears."
      },
      {
        "id": "split_payments",
        "note": "Three payments of €990, each just under the limit."
      },
      {
        "id": "retry_after_block",
        "note": "After the first block, they try another payee."
      }
    ]
  },
  {
    "id": "sim_swap",
    "name": "SIM swap account takeover",
    "blurb": "No call needed: phishing, a new SIM, then a login from a new device.",
    "steps": [
      {
        "id": "sms_link",
        "note": "An SMS \"from BoC\" with a link: \"verify your account\"."
      },
      {
        "id": "fake_site",
        "note": "The link opens a copy of the bank's login page."
      },
      {
        "id": "sim_swap",
        "note": "Your number is moved to a new SIM. Your phone loses signal."
      },
      {
        "id": "new_device",
        "note": "Someone logs in from a device you have never used."
      },
      {
        "id": "pw_reset",
        "note": "The password is reset with a code sent to the new SIM."
      },
      {
        "id": "limit_raise",
        "note": "The daily transfer limit is raised to the maximum."
      },
      {
        "id": "new_payee",
        "note": "A new payee is added."
      },
      {
        "id": "drain",
        "note": "92% of the balance is leaving."
      },
      {
        "id": "mule_velocity",
        "note": "The receiving account empties within minutes."
      }
    ]
  },
  {
    "id": "crypto",
    "name": "Investment / crypto scam",
    "blurb": "A slow build-up over days: an ad, a friendly \"advisor\", then everything into crypto.",
    "steps": [
      {
        "id": "ad_click",
        "note": "You click a sponsored ad: \"Cyprus bank-backed crypto fund, 15% a month\"."
      },
      {
        "id": "chat_unknown",
        "note": "A friendly \"advisor\" writes on WhatsApp."
      },
      {
        "id": "secrecy",
        "note": "\"Don't tell the bank, they will block your profit.\""
      },
      {
        "id": "urgency",
        "note": "\"The offer closes tonight.\""
      },
      {
        "id": "savings_break",
        "note": "Your fixed deposit is broken early."
      },
      {
        "id": "new_loan",
        "note": "A personal loan is taken the same day."
      },
      {
        "id": "crypto_payee",
        "note": "First payment to a crypto exchange."
      },
      {
        "id": "big_amount",
        "note": "€12,000: far above anything you normally send."
      },
      {
        "id": "retry_after_block",
        "note": "Asked to \"pay a release fee\" to get the profit back."
      }
    ]
  },
  {
    "id": "courier",
    "name": "\"Police\" + courier card collection",
    "blurb": "A fake officer, a fake bank colleague, and a courier at your door.",
    "steps": [
      {
        "id": "unexpected_call",
        "note": "A call: \"Cyprus Police, financial crimes unit.\""
      },
      {
        "id": "pretext",
        "note": "\"Bank staff are stealing from your account.\""
      },
      {
        "id": "second_caller",
        "note": "You are passed to a \"bank fraud manager\"."
      },
      {
        "id": "knows_details",
        "note": "They know your name, address and the last digits of your card."
      },
      {
        "id": "secrecy",
        "note": "\"Don't tell anyone at the branch, they are under investigation.\""
      },
      {
        "id": "stay_on_line",
        "note": "\"Stay on the line, don't call anyone.\""
      },
      {
        "id": "threat",
        "note": "\"If you hang up, you may be charged as an accomplice.\""
      },
      {
        "id": "cash_out",
        "note": "You withdraw €3,000 in cash."
      },
      {
        "id": "card_handover",
        "note": "A \"courier\" comes to collect the card and the cash."
      }
    ]
  },
  {
    "id": "family",
    "name": "Late-night \"family emergency\"",
    "blurb": "A message from an unknown number pretending to be a family member.",
    "steps": [
      {
        "id": "night_contact",
        "note": "23:40. A message: \"Hi, it's me, I dropped my phone, this is my new number.\""
      },
      {
        "id": "chat_unknown",
        "note": "The number is not in your contacts."
      },
      {
        "id": "urgency",
        "note": "\"I need to pay a bill tonight or I lose my flat.\""
      },
      {
        "id": "secrecy",
        "note": "\"Don't tell anyone yet, I'll explain tomorrow.\""
      },
      {
        "id": "new_payee",
        "note": "A new payee with someone else's name."
      },
      {
        "id": "pasted_iban",
        "note": "The IBAN is pasted from the chat."
      },
      {
        "id": "name_mismatch",
        "note": "The name check fails: the IBAN belongs to someone else."
      },
      {
        "id": "big_amount",
        "note": "€2,400 at midnight: unusual amount and time."
      }
    ]
  },
  {
    "id": "stolen",
    "name": "Stolen, unlocked phone",
    "blurb": "No scam call at all: a thief grabs the unlocked phone and opens the bank app. Lemon sees it isn't you.",
    "steps": [
      {
        "id": "snatch",
        "note": "15:20, a café. A sudden jolt, then running pace: the phone was grabbed off the table, still unlocked."
      },
      {
        "id": "new_place",
        "note": "The phone moves fast across town, away from your usual places."
      },
      {
        "id": "grip_unfamiliar",
        "note": "Gyro + touch: it is held, tilted and swiped differently from how you do it."
      },
      {
        "id": "nav_unfamiliar",
        "note": "The bank app opens and goes straight to transfers. You always check the balance first."
      },
      {
        "id": "typing_unfamiliar",
        "note": "The keystroke rhythm doesn't match yours at all. Lemon: this is not Andreas."
      },
      {
        "id": "limit_raise",
        "note": "They try to raise the daily transfer limit. Locked by Lemon."
      },
      {
        "id": "new_payee",
        "note": "They add a new payee. Locked by Lemon."
      },
      {
        "id": "drain",
        "note": "€4,500, 93% of the balance, to the new payee. Nothing leaves: payments are locked until the guardian answers."
      }
    ]
  },
  {
    "id": "trojan",
    "name": "Banking trojan (fake app)",
    "blurb": "An SMS link installs a fake app; it takes accessibility control and pays while you watch.",
    "steps": [
      {
        "id": "sms_link",
        "note": "An SMS: \"Your parcel is held, install the tracking app.\""
      },
      {
        "id": "sideloaded_app",
        "note": "The app comes from a link, not the Play Store."
      },
      {
        "id": "accessibility",
        "note": "It asks for accessibility access \"to work properly\"."
      },
      {
        "id": "overlay",
        "note": "It can now draw fake screens over the bank app."
      },
      {
        "id": "protect_off",
        "note": "Play Protect gets switched off."
      },
      {
        "id": "non_human_input",
        "note": "Taps arrive that are not from a finger: perfectly straight, instant."
      },
      {
        "id": "hidden_window_touch",
        "note": "Input arrives while a fake \"updating…\" screen covers the bank app."
      },
      {
        "id": "new_payee",
        "note": "A new payee appears that you never added."
      },
      {
        "id": "instant_payment",
        "note": "An instant payment, so it cannot be recalled."
      },
      {
        "id": "remote_while_paying",
        "note": "The phone is being controlled while money is sent."
      }
    ]
  },
  {
    "id": "mule",
    "name": "Money-mule recruitment",
    "blurb": "A \"job\" that pays you to pass money on: your own account becomes the mule.",
    "steps": [
      {
        "id": "chat_unknown",
        "note": "A job offer in a chat: \"earn €500 a week from home\"."
      },
      {
        "id": "stranger_credit",
        "note": "€3,000 arrives from a sender you have never had."
      },
      {
        "id": "payment_burst",
        "note": "Minutes later, several payments go out."
      },
      {
        "id": "foreign_payee",
        "note": "The first one to a bank abroad."
      },
      {
        "id": "emi_payee",
        "note": "The rest to e-money accounts."
      },
      {
        "id": "pass_through",
        "note": "Money in, straight out: your account is being used as a mule."
      },
      {
        "id": "payee_network_risk",
        "note": "The network scores the receiving accounts as high-risk."
      }
    ]
  },
  {
    "id": "real_bank",
    "name": "Real bank call (safe)",
    "blurb": "For contrast: the bank really calls, and everything stays at level 1.",
    "steps": [
      {
        "id": "verified",
        "note": "The bank's registry confirms an agent is calling you right now."
      },
      {
        "id": "usual_device",
        "note": "Your own phone, at home."
      },
      {
        "id": "usual_rhythm",
        "note": "Typing in your normal rhythm: nobody is dictating."
      },
      {
        "id": "usual_hours",
        "note": "The time you usually bank."
      },
      {
        "id": "normal_pay",
        "note": "You pay the electricity bill to a saved payee. All normal."
      }
    ]
  }
];
