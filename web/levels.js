// Lemon · the 7 behavioural risk levels and the patterns that put someone on each one.
//
// This file is pure data: the dashboard (lemon.js) draws the ladder, the mind map and the
// "what to do now" list from it. To plug in new research, edit LEVELS / PATTERNS / ACTIONS
// here; nothing else needs to change.
//
// A pattern is "active" when any of its `signals` is present. Signal sources:
//   - risk-model signal codes from config.toml (no_boc_token, cue_otp, mule_list, …),
//     taken from the live risk update's contributions;
//   - derived signals computed by lemon.js:
//       call_live      an inbound call is ringing or connected
//       call_verified  the BoC call registry confirmed the bank is calling
//       payment_ok     a payment to a saved payee went through without a warning
//       payment_held   a payment was put on hold (T3) or blocked (T4)
//       rule_hit       a deterministic hard rule fired
// `unless` switches a pattern off while one of those signals is present.
//
// Your level = the highest level that has an active pattern (level 1 if none), raised to
// at least level 6 when the bank holds a payment (T3) and to level 7 when it blocks one (T4).

export const LEVELS = [
  { n: 1, id: 'calm', name: 'Calm', el: 'Ηρεμία', color: '#2f9e5c',
    line: 'Nothing unusual. Lemon is watching calls and payments in the background.' },
  { n: 2, id: 'contact', name: 'Contact', el: 'Επαφή', color: '#7aa83a',
    line: 'Someone reached out unexpectedly: a call or a "bank" message.' },
  { n: 3, id: 'impersonation', name: 'Impersonation', el: 'Πλαστοπροσωπία', color: '#b9a200',
    line: 'The caller pretends to be the bank or the police, with a story to match.' },
  { n: 4, id: 'pressure', name: 'Pressure', el: 'Πίεση', color: '#e09b00',
    line: 'Rush and secrecy: the script is trying to stop you from thinking or checking.' },
  { n: 5, id: 'access', name: 'Access grab', el: 'Πρόσβαση', color: '#ec7a1f',
    line: 'They want your codes or control of your phone.' },
  { n: 6, id: 'money', name: 'Money move', el: 'Μεταφορά', color: '#de4b2b',
    line: 'Money is about to leave: a new payee, a "safe account", an unusual amount.' },
  { n: 7, id: 'loss', name: 'Loss', el: 'Απώλεια', color: '#b71c1c',
    line: 'The money is going to a known scam account. Lemon and the bank stop it here.' },
];

export const PATTERNS = [
  // level 1: what safe looks like
  { id: 'verified', level: 1, label: 'Bank call verified', hint: 'the bank\'s own registry says it is calling', signals: ['call_verified'] },
  { id: 'normal_pay', level: 1, label: 'Usual payee & amount', hint: 'payment to a saved payee, nothing odd', signals: ['payment_ok'] },
  // level 2: contact
  { id: 'unexpected_call', level: 2, label: 'Unexpected call', hint: 'an inbound call the bank has not confirmed', signals: ['call_live'], unless: ['call_verified'] },
  { id: 'spoofed_id', level: 2, label: 'Unknown or spoofed number', hint: 'caller ID can be faked', signals: ['caller_id_risk'] },
  { id: 'sms_link', level: 2, label: '"Bank" SMS with a link', hint: 'Bank of Cyprus never sends links', signals: ['boc_sms_link'] },
  // level 3: impersonation
  { id: 'bank_claim', level: 3, label: 'Claims to be the bank', hint: 'claim not backed by the bank', signals: ['cue_bank_claim'] },
  { id: 'not_bank', level: 3, label: 'Bank is NOT calling', hint: 'registry: no Bank of Cyprus call to you', signals: ['no_boc_token'] },
  { id: 'pretext', level: 3, label: 'Scam story', hint: 'police, courier, "suspicious transaction"', signals: ['cue_pretext'] },
  // level 4: pressure
  { id: 'urgency', level: 4, label: 'Time pressure', hint: '"right now", "urgent"', signals: ['cue_urgency'] },
  { id: 'secrecy', level: 4, label: 'Asks for secrecy', hint: '"don\'t tell anyone"', signals: ['cue_secrecy'] },
  { id: 'script', level: 4, label: 'Known scam script', hint: 'the AI judge recognises the playbook', signals: ['llm_judge'] },
  // level 5: access grab
  { id: 'otp', level: 5, label: 'Asks for a code', hint: 'OTP, PIN, SMS code', signals: ['cue_otp'] },
  { id: 'install', level: 5, label: 'Asks to install an app', hint: 'AnyDesk, TeamViewer, screen share', signals: ['cue_remote_access'] },
  { id: 'remote_on', level: 5, label: 'Remote control active', hint: 'remote app or screen sharing on the phone', signals: ['remote_access'] },
  // level 6: money move
  { id: 'app_mid_call', level: 6, label: 'Bank app opened on the call', hint: 'opened while the caller is talking', signals: ['app_opened_mid_call'], unless: ['call_verified'] },
  { id: 'safe_account', level: 6, label: '"Safe account" request', hint: 'there is no such thing', signals: ['cue_safe_account'] },
  { id: 'new_payee', level: 6, label: 'New payee', hint: 'first payment to this account', signals: ['first_time_payee'] },
  { id: 'name_mismatch', level: 6, label: 'Name doesn\'t match', hint: 'name check on the IBAN failed', signals: ['vop_mismatch'] },
  { id: 'big_amount', level: 6, label: 'Unusual amount or time', hint: 'above your normal, over half the balance, late at night', signals: ['amount_p95', 'balance_50', 'unusual_hour'] },
  // level 7: loss
  { id: 'mule', level: 7, label: 'Known scam account', hint: 'payee is on the shared mule list', signals: ['mule_list'] },
  { id: 'stopped', level: 7, label: 'Payment stopped', hint: 'the bank held or blocked it', signals: ['payment_held'] },
];

