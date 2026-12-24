# Testing

Green unit tests are necessary, not sufficient (Agent.md §18).

| Layer | Where | Command | Proves |
|---|---|---|---|
| Unit | `src/**/*.test.ts`, `web-explorer/lib/**/*.test.ts` | `npm run verify` (root and `web-explorer`) | branches and pure logic |
| Contract | `tests/` (Anchor) | `anchor test` | on-chain rules |
| Whole product | `e2e-flow/*.spec.ts` | `npm run e2e:flow` | an idea becomes a program in the explorer, and failures are told as failures |
| Panel | `e2e-webview/*.spec.ts` | `npm run e2e:webview` | the panel's page in a real browser |
| Extension host | `src/test-host/` | `npm run test:host` | the extension starts in a real VS Code |
| End-to-end (web) | `web-explorer/e2e/**/*.spec.ts` | `cd web-explorer && npm run e2e` | user journeys in a real browser against the production build |

## The whole product

```bash
npm run e2e:flow
```

It needs Linux or a Mac, Anchor and the Solana tools (README, step 1), `npm ci` in the root and in `web-explorer`, Chromium for
Playwright, and `DATABASE_URL_TEST` (an empty Postgres, see below). Without a screen, run it under `xvfb-run -a`. It takes about
five minutes and downloads VS Code once, or uses `VSCODE_EXECUTABLE_PATH`.

`flow.spec.ts` packages the extension, installs the `.vsix` in an empty VS Code profile and clicks through it: Restricted Mode, a wrong
key, the right key, the idea, the diff, the files, a build that really fails, the fix, three real tests, the review, the deploy and the
registration. Then it compares the program on the network with the built file, byte by byte, opens the production build of the web explorer,
signs in with the same wallet and finds the program in My Programs. Screenshots are in `test-results/flow-screens/`.

`failures.spec.ts` runs the same code against real tools: wrong key, no Anchor, a build that cannot be fixed, a stop at eight points (no
process may be left), a wallet without SOL, a program that is registered already, another wallet, and a network that is down.

**Not real:** the AI. `e2e-flow/support/ai-server.ts` speaks the OpenAI chat format and returns prepared answers. The browser wallet is a small
stand-in with a real key and real signatures. Nothing else is replaced, and your own wallet and CLI settings are never used.

## Web explorer E2E

`npm run e2e` (Playwright) starts, on free ports:

1. **Mock Solana RPC** — `web-explorer/scripts/mock-rpc.mjs`. Serves `getHealth`, `getProgramAccounts` (and a few trivial methods). Accounts are encoded with Anchor's `BorshAccountsCoder` from the real `lib/idl.json`, from the seed in `e2e/fixtures/registry-seed.json`. Control endpoints:
   - `POST /__mode {"mode":"ok|down|corrupt|slow"}` — `down` resets every JSON-RPC connection, `corrupt` adds one account with a valid discriminator and an undecodable body, `no-programs` answers for the registry but not for single programs, `slow` delays responses (`MOCK_RPC_SLOW_MS`, default 2500 ms).
   - `POST /__seed {"entries":[...]}` replaces the seed, and `chain` in an entry says what the network knows about that program; `GET /__stats[?reset=1]` counts served JSON-RPC calls.
2. **The app, as production runs it** — `e2e/support/serve.mjs` runs `next build` then `next start`, and copies server output to `e2e/.logs/server.log`.
3. **Test database** — `DATABASE_URL_TEST` from the environment or `web-explorer/.env.local`. The app under test gets it as its `DATABASE_URL`. Global setup applies the schema (migrations). Every scenario starts with empty tables (`TRUNCATE ... CASCADE`).

The suite **refuses to run** if `DATABASE_URL_TEST` is missing or equal to `DATABASE_URL`. It never falls back to a fake database.

### Prerequisites (once)

```bash
cd web-explorer && npx playwright install chromium
```

A separate, empty Postgres for tests (setup.md §8B). Locally, a throwaway Docker container works:

```bash
docker run -d --name solanapilot-testdb -e POSTGRES_USER=sp_test -e POSTGRES_PASSWORD=sp_test_local -e POSTGRES_DB=solanapilot_test -p 127.0.0.1:55432:5432 postgres:16
```

