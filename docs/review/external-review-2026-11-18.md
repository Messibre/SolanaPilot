# External Review Findings — SolanaPilot `main` (merge of PR #1, commit 7fe4529)

Place this file at `docs/review/external-review-2026-11-18.md`. Phase 8 tasks refer to these IDs.

**Evidence levels:** `V` = reproduced in a real browser (Chromium) against a production build, real Postgres, and a fake Solana RPC. `R` = found by reading code, not reproduced. `U` = not tested.

**Test setup caveats:** Prisma engine download was blocked in the review sandbox, so a driver adapter was used; Google Fonts were patched out of the build; tables were created by hand (see F-06). None of this affects the findings below except where noted.

## Blocking: features that do not work

| ID | Ev. | Finding | Where |
|---|---|---|---|
| F-01 | V | **No way to sign in from the UI.** Header "Sign In" is a link to `/profile`, which redirects signed-out users to `/`. The wallet dialog is mounted only inside `/profile`. `WalletButton` is never used. No GitHub button exists anywhere. Only the raw Auth.js page `/api/auth/signin` works for GitHub; its Solana form is a single-line text input and cannot hold a multi-line SIWS message. | `components/registry/header.tsx`, `app/profile/profile-view.tsx`, `components/auth/wallet-button.tsx` |
| F-02 | V | **Wallet sign-in posts to the wrong endpoint.** Modal posts to `/api/auth/callback/credentials` with no CSRF token; the provider id is `solana`. Result: 302 → `/api/auth/error?error=Configuration` → 500; no session. The correct endpoint (`/api/auth/callback/solana` + `csrfToken`) works: user + identity created, nonce consumed. | `components/auth/wallet-modal.tsx`, `auth.ts` |
| F-03 | V | **Explorer cannot decode real registry data.** Code calls `program.coder.accounts.decode("ProgramEntry", …)`; with `@coral-xyz/anchor` 0.30.1 the account is named `programEntry`, so every decode throws "Account not found". UI then shows demo data. Latent until the first real registration. One bad account also fails the whole list (no per-account try/catch). | `lib/solana.ts` |
| F-04 | V | **Chain reads happen in the browser.** `registry-explorer.tsx` imports `fetchRegistryEntries` directly, so the RPC URL is called from the client and Anchor + web3.js are in the client bundle. `/api/programs` is not used by any page. | `components/registry/registry-explorer.tsx`, `lib/solana.ts`, `app/api/programs/route.ts` |
| F-05 | V | **"My programs" is missing and "Connect Wallet" buttons are dead.** `/programs` and `/activity` render a `<Button>` with no handler. Profile page has no program list. `/activity` claims "Live registration and update events" but shows only the dead button. | `app/programs/page.tsx`, `app/activity/page.tsx`, `app/profile/profile-view.tsx` |
| F-06 | V | **No Prisma migrations committed** (T-063 required them). `setup.md` does not tell the human to create tables. Fresh DB is empty. | `prisma/` |

## Security and robustness

| ID | Ev. | Finding | Where |
|---|---|---|---|
| F-07 | V | **Route guard only checks that a session cookie exists.** `authjs.session-token=junk` renders the full `/profile` page (no data leaked; APIs return 401; page then says "No identities linked yet"). `/profile` is statically prerendered. `?auth_required=true` is set on redirect but no UI shows a notice. | `middleware.ts`, `app/profile/page.tsx` |
| F-08 | R | **SIWS expected domain/URI come from request `Host`/`Origin` headers**, not a configured `AUTH_URL`. The check can be satisfied by whoever controls those headers on self-hosted setups. | `auth.ts`, `app/api/account/link/route.ts` |
| F-09 | R | **Nonce route silently falls back to an in-memory store** on DB error, while verification always uses the DB store, so users get nonces that can never verify. Nonce rows are never purged. Rate limit keys on spoofable `x-forwarded-for`; in-memory maps grow without bound and do not work across serverless instances. Rate limiter is duplicated (route has its own; `lib/http` has another). | `app/api/auth/nonce/route.ts`, `lib/http/index.ts` |
| F-10 | V | **Type checking disabled in builds** (`ignoreBuildErrors: true`; build prints "Skipping validation of types"). CSP is only `frame-ancestors 'none'`. Security headers duplicated in `middleware.ts` and `next.config.mjs`. Next 16 warns `middleware` is deprecated in favor of `proxy`. | `next.config.mjs`, `middleware.ts` |
| F-11 | V/R | `@coral-xyz/anchor ^0.30.1` in explorer vs program on Anchor 0.31. `next/font/google` fetches fonts at build time, so builds fail without internet. | `web-explorer/package.json`, `app/layout.tsx` |
| F-12 | R | **Unlink race:** check-then-delete is not atomic; two concurrent unlinks of a 2-identity account can leave zero identities. Link has the same check-then-create gap (unique violation becomes an unhandled 500). | `lib/accounts/index.ts` |
| F-13 | R | **Linking GitHub to a wallet-first account creates a separate user.** `signIn` callback calls `upsertUserAndIdentity` and ignores any existing session. Only wallet linking is implemented. | `auth.ts` |
| F-14 | V/R | **Client component imports a server module chain:** `wallet-modal.tsx` → `lib/siws` → `lib/db` (Prisma, Node `crypto`, `tweetnacl`). Compiles, but server code is bundled for the browser and breaks if `db.ts` does work at import time. | `components/auth/wallet-modal.tsx`, `lib/siws/index.ts`, `lib/db.ts` |
| F-21 | R | `jwt` callback queries the DB on every session read. | `auth.ts` |
| F-23 | V | **Silent demo-data fallback masks real errors.** Any failure (including F-03) shows fake rows with real-looking Solana Explorer links. Banner exists but cause is not shown. | `components/registry/registry-explorer.tsx` |

## UI / quality

| ID | Ev. | Finding |
|---|---|---|
| F-15 | V | `.skip-link` has no CSS: "Skip to main content" is permanently visible at the top of every page. |
| F-16 | V | Version shows "vv1.0.0" (UI prefixes `v` to a value that already starts with `v`). |
| F-17 | V | 404 page has no `<main>` landmark. |
| F-18 | V | `@vercel/analytics` script returns 404 off Vercel (console errors). |
| F-19 | R | Placeholder `publisher: 'solanapilot-dev'` and hardcoded `https://solanapilot.dev` in site metadata. |
| F-20 | R | `mapError` classifies by substring (`"program"`, `"fetch"`), mislabeling unrelated errors; `PROGRAM_ID` hardcoded in `lib/solana.ts` (should come from IDL/env); `category` hardcoded to `"General"`. |
| F-22 | R | Wallet dialog has no focus trap, no initial focus, no focus return. |

## Verified working (keep it that way)

Theme toggle cycles light/dark/system and persists; search, sort and empty state; unicode names; a program named `<img onerror=…>` renders as text (no XSS); copy button; no horizontal overflow at 1280px; GitHub redirect parameters (PKCE, redirect_uri); SIWS server verification rejects replay, wrong domain, expired message, bad signature, unknown nonce, and a valid sign-in on real Postgres creates 1 user + 1 identity; 8 concurrent uses of one nonce consumed exactly one nonce row.

## Not tested (status `U`)

VS Code extension host and chat webview; mobile layout; RPC down / corrupt / slow states; `/api/health`, `/api/ready`; account link/unlink in the UI; Anchor tests; extension unit tests; devnet end-to-end.
