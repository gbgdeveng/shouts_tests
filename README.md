# shouts_tests

End-to-end tests for the Gritaria / Shouts platform (Playwright).

| Suite | What it runs against | Command |
|---|---|---|
| Regression (`tests/auth`, `tests/dashboard`, `tests/public`) | a deployed web app (`BASE_URL`, default `http://localhost:8081`) | `npm test` |
| **Local-stack E2E (`tests/e2e-local`)** | the **local stack**: shouts_manager in profile `local` (no AWS) + shouts_web dev server | `npm run test:e2e-local` |

## Core-loop smoke on the local stack (SH-E2ELOCAL)

One serial test drives the whole loop: two users register in the web app (email and phone codes are read from the
backend's local outbox), the provider sets up a service area and a tag, the customer posts a shout, matching
recommends it, the customer invites the provider, the provider quotes, the customer accepts in the web app, the
order is completed and confirmed, the customer reviews, and both users' notification rows are checked.

```bash
# sibling checkouts: ../shouts_manager and ../shouts_web
make -C ../shouts_manager local-up      # PostGIS + backend (profile `local`) + web; waits until healthy
npm ci && npx playwright install chromium
npm run test:e2e-local                  # report: playwright-report-local/
make -C ../shouts_manager local-down
```

Ports follow the stack: `SHOUTS_API_PORT` (8080) and `SHOUTS_WEB_PORT` (8081), or `API_URL` / `BASE_URL`.
CI: `.github/workflows/e2e-local.yml` checks out the two sibling repos and needs the `SHOUTS_REPOS_TOKEN`
secret (read access to TheNeedyverse/shouts_manager and shouts_web); without it the job skips with a notice.

## The wider local suite (SH-E2EPLUS)

Beside the core loop, `tests/e2e-local` covers the flows built since, mostly through the API (each run uses fresh
users and a random point in central Brazil, so runs don't see each other's data):

| Spec | What it checks |
|---|---|
| `chat-notifications` | chat both ways (delivered within the web's 5 s poll), unread counts, NEW_MESSAGE rows with `relatedChatId`; PROVIDER_INTERESTED, COMPLETION_REQUESTED, ORDER_COMPLETED, ORDER_DISPUTED/ORDER_DISPUTE_RESOLVED, ORDER_CANCELLED rows and the emails in the outbox, en-US and pt-BR |
| `outreach` | a scraped prospect near a new shout gets the SMS with a token link, the `/p/shouts/{id}?i=` landing shows the invite, signing up with the token and becoming a provider claims it; a signed Twilio STOP suppresses the number and re-ingest skips it |
| `outreach-test-mode` | skipped unless `OUTREACH_TEST_RECIPIENT` is set (see below): every outreach SMS goes to the test phone, the invite prefills that phone, and its opt-out or failed delivery doesn't suppress the prospects |
| `escalation` | an unanswered shout's wave 2 (job run with the clock moved forward) reaches a provider and a prospect only inside the 1.5x radius, once; then the final stage |
| `coverage` | a user in an uncovered (synthetic) city queues coverage; a fake worker claims, ingests and completes it |
| `ai-fallback` | with the local fake AI provider down, tag proposal and enrichment still return keyword tags |
| `enrich-fast` | creating a shout on the web with a normal, a slow and a failing AI: basic questions at once, late answers only offered, one request per text; `ENRICH_OLD_BACKEND=1` for a backend before SH-ENRICHFAST, `ENRICH_SHOTS=<dir>` for screenshots |
| `place` | a typed place becomes a real point (create, edit, quote request, installed apps) or is refused; a gateway without the route; deleting a shout cancels it; `PLACE_SHOTS=<dir>` for screenshots |
| `ai-tagging` | SH-AITAGGING, against the backend's fake Claude API: three scraped businesses bring a trade the catalog lacks, it goes live by itself, a request in Portuguese reaches them by SMS, and it can be retired; with the AI down a prospect waits and is tagged after recovery; the AI never gets a phone or address |
| `authz` | anonymous 401s, no cross-user account edits (IDOR), no accepting your own quote, outsiders can't read a chat or touch an order |
| `account-delete` | SH-ACCTDELETE: delete from web settings (a wrong password shows the inline error and keeps the session); then the old access token, refresh and login are 401, the chat counterpart sees "Deleted user", re-signup with the same email works; `/account/delete` signed out shows the instructions (screenshots in `test-results/account-delete/`) |
| `identity` | SH-IDVERIFY through the API: the CPF check (one answer for every mismatch, five tries, ten per CPF, registry down, incomplete record, CPF in use, old apps), provider and customer sign-up, the public lookups, what a customer sees of a provider before, with and after an order, and the verified marks (also for a CPF checked by the old rule, which it writes with `docker exec` into the stack's database, `SHOUTS_PG_PORT`) |
| `identity-web` | the same in the web app, in pt-BR and en at 1280 and 390 px; `IDENTITY_SHOTS=<dir>` saves the screenshots |
| `identity-signup-share` | skipped unless `CPF_SIGNUP_SHARE_E2E` is set (see below): a used-up sign-up share delays only CPF sign-ups |

They rely on the backend's `local` profile hooks (shouts_manager CLAUDE.md, "Local stack"): the outbox (also for
outreach SMS), the fixed local Twilio token (`LOCAL_TWILIO_AUTH_TOKEN`, `TWILIO_WEBHOOK_BASE_URL` to override), the
job trigger `POST /internal/local/jobs/escalation`, the always-down fake AI and the `00xxxxxx` synthetic-city CEPs.
Run one spec: `npx playwright test -c playwright.local.config.ts outreach`.

### Outreach test mode

The backend must start in test mode, with its Twilio client pointed at the spec's fake Twilio (`FAKE_TWILIO_PORT`,
8099). Run only this spec against it: the others read SMS from the outbox. Use a fake number.

```bash
export OUTREACH_TEST_RECIPIENT=+5511900000000
PROSPECTIVE_OUTREACH_SENDER=twilio TWILIO_API_BASE_URL=http://127.0.0.1:8099 TWILIO_ACCOUNT_SID=ACfake \
  TWILIO_MESSAGING_SERVICE_SID=MGfake SHOUTS_LOCAL_NO_WEB=1 make -C ../shouts_manager local-up
npx playwright test -c playwright.local.config.ts outreach-test-mode
```

### Sign-up share of the CPF checks

The backend must start with a small share; the number counts the last 24 hours, so earlier sign-ups use it up too.
Run only this spec against it: the others sign up providers. `SHOUTS_BACKEND_LOG` is the backend's log file
(default `../shouts_manager/.local/backend.log`).

```bash
CPF_LIMITS_SIGNUP_CALLS=2 SHOUTS_LOCAL_NO_WEB=1 make -C ../shouts_manager local-up
CPF_SIGNUP_SHARE_E2E=2 npx playwright test -c playwright.local.config.ts identity-signup-share
```

Known web issues the tests work around are marked `TODO(...)` in the spec and reported as `known-bug`
annotations in the report.
