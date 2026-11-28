# Bank of Cyprus sandbox integration

Lemon talks to the **BoC PSD2/B2B sandbox** (sandbox.bankofcyprus.com) through `app/boc.py`. Every call is real when credentials are set; when BoC refuses a call, that one step falls back to **labelled MOCK** values (shown in amber on the dashboard) instead of failing.

## Modes

| `BOC_MODE` | Behaviour |
|---|---|
| `auto` (default) | real sandbox if the client-credentials token works, otherwise mock |
| `real` | always real |
| `mock` | never calls BoC (no credentials needed) |

`BOC_CACHE_S` (default 1800) caches balance and statement, because the sandbox caps requests per subscription. `BOC_FALLBACK=0` turns the mock fallback off, so a refused call fails visibly.

## Setup

1. Create an app on the sandbox portal and subscribe it to **PSD2-AISP-PISP-Product** (subscriptions, accounts, payments) and **B2B-APIs-Product** (it holds the JWS signing API every payment needs).
2. Set the app's OAuth redirect URI to `<FYLAX_PUBLIC_URL>/boc/callback`.
3. Put `BOC_CLIENT_ID` and `BOC_CLIENT_SECRET` in `.env` (never commit it).
4. Open `/boc/connect` (or **renew** on the dashboard), log in with the sandbox test user from BoC's guide, tick the account, submit, type any OTP, confirm.

The demo persona's sandbox account belongs to the fictional customer "Andreas Michael".

## What is called

Token → subscription consent (create, authorise on BoC's page, patch) → accounts → balance → statement → JWS sign → payment initiate → SCA on BoC's own *Authorize Payment* page → `/execute`.

Verified end to end on 2026-11-27: initiate 201 → BoC *Authorize Payment* → `/execute` 200, completed with BoC's reference. A **T3 hold** creates a real BoC payment and withholds `/execute`, so the money cannot leave until the hold is released. The sandbox statement has no rows, so the customer's history comes from Lemon's synthetic ledger.

Not BoC sandbox: the SME paths (`/jinius/v1/...`, `/b2b/v1/bulk-payments`) shown in the API log are illustrative mocks; the team had no Jinius or B2B sandbox access.

## Sandbox quirks we found (all handled in `app/boc.py`)

- Without a registered redirect URI on the app, `/oauth2/authorize` answers `missing redirect_uri` whatever you send.
- `redirect_uri` must be sent raw (not percent-encoded), and the **parameter order matters**: the consent page rebuilds the query and the gateway checks it against its state, otherwise you get `error=badstate`. Subscriptions: `…&client_id&state&subscriptionid`; payments: `…&client_id&paymentid&state`.
- `GET /v1/subscriptions/{id}` may come back as a list.
- The creditor `bankId` can't be empty (`500 Invalid object syntax`): Lemon sends the BIC for BoC (002) and Hellenic (005) IBANs, otherwise SEPA's `NOTPROVIDED`. `customerSessionId` is mandatory (the call id, or the payment id outside a call).
- The consent pages show an OTP field that is never submitted: type anything.
- **Request cap per subscription**: `GET …/balance` was refused after about 4 calls ("has reached the max number of requests"). Hence the cache, the labelled fallback and the **renew** button.
- Still open: how long an unexecuted `paymentId` stays valid. That decides how long a T3 hold can last before the payment must be re-initiated.
