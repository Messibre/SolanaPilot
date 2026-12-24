# SolanaPilot web explorer

The website of the SolanaPilot registry: find programs that people registered from the VS Code extension on Solana devnet.

---

## 1. What it does

- **Registry:** search and sort all registered programs. Names, descriptions and deployment numbers come from the person who registered a program. The site says so.
- **My Programs:** sign in with a Solana wallet and see what it registered. GitHub can be linked to the same account.
- **Network down:** the last good registry is shown with its time, or a message. It never shows examples as if they were real.
- **Checks for the operator:** `/api/health` says that the server runs. `/api/ready` says `ready` or `not_ready` for settings, database and RPC. The reason is in the server log.

How sign-in and accounts are protected: `docs/SECURITY.md`. How it is tested: `docs/TESTING.md`.

---

## 2. Quick Start

```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Run full verification suite (typecheck + lint + unit tests)
npm run verify
```

Open `http://localhost:3000` in your browser.

---

## 3. Environment Variables

Environment variables are validated using strict Zod schemas defined in `lib/env.ts`.

Copy `.env.example` to `web-explorer/.env.local`:

```bash
# Server-only variables (never expose to the browser, never use NEXT_PUBLIC_ prefix)
DATABASE_URL="postgresql://user:password@localhost:5432/solanapilot?sslmode=require"
AUTH_SECRET="your-32-byte-random-auth-secret-string"
AUTH_GITHUB_ID="your-github-oauth-client-id"
AUTH_GITHUB_SECRET="your-github-oauth-client-secret"
AUTH_URL="http://localhost:3000"
SOLANA_RPC_URL="https://api.devnet.solana.com"
NODE_ENV="development"

# Public variables (accessible in browser client bundle)
NEXT_PUBLIC_SOLANA_NETWORK="devnet"
```

> **Security Rule**: Database credentials and Auth secrets must **never** use the `NEXT_PUBLIC_` prefix.

**Create the tables** once per database (migrations live in `prisma/migrations/`):

```bash
npm run db:deploy   # prisma migrate deploy
npm run db:status   # which migrations are applied
```

Without this the app starts but `/api/ready` returns 503.

---

## 4. Scripts & Commands

| Script | Command | Purpose |
|---|---|---|
| `npm run dev` | `next dev` | Start development server on port 3000 |
| `npm run build` | `next build` | Create production build |
| `npm run start` | `next start` | Start production server |
| `npm run verify` | `npm run typecheck && npm run lint && npm run test` | Full verification pipeline |
| `npm run typecheck` | `tsc --noEmit` | Strict TypeScript compilation check |
| `npm run lint` | `eslint .` | Lint rules verification |
| `npm run test` | `vitest run` | Run Vitest unit & integration test suite |
| `npm run db:deploy` | `prisma migrate deploy` | Apply committed migrations to `DATABASE_URL` |
| `npm run db:status` | `prisma migrate status` | Show applied / pending migrations |
| `npm run e2e` | `playwright test` | Production build + mock RPC + test DB + browser scenarios (see `docs/TESTING.md`) |
| `node scripts/smoke.mjs` | `node scripts/smoke.mjs [url]` | Run health, readiness, and negative checks |

---

## 5. Smoke Testing & Operational Runbook

To test a running build or deployment:

```bash
node scripts/smoke.mjs http://localhost:3000
```

The smoke script tests:
1. `GET /api/health` returns `200 OK`
2. `GET /api/ready` reports dependency readiness (HTTP 200 or 503)
3. `GET /api/programs` with a wrong address returns `400`

For production deployment rollback criteria and incident handling, see `docs/release/rollback.md`.
