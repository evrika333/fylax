// Lemon · the 7 behavioural risk levels and the patterns that put someone on each one.
//
// Loaded as a plain <script> (so the page can stamp it with ?v= and browsers never run a stale
// copy against new code); it publishes window.LemonLevels for lemon.js.
// Pure data: the page (lemon.js) draws the level bar, the behaviour map and "do this now"
// from it. To plug in new research, edit LEVELS / PATTERNS / ACTIONS here; nothing else
// needs to change.
//
// PATTERNS
//   id      unique, lower_snake_case
//   level   1-7 (the level the pattern usually belongs to)
//   src     where it is observed: call · msg · app · device · typing · login · account · payment
//   label   short name on the map; hint = one-line explanation (tooltip / level list)
//   signals live signal codes that switch it on (see below). Patterns WITHOUT signals are
//           placeholders: not wired to a live source yet, but they can be triggered by hand
//           from the level list ("simulate") to show how they would look.
//   unless  switches the pattern off (and forgets it) while one of these signals is present.
//
// Live signal codes: the risk model's codes from config.toml (no_boc_token, cue_otp, mule_list…)
// plus ones lemon.js derives: call_live, call_verified, payment_ok, payment_held, remote_app,
// screen_share, rule_hit.
//
// Privacy note for the device / typing patterns: they are meant to be computed ON THE PHONE
// (gyroscope, proximity sensor, keystroke timing). Only the yes/no pattern code would leave the
// device, never the raw sensor or keystroke data, and never to identify the person.
//
// Your level = the highest level with a pattern seen in this call (level 1 if none), raised to
// at least 6 when the bank holds a payment (T3) and to 7 when it blocks one (T4).

const SOURCES = {
  call: { icon: '☎', name: 'call' },
  msg: { icon: '✉', name: 'messages' },
  app: { icon: '▣', name: 'app use' },
  device: { icon: '◎', name: 'phone sensors' },
  typing: { icon: '⌨', name: 'typing' },
  login: { icon: '↪', name: 'login' },
  account: { icon: '⚙', name: 'account' },
  payment: { icon: '€', name: 'payment' },
};

const LEVELS = [
  { n: 1, id: 'calm', name: 'Calm', el: 'Ηρεμία', color: '#2f9e5c',
    line: 'Nothing unusual. Lemon is watching quietly in the background.' },
  { n: 2, id: 'contact', name: 'Contact', el: 'Επαφή', color: '#7aa83a',
    line: 'Someone reached out unexpectedly.' },
  { n: 3, id: 'impersonation', name: 'Impersonation', el: 'Πλαστοπροσωπία', color: '#b9a200',
    line: 'They are pretending to be the bank or the police.' },
  { n: 4, id: 'pressure', name: 'Pressure', el: 'Πίεση', color: '#e09b00',
    line: 'Rush and secrecy, so you don\'t stop to check.' },
  { n: 5, id: 'access', name: 'Access grab', el: 'Πρόσβαση', color: '#ec7a1f',
    line: 'They want your codes or control of your phone.' },
  { n: 6, id: 'money', name: 'Money move', el: 'Μεταφορά', color: '#de4b2b',
    line: 'Money is about to leave your account.' },
  { n: 7, id: 'loss', name: 'Loss', el: 'Απώλεια', color: '#b71c1c',
    line: 'The money is heading to a scam account. Stop now.' },
];

