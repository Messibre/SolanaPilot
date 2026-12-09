# Clean-clone run (T-096)

Fresh `git clone --no-hardlinks` of `feat/refactor` into an empty folder on the C: drive, then every
suite from scratch. Date: 2026-11-22 (root, contract) and 2026-12-09 (web, after the test DB moved to
Neon). Machine: Windows 10, 8 GB RAM, Node 22.17.0.

## Result

| Step | Command | Commit | Result |
|---|---|---|---|
| Clone | `git clone --no-hardlinks` | 9f8536e | ok |
| Root install | `npm ci` | 9f8536e | ok (121 s) |
| Root verify | `npm run verify` | 9f8536e | PASS: 357 tests, secrets OK, ADRs OK, IDL sync OK, boundaries OK |
| Chat webview | `npm run e2e:webview` | 9f8536e | PASS: 16/16 (8 scenarios × dark/light) |
| VS Code host | `npm run test:host` (installed VS Code, isolated profile) | 9f8536e | PASS: 14/14 commands registered, no leaked handles |
| Contract | `anchor test --skip-build` (Localnet validator, main checkout*) | 6c51322 | PASS: 18/18 |
| Web install | `npm ci` (runs `prisma generate`) | 9f8536e | ok |
| Migrations | `npm run db:deploy`, `npm run db:status` on the test DB | 9f8536e / Neon | "All migrations have been successfully applied" / "Database schema is up to date!" |
| Web verify | `npm run verify` | 06aa04d | PASS: 94 tests, tsc, lint |
| Web build | `next build` (E2E build-time env) | 06aa04d | ok, TypeScript validated (127 s) |
| Web E2E | `E2E_SKIP_BUILD=1 npx playwright test` | 92ad8ee | **PASS: 63/63** (8.2 min) |

\* `anchor test` needs the built program binary (`target/deploy/*.so`, git-ignored); on Windows the
build itself fails (GAP-03), so it ran with `--skip-build` in the main checkout.

Web E2E by spec: auth-ui 7, db-ready 2, link-unlink 3, my-programs 5, registry 3, responsive-a11y 10,
screens 3, security-headers 6, server-reads 5, session-guard 3, siws-server 8, smoke 3, ui-polish 5.

Test database: a dedicated, empty Neon Postgres (`DATABASE_URL_TEST`; the human confirmed it may be
wiped). Docker Desktop, used earlier, repeatedly hung on this machine.

## What the clean clone found (all fixed)

| Run | Failure | Cause | Fix |
|---|---|---|---|
| 1 | web `verify` and `next build` failed (TS2339 on `Prisma`) | `npm ci` never generated the Prisma client; working copies only passed because it had been generated earlier | `postinstall: prisma generate` (9f8536e) |
| 1 | 62/63: screens "T-086 sign-in" | test budget: sign-in callback still in flight when the 45 s budget (mostly spent on screenshots) ran out (trace) | budgets 90 s / 240 s (6c51322) |
| 2 | 60 failed, 42P01 | Docker Postgres stopped answering mid-run (P1001) | moved the test DB to Neon |
| 3 | concurrent unlink `[200, 500]` | P2028: Prisma transaction could not start within 2 s while the other unlink held the row locks on a remote DB | longer transaction wait, P2028 -> 503 "busy" (06aa04d) |
| 3 | wallet sign-in waited > 10 s | Neon cold start (nonce 5.9 s); app correct | expect timeout 30 s (06aa04d) |
| 4 | 56 failed, 42P01 | `db:deploy` hit Neon waking up (P1001, 5 s connect timeout) right after the schema was wiped | `connect_timeout=30` + deploy retries (92ad8ee) |
| 5 | — | — | 63/63 |

## Not covered by this run

Devnet end-to-end, a real GitHub OAuth round-trip, a real wallet extension, and a build with the network
physically disabled. See `docs/READINESS.md` → "Still unverified" and `BLOCKERS.md`.
