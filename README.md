# shouts_tests

End-to-end tests for the Gritaria / Shouts platform (Playwright).

| Suite | What it runs against | Command |
|---|---|---|
| Regression (`tests/auth`, `tests/dashboard`, `tests/public`) | a deployed web app (`BASE_URL`, default `http://localhost:8081`) | `npm test` |
| **Core-loop smoke (`tests/e2e-local`)** | the **local stack**: shouts_manager in profile `local` (no AWS) + shouts_web dev server | `npm run test:e2e-local` |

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

Known web issues the test works around are marked `TODO(...)` in the spec and reported as `known-bug`
annotations in the report.