and in `web-explorer/.env.local` (git-ignored):

```
DATABASE_URL_TEST="postgresql://sp_test:sp_test_local@127.0.0.1:55432/solanapilot_test"
```

### Pages without a network, and pictures

A second copy of the app runs without an RPC, for the pages that have no data at all. `screens.spec.ts` saves every page at 360, 768 and 1440 px in
both themes to `web-explorer/test-results/screens/`.

### Fixtures (`e2e/fixtures.ts`)

| Fixture | What it does |
|---|---|
| `db` | Prisma client on the test DB (tables emptied before each scenario) |
| `mockRpc` | `setMode`, `stats`, `seed`; reset to `ok` + default seed around every scenario |
| `seededRegistry` | the seeded entries (HTML in a name, unicode, a 32-char name, a long description) |
| `fakeWallet` | `window.phantom.solana` with a real ed25519 keypair (tweetnacl inside the page); `connect`, `signMessage`; `corruptNextSignature()`, `rejectNextSignature()` |
| `signedIn` | signs in through the UI with the fake wallet |
| `logGuard` (auto) | fails the scenario on any unexpected `console.error`, page error, failed/4xx/5xx same-origin request, or server error log line; `logGuard.allow(/pattern/)` for expected ones |

Wallets in the seed are derived from fixed seed bytes (`A`=1, `B`=2, `C`=3, `Stranger`=9). Use `test.use({ walletSeedByte: 2 })` to sign in as another wallet.

### Useful commands

```bash
cd web-explorer && npm run e2e                         # full run (builds first)
cd web-explorer && E2E_SKIP_BUILD=1 npm run e2e         # reuse the last .next build
cd web-explorer && npx playwright test e2e/smoke.spec.ts -g "home page"
cd web-explorer && npm run e2e:report                  # open the last HTML report
```

Red-green check of the harness itself: `E2E_DISABLE_MOCK_RPC=1 npm run e2e` must exit non-zero.

Lint note: `e2e/.eslintrc.json` turns off `no-empty-pattern` for E2E files only, because Playwright requires fixtures without dependencies to be written as `async ({}, use) => ...` (it reads the destructuring pattern).

### Offline build

Fonts are local (`next/font/local`), so `next build` needs no network. Check it with the network
disabled (any of: unplug / airplane mode / a firewall rule for node), then:

```bash
cd web-explorer && npx next build
```

The E2E scenario "build is offline-safe: no Google Fonts anywhere in the build output" fails if any
`.next` file references `fonts.googleapis.com` or `fonts.gstatic.com`.

## Panel in a browser (root)

```bash
npm run e2e:webview
```

`e2e-webview/` shows the real page (`src/chat/html.ts`, `media/`) in Chromium and replays the extension's messages. `behaviour.spec.ts` covers
first use, a whole run, the keyboard and focus. `answers.spec.ts` covers questions, results, errors and hostile messages. `states.spec.ts` opens every state at
300 and 500 px in light, dark and high contrast, checks it with axe, allows no sideways scrolling, and saves a picture to `test-results/screens/`.
It fails on any blocked resource, page error or console error. `src/chat/panel.test.ts` tests the extension's side of the same messages.

## Extension host smoke test (root)

```bash
npm run test:host
```

Bundles the extension and `src/test-host/suite.ts`, then `@vscode/test-electron` starts a real VS Code
with the extension in development mode (isolated `--user-data-dir` / `--extensions-dir`, other
extensions disabled, settings pre-seeded with `solanaPilot.provider: "mock"`). The suite fails unless:
the extension activates; every command contributed in `package.json` is registered; "Show Logs" and
"Test Connection" (mock) run without throwing; and after `deactivate()` no extra child processes or
sockets remain.

The first run downloads VS Code (~150 MB). To use an installed VS Code instead (e.g. when the download
times out), point at its executable:

```bash
VSCODE_EXECUTABLE_PATH="$LOCALAPPDATA/Programs/Microsoft VS Code/Code.exe" npm run test:host
```

A display is required; on a headless Linux box run it under `xvfb-run -a`.