// What to do at each level. `do` = a button that performs the step on the demo phone:
//   ask (Lemon: is the bank calling?) · hangup · callback · freeze · uninstall · stopshare · deletesms
// `when` = only show while that signal is present.
export const ACTIONS = {
  1: [
    { t: 'Nothing to do. Carry on.', s: 'Lemon checks every call against the bank\'s own registry, not the caller ID.' },
    { t: 'Remember the two rules', s: 'The bank never asks for a code, and never asks you to move money to keep it safe.' },
  ],
  2: [
    { t: 'Don\'t trust the number on the screen', s: 'Caller ID is easy to fake. Ask Lemon instead.', do: 'ask', btn: 'ask Lemon' },
    { t: 'Delete the "bank" SMS, don\'t tap the link', s: 'Real Bank of Cyprus messages never contain links.', do: 'deletesms', btn: 'delete it', when: 'boc_sms_link' },
    { t: 'Unsure? Hang up', s: 'A real bank call can always wait for you to call back.', do: 'hangup', btn: 'hang up', when: 'call_live' },
  ],
  3: [
    { t: 'Hang up now', s: 'The bank is not on this call. Whoever it is, they are not Bank of Cyprus.', do: 'hangup', btn: 'hang up', when: 'call_live' },
    { t: 'Get a call-back inside the app', s: 'A real agent calls you back in the app, where the caller can\'t be faked.', do: 'callback', btn: 'request call-back' },
    { t: 'Don\'t confirm any personal details', s: 'Not your ID, not your card number, not "just the last digits".' },
  ],
  4: [
    { t: 'Slow down', s: 'Urgency is the scam. A real bank gives you time.' },
    { t: 'Tell someone you trust', s: 'Scammers ask for secrecy because one call to family breaks the spell.' },
    { t: 'End the call', s: 'You lose nothing by hanging up.', do: 'hangup', btn: 'hang up', when: 'call_live' },
  ],
  5: [
    { t: 'Never read out a code', s: 'Not even to the bank. A code read out = the scammer signs in as you.' },
    { t: 'Remove the remote-access app', s: 'Whoever is connected can see and control your bank app.', do: 'uninstall', btn: 'uninstall', when: 'remote_app' },
    { t: 'Stop sharing your screen', s: 'They can see every code that arrives.', do: 'stopshare', btn: 'stop sharing', when: 'screen_share' },
    { t: 'Hang up', s: '', do: 'hangup', btn: 'hang up', when: 'call_live' },
  ],
  6: [
    { t: 'There is no "safe account"', s: 'Your money is already safe where it is. Anyone who says otherwise is the thief.' },
    { t: 'Stop the payment', s: 'Cancel it in the bank app, or let the cooling-off run out and answer honestly.' },
    { t: 'Talk to the real bank first', s: 'Lemon can have an agent call you back before any money moves.', do: 'callback', btn: 'request call-back' },
  ],
  7: [
    { t: 'Freeze your card', s: 'Instant, and you can undo it later.', do: 'freeze', btn: 'freeze card' },
    { t: 'Hang up', s: 'Don\'t let them try another way.', do: 'hangup', btn: 'hang up', when: 'call_live' },
    { t: 'Call the bank yourself', s: 'Use the number on the back of your card, from another phone if you can.' },
    { t: 'Report it', s: 'Cyprus Police: 1460 (or 112). The bank also reports the account to the shared mule list.' },
  ],
};
