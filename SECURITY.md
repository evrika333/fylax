# Security policy

Lemon is a hackathon prototype (Bank of Cyprus Fintech Hackathon 7.0). It is not a production banking system and must not be connected to real customer accounts.

## Reporting a problem

Please report security issues privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** (a private security advisory). Don't open a public issue for a vulnerability. Include what you found, how to reproduce it, and what it could affect. We aim to reply within a few days.

## What the demo stores

- **No real customer data.** The customer (Andreas Michael), the guardian (Eleni Michael), all accounts, payees, suppliers and invoices are fictional or synthetic.
- **Audio**: never written to disk. A fixed 12 s RAM buffer per speaker, zeroed at the end of each call.
- **Transcripts**: RAM only, dropped at the end of each call. Never sent to the phones, never stored in the browser.
- **On disk** (`data/`, git-ignored): `audit.jsonl` (time, score, tier, reason codes, salted hash of the payee IBAN, outcome), the synthetic `ledger.json`, the hashing `salt` and the `access_key`.
- **Logs**: event types only, never audio or transcript text.
- **Third parties**: with BoC credentials set, payment checks call the Bank of Cyprus **sandbox** (test data only). The optional LLM judge, off unless `ANTHROPIC_API_KEY` is set, sends the last ~30 s of call transcript to Anthropic's API.

## Secrets

Credentials (`BOC_CLIENT_ID`, `BOC_CLIENT_SECRET`, `ANTHROPIC_API_KEY`, `FYLAX_KEY`) live only in `.env`, which is git-ignored. `.env.example` contains placeholders only. Keep `.env` at mode 600.

## Access

With `FYLAX_OPEN=0` every page and API needs the access key once per device (it is then kept in an HttpOnly cookie). The public demo runs with `FYLAX_OPEN=1` so judges can open it without a key: it holds only synthetic data, anyone with the link can use the demo controls, and it runs one shared session at a time.
