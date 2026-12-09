# STATUS (2026-12-09): Phase 8 complete — every task T-080..T-096 is [x]. Stopped; waiting for the human.

- **Branch** `feat/refactor`, local commits only, nothing pushed.
- **Clean-clone run** (`docs/release/clean-clone-run.md`): root verify 357, chat webview 16/16, VS Code
  host smoke PASS, `anchor test` 18/18 (Localnet), web verify 94, **web E2E 63/63** on a dedicated
  Neon test database.
- **Review findings**: F-01..F-23 all fixed; evidence per finding in `docs/READINESS.md`
  (F-13 and F-21 only partly verified, as stated there).
- **Needs the human** (`BLOCKERS.md`): devnet end-to-end, a real GitHub OAuth app check, an offline
  build with the network off, the mobile-table design choice, proposal P-001 (wire the agent engine
  into the chat pipeline panel).
- **Environment**: Docker Desktop hung repeatedly on this machine; the test DB is now Neon
  (`DATABASE_URL_TEST` in `web-explorer/.env.local`, the `DATABASE_URL` lines there are commented out).
  Builds on G: are slow (~13 min); a clone on C: builds in 2-3 min.
- **Process deviations** (all stated in commit bodies): T-093 ran before T-092 while Docker was down;
  several fixes outside the listed Scope where Done-when required them (e.g. `src/extension.ts` in
  T-094, `app/globals.css` in T-086, `web-explorer/package.json` postinstall in T-096).

---

# SolanaPilot Handoff — Phase 8 snapshot (after T-089)

- **Date (UTC)**: 2026-11-19 02:40
- **Branch**: `feat/refactor` (local commits only, nothing pushed)
- **Phase**: 8 — fix the external review findings and prove each fix in a real browser
- **Last task**: T-089 (link/unlink hardening). Next eligible: **T-090** (build quality gates and headers)
- **Open blockers**: none in Phase 8 (see `BLOCKERS.md` for older items)
- **Status of Phase 8**: T-080…T-089 `[x]`; T-090…T-096 `[ ]`

## Verification at this snapshot

| Suite | Command | Result |
|---|---|---|
| Extension | `npm run verify` (root) | PASS, 354 tests, secrets OK |
| Web unit | `cd web-explorer && npm run verify` | PASS, 90 tests |
| Web E2E | `cd web-explorer && npm run e2e` (clean `.next`) | PASS, 41 scenarios |

The earlier "100% complete" summary (Phase 0–7, 2026-11-09) was based on unit tests and fakes; the
external review (`docs/review/external-review-2026-11-18.md`) showed sign-in, data decoding and several
buttons did not work. Phase 8 exists to close that gap with browser-level proof.

## What a fresh session must know

**Environment**
- Test DB: local Docker container `solanapilot-testdb` (postgres:16, `127.0.0.1:55432`), created with the
  human's approval. `DATABASE_URL_TEST` lives in git-ignored `web-explorer/.env.local`. Start it with
  `docker start solanapilot-testdb` (Docker Desktop must be running). Never use `DATABASE_URL` in tests.
- `@playwright/test` is pinned `~1.63.0` to reuse the locally installed Chromium build 1243.
- `npm run e2e` builds the production app (~1–3 min) on free ports, starts `scripts/mock-rpc.mjs`, wipes
  and migrates the test DB (`npm run db:deploy`), then runs `e2e/**/*.spec.ts`.
  `E2E_SKIP_BUILD=1` reuses the last build. Screenshots: `e2e/screens.spec.ts` -> `docs/release/screens/`.

**Conventions established in Phase 8**
- Harness: `e2e/fixtures.ts` (`db`, `mockRpc`, `seededRegistry`, `fakeWallet` with `switchTo`,
  `signedIn`, auto `logGuard`). Expected errors must be allowed per scenario with `logGuard.allow(/…/)`.
- Each scenario gets its own `x-forwarded-for` (E2E env sets `TRUST_PROXY=1`) so rate limits don't leak.
- Arrange sessions over the real Auth.js endpoints with `e2e/support/siws.ts` (`signInViaApi`), never by
  forging cookies; user-facing flows are always clicked.
- Server-only modules import `server-only`; Vitest aliases it to `test/stubs/server-only.ts`.
- Registry data: `lib/solana.ts` (server-only, IDL-driven decode, typed `RegistryError`),
  `lib/registry/index.ts` (client-safe helpers), `lib/registry/server.ts` (session-aware queries).
- Auth: `auth.config.ts` (edge-safe, shared) + `auth.ts` (providers, DB) + `proxy.ts` (Next 16).
  SIWS domain/URI come from `AUTH_URL` (`siwsExpectations()`), never from request headers.
- Tailwind tokens: `bg-surface`, `text-text-muted`, … are registered in `app/globals.css` `@theme`.

**Deviations a reviewer should know about** (all stated in commit bodies)
- F-18 (analytics) fix pulled forward from T-091 because the log guard failed every page.
- `app/globals.css` token registration done in T-086 (dialog was transparent); scope expansion.
- `vitest.config.ts` + `test/stubs/` touched in T-083 for `server-only`.
- `docs/TESTING.md` is force-added (root `.gitignore` ignores `TESTING.md`).
- Some red-green checks were done by reasoning only (Host-spoof, concurrency race, ready 503); listed
  in the commit bodies.

**Known visual issues still open** (from screenshots; owned by T-091/T-092)
- "Skip to main content" always visible (F-15); version shows "vv1.2.3" (F-16).
- At 390 px the registry table's right columns are cut off and the fixed bottom nav covers the last row.
- Logo very dark on the dark header.