const PATTERNS = [
  // ---- 1 · Calm: what normal looks like
  { id: 'verified', level: 1, src: 'call', label: 'Bank call verified', hint: 'the bank\'s own registry confirms it is calling', signals: ['call_verified'] },
  { id: 'normal_pay', level: 1, src: 'payment', label: 'Usual payee & amount', hint: 'a saved payee, a normal amount', signals: ['payment_ok'] },
  { id: 'usual_device', level: 1, src: 'login', label: 'Usual phone & place', hint: 'your own device, your usual area' },
  { id: 'usual_rhythm', level: 1, src: 'typing', label: 'Normal typing rhythm', hint: 'typing speed in your usual range' },
  { id: 'usual_hours', level: 1, src: 'app', label: 'Usual time of day', hint: 'banking at the hours you normally do' },
  { id: 'trusted_contact', level: 1, src: 'account', label: 'Trusted contact set', hint: 'someone to check with before big payments' },

  // ---- 2 · Contact
  { id: 'unexpected_call', level: 2, src: 'call', label: 'Unexpected call', hint: 'an inbound call the bank has not confirmed', signals: ['call_live'], unless: ['call_verified'] },
  { id: 'spoofed_id', level: 2, src: 'call', label: 'Spoofed number', hint: 'caller ID can be faked to look like the bank', signals: ['caller_id_risk'] },
  { id: 'sms_link', level: 2, src: 'msg', label: '"Bank" SMS with a link', hint: 'Bank of Cyprus never sends links', signals: ['boc_sms_link'] },
  { id: 'intl_call', level: 2, src: 'call', label: 'Call from abroad', hint: 'international number with a local-sounding story' },
  { id: 'lookalike_email', level: 2, src: 'msg', label: 'Look-alike email', hint: 'sender domain imitates the bank' },
  { id: 'chat_unknown', level: 2, src: 'msg', label: 'Chat from a stranger', hint: 'WhatsApp / Viber "bank support"' },
  { id: 'missed_burst', level: 2, src: 'call', label: 'Burst of missed calls', hint: 'same number, several times in minutes' },
  { id: 'ad_click', level: 2, src: 'app', label: 'Clicked a "bank" ad', hint: 'sponsored search result to a copy site' },

  // ---- 3 · Impersonation
  { id: 'bank_claim', level: 3, src: 'call', label: 'Claims to be the bank', hint: 'the claim is not backed by the bank', signals: ['cue_bank_claim'] },
  { id: 'not_bank', level: 3, src: 'call', label: 'Bank is NOT calling', hint: 'registry: no Bank of Cyprus call to you', signals: ['no_boc_token'] },
  { id: 'pretext', level: 3, src: 'call', label: 'Scam story', hint: 'police, courier, "suspicious transaction"', signals: ['cue_pretext'] },
  { id: 'knows_details', level: 3, src: 'call', label: 'Knows your details', hint: 'name, address, last card digits (from leaks)' },
  { id: 'second_caller', level: 3, src: 'call', label: 'Passed to a "colleague"', hint: '"fraud department" or "police" joins' },
  { id: 'asks_id', level: 3, src: 'call', label: 'Asks to "verify" you', hint: 'ID number, date of birth, card number' },
  { id: 'fake_site', level: 3, src: 'app', label: 'Fake login page', hint: 'looks like the bank, isn\'t the bank' },

  // ---- 4 · Pressure
  { id: 'urgency', level: 4, src: 'call', label: 'Time pressure', hint: '"right now", "in the next 10 minutes"', signals: ['cue_urgency'] },
  { id: 'secrecy', level: 4, src: 'call', label: 'Asks for secrecy', hint: '"don\'t tell anyone, not even the branch"', signals: ['cue_secrecy'] },
  { id: 'script', level: 4, src: 'call', label: 'Known scam script', hint: 'the AI judge recognises the playbook', signals: ['llm_judge'] },
  { id: 'threat', level: 4, src: 'call', label: 'Threats', hint: 'account closure, fines, arrest' },
  { id: 'stay_on_line', level: 4, src: 'call', label: '"Stay on the line"', hint: 'told not to hang up or call anyone' },
  { id: 'long_call', level: 4, src: 'call', label: 'Very long call', hint: '15+ minutes while using the phone' },
  { id: 'app_switching', level: 4, src: 'app', label: 'Rapid app switching', hint: 'jumping between call, SMS and bank app' },
  { id: 'night_contact', level: 4, src: 'call', label: 'Late-night contact', hint: 'calls or messages at unusual hours' },

  // ---- 5 · Access grab
  { id: 'otp', level: 5, src: 'call', label: 'Asks for a code', hint: 'OTP, PIN, SMS code', signals: ['cue_otp'] },
  { id: 'install', level: 5, src: 'call', label: 'Asks to install an app', hint: 'AnyDesk, TeamViewer, screen sharing', signals: ['cue_remote_access'] },
  { id: 'remote_on', level: 5, src: 'device', label: 'Remote control active', hint: 'remote app or screen sharing on the phone', signals: ['remote_access'] },
  { id: 'otp_on_call', level: 5, src: 'msg', label: 'Code arrives mid-call', hint: 'an OTP lands while someone is talking to you' },
  { id: 'accessibility', level: 5, src: 'device', label: 'Accessibility access', hint: 'a new app can read and tap your screen' },
  { id: 'new_device', level: 5, src: 'login', label: 'Login from a new device', hint: 'a phone or PC you have never used' },
  { id: 'sim_swap', level: 5, src: 'device', label: 'SIM just changed', hint: 'your number moved to a new SIM / eSIM' },
  { id: 'pw_reset', level: 5, src: 'account', label: 'Password or PIN reset', hint: 'during or right after a call' },

  // ---- 6 · Money move
  { id: 'app_mid_call', level: 6, src: 'app', label: 'Bank app opened on the call', hint: 'opened while the caller is talking', signals: ['app_opened_mid_call'], unless: ['call_verified'] },
  { id: 'safe_account', level: 6, src: 'call', label: '"Safe account" request', hint: 'there is no such thing', signals: ['cue_safe_account'] },
  { id: 'new_payee', level: 6, src: 'payment', label: 'New payee', hint: 'first payment to this account', signals: ['first_time_payee'] },
  { id: 'name_mismatch', level: 6, src: 'payment', label: 'Name doesn\'t match', hint: 'the name check on the IBAN failed', signals: ['vop_mismatch'] },
  { id: 'big_amount', level: 6, src: 'payment', label: 'Unusual amount or time', hint: 'above your normal, over half the balance, late at night', signals: ['amount_p95', 'balance_50', 'unusual_hour'] },
  { id: 'phone_at_ear', level: 6, src: 'device', label: 'Phone at ear while paying', hint: 'gyro + proximity: someone is talking you through it' },
  { id: 'slow_typing', level: 6, src: 'typing', label: 'Slow, hesitant typing', hint: 'much slower than your normal: being dictated to' },
  { id: 'pasted_iban', level: 6, src: 'typing', label: 'IBAN pasted or dictated', hint: 'not picked from your saved payees' },
  { id: 'limit_raise', level: 6, src: 'account', label: 'Transfer limit raised', hint: 'daily limit increased just now' },
  { id: 'savings_break', level: 6, src: 'account', label: 'Savings broken early', hint: 'deposit moved to the current account' },
  { id: 'new_loan', level: 6, src: 'account', label: 'New loan or overdraft', hint: 'credit taken right before a transfer' },
  { id: 'crypto_payee', level: 6, src: 'payment', label: 'Crypto exchange payee', hint: 'first payment to a crypto platform' },
  { id: 'split_payments', level: 6, src: 'payment', label: 'Split payments', hint: 'several payments just under the limit' },

  // ---- 7 · Loss
  { id: 'mule', level: 7, src: 'payment', label: 'Known scam account', hint: 'payee is on the shared mule list', signals: ['mule_list'] },
  { id: 'stopped', level: 7, src: 'payment', label: 'Payment stopped', hint: 'the bank held or blocked it', signals: ['payment_held'] },
  { id: 'drain', level: 7, src: 'payment', label: 'Account almost emptied', hint: 'over 80% of the balance leaving' },
  { id: 'retry_after_block', level: 7, src: 'payment', label: 'Retry after a block', hint: 'new attempt via another payee or card' },
  { id: 'cash_out', level: 7, src: 'payment', label: 'Large cash withdrawal', hint: 'unusual ATM or branch cash' },
  { id: 'card_handover', level: 7, src: 'call', label: 'Card handed to a "courier"', hint: 'card or cash collected at your door' },
  { id: 'mule_velocity', level: 7, src: 'payment', label: 'Money moved on instantly', hint: 'the receiving account empties within minutes' },
];

// What to do at each level, most important first. `do` = a button that performs the step on
// the demo phone: ask · hangup · callback · freeze · uninstall · stopshare · deletesms
// `when` = only show while that signal is present.
const ACTIONS = {
  1: [
    { t: 'Nothing to do', s: 'Lemon checks calls against the bank\'s own registry, not the caller ID.' },
    { t: 'Remember the two rules', s: 'The bank never asks for a code, and never asks you to move money to keep it safe.' },
  ],
  2: [
    { t: 'Hang up if unsure', s: 'A real bank call can always wait for you to call back.', do: 'hangup', btn: 'hang up', when: 'call_live' },
    { t: 'Ask Lemon if it\'s really the bank', s: 'Caller ID is easy to fake.', do: 'ask', btn: 'ask Lemon' },
    { t: 'Delete the "bank" SMS', s: 'Don\'t tap the link.', do: 'deletesms', btn: 'delete', when: 'boc_sms_link' },
  ],
  3: [
    { t: 'Hang up now', s: 'The bank is not on this call.', do: 'hangup', btn: 'hang up', when: 'call_live' },
    { t: 'Get a call-back in the app', s: 'A real agent calls you back where the caller can\'t be faked.', do: 'callback', btn: 'call-back' },
    { t: 'Confirm nothing', s: 'Not your ID, not your card number, not "just the last digits".' },
  ],
  4: [
    { t: 'End the call', s: 'Urgency is the scam. You lose nothing by hanging up.', do: 'hangup', btn: 'hang up', when: 'call_live' },
    { t: 'Tell someone you trust', s: 'Secrecy is how they keep you alone.' },
  ],
  5: [
    { t: 'Never read out a code', s: 'A code read out = they sign in as you.' },
    { t: 'Remove the remote-access app', s: 'They can see and control your bank app.', do: 'uninstall', btn: 'uninstall', when: 'remote_app' },
    { t: 'Stop sharing your screen', s: 'They can see every code that arrives.', do: 'stopshare', btn: 'stop', when: 'screen_share' },
    { t: 'Hang up', s: '', do: 'hangup', btn: 'hang up', when: 'call_live' },
  ],
  6: [
    { t: 'Stop the payment', s: 'There is no "safe account". Your money is safe where it is.' },
    { t: 'Talk to the real bank first', s: 'An agent calls you back before any money moves.', do: 'callback', btn: 'call-back' },
    { t: 'Hang up', s: '', do: 'hangup', btn: 'hang up', when: 'call_live' },
  ],
  7: [
    { t: 'Freeze your card', s: 'Instant, and you can undo it later.', do: 'freeze', btn: 'freeze' },
    { t: 'Hang up', s: 'Don\'t let them try another way.', do: 'hangup', btn: 'hang up', when: 'call_live' },
    { t: 'Call the bank yourself', s: 'Use the number on the back of your card.' },
    { t: 'Report it', s: 'Cyprus Police: 1460 (or 112).' },
  ],
};

// Scenarios for the "▶ scenarios" player: each step lights one pattern (display only, not
// scored) and shows its line of narration on every open screen. Steps use pattern ids above.
const SCENARIOS = [
  { id: 'safe_account', name: 'Fake bank call → "safe account"', blurb: 'The classic: a spoofed bank number, a scary story, a code, then a transfer.', steps: [
    ['unexpected_call', 'The phone rings. The screen says 22 12 80 00, the bank\'s real number.'],
    ['spoofed_id', 'The number is spoofed: it came in through a foreign gateway.'],
    ['bank_claim', '"Good afternoon, this is Bank of Cyprus security."'],
    ['not_bank', 'Lemon asks the bank\'s registry: no Bank of Cyprus agent is calling you.'],
    ['pretext', '"We blocked a suspicious €1,900 payment from your card."'],
    ['urgency', '"We have to secure your money in the next 10 minutes."'],
    ['otp_on_call', 'A one-time code arrives by SMS while the caller is talking.'],
    ['otp', '"Please read me the code so I can cancel the payment."'],
    ['app_mid_call', 'You open the banking app while still on the call.'],
    ['phone_at_ear', 'Gyro + proximity: the phone is at your ear while you type.'],
    ['safe_account', '"Move your savings to this safe account for now."'],
    ['new_payee', 'A brand-new payee is added.'],
    ['pasted_iban', 'The IBAN is typed digit by digit, as dictated.'],
    ['big_amount', '€4,800: more than half of the balance, far above your normal.'],
    ['mule', 'The IBAN is on the shared mule list.'],
    ['stopped', 'The bank blocks the payment. Lemon offers to freeze the card.'],
  ] },
  { id: 'remote', name: 'Remote-access "tech support"', blurb: 'They get you to install a remote app, then move money themselves.', steps: [
    ['unexpected_call', '"Hello, bank IT department, your online banking was hacked."'],
    ['pretext', '"We need to check your phone for a virus."'],
    ['install', '"Please install AnyDesk so I can help you."'],
    ['accessibility', 'The new app asks for accessibility access: it can read and tap the screen.'],
    ['remote_on', 'Remote control is active. They can see everything.'],
    ['app_switching', 'You jump between the call, SMS and the bank app.'],
    ['app_mid_call', 'The banking app is open, with someone watching.'],
    ['slow_typing', 'Typing is much slower than your normal: you are being guided.'],
    ['new_payee', 'A new payee appears.'],
    ['split_payments', 'Three payments of €990, each just under the limit.'],
    ['retry_after_block', 'After the first block, they try another payee.'],
  ] },
  { id: 'sim_swap', name: 'SIM swap account takeover', blurb: 'No call needed: phishing, a new SIM, then a login from a new device.', steps: [
    ['sms_link', 'An SMS "from BoC" with a link: "verify your account".'],
    ['fake_site', 'The link opens a copy of the bank\'s login page.'],
    ['sim_swap', 'Your number is moved to a new SIM. Your phone loses signal.'],
    ['new_device', 'Someone logs in from a device you have never used.'],
    ['pw_reset', 'The password is reset with a code sent to the new SIM.'],
    ['limit_raise', 'The daily transfer limit is raised to the maximum.'],
    ['new_payee', 'A new payee is added.'],
    ['drain', '92% of the balance is leaving.'],
    ['mule_velocity', 'The receiving account empties within minutes.'],
  ] },
  { id: 'crypto', name: 'Investment / crypto scam', blurb: 'A slow build-up over days: an ad, a friendly "advisor", then everything into crypto.', steps: [
    ['ad_click', 'You click a sponsored ad: "Cyprus bank-backed crypto fund, 15% a month".'],
    ['chat_unknown', 'A friendly "advisor" writes on WhatsApp.'],
    ['secrecy', '"Don\'t tell the bank, they will block your profit."'],
    ['urgency', '"The offer closes tonight."'],
    ['savings_break', 'Your fixed deposit is broken early.'],
    ['new_loan', 'A personal loan is taken the same day.'],
    ['crypto_payee', 'First payment to a crypto exchange.'],
    ['big_amount', '€12,000: far above anything you normally send.'],
    ['retry_after_block', 'Asked to "pay a release fee" to get the profit back.'],
  ] },
  { id: 'courier', name: '"Police" + courier card collection', blurb: 'A fake officer, a fake bank colleague, and a courier at your door.', steps: [
    ['unexpected_call', 'A call: "Cyprus Police, financial crimes unit."'],
    ['pretext', '"Bank staff are stealing from your account."'],
    ['second_caller', 'You are passed to a "bank fraud manager".'],
    ['knows_details', 'They know your name, address and the last digits of your card.'],
    ['secrecy', '"Don\'t tell anyone at the branch, they are under investigation."'],
    ['stay_on_line', '"Stay on the line, don\'t call anyone."'],
    ['threat', '"If you hang up, you may be charged as an accomplice."'],
    ['cash_out', 'You withdraw €3,000 in cash.'],
    ['card_handover', 'A "courier" comes to collect the card and the cash.'],
  ] },
  { id: 'family', name: 'Late-night "family emergency"', blurb: 'A message from an unknown number pretending to be a family member.', steps: [
    ['night_contact', '23:40. A message: "Hi, it\'s me, I dropped my phone, this is my new number."'],
    ['chat_unknown', 'The number is not in your contacts.'],
    ['urgency', '"I need to pay a bill tonight or I lose my flat."'],
    ['secrecy', '"Don\'t tell anyone yet, I\'ll explain tomorrow."'],
    ['new_payee', 'A new payee with someone else\'s name.'],
    ['pasted_iban', 'The IBAN is pasted from the chat.'],
    ['name_mismatch', 'The name check fails: the IBAN belongs to someone else.'],
    ['big_amount', '€2,400 at midnight: unusual amount and time.'],
  ] },
  { id: 'real_bank', name: 'Real bank call (safe)', blurb: 'For contrast: the bank really calls, and everything stays at level 1.', steps: [
    ['verified', 'The bank\'s registry confirms an agent is calling you right now.'],
    ['usual_device', 'Your own phone, at home.'],
    ['usual_rhythm', 'Typing in your normal rhythm: nobody is dictating.'],
    ['usual_hours', 'The time you usually bank.'],
    ['normal_pay', 'You pay the electricity bill to a saved payee. All normal.'],
  ] },
];

window.LemonLevels = { SOURCES, LEVELS, PATTERNS, ACTIONS, SCENARIOS };
