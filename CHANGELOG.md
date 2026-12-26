# Changelog

All notable changes to the SolanaPilot platform are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased] - Only the owner can register a program (2026-12-24)

**Breaking. Not on devnet yet.** How to upgrade and go back: `docs/REGISTRY-UPGRADE.md`.

- The registry program accepts an entry only from the current upgrade authority of a real, upgradeable program. Before, anyone could register any
  address, and it stayed theirs. The same check protects updates and recorded deployments.
- New instruction `reclaim_program_entry`: the upgrade authority takes over an entry that somebody else made.
- Descriptions with control characters or characters that change the text direction are refused.
- The account layout is the same. Old entries stay readable.
- `register_program`, `update_program_info` and `log_deployment` need more accounts. The extension of this version works only with the new program,
  and says so when it meets the old one.
- The extension asks before it takes over an entry, and shows who had it.
- The website says that older entries were not checked, and tells the owner how to take over an entry.

## [Unreleased] - Redesign (2026-12-24)

### Changed
- **Panel.** First use leads through an AI, a key and the tools, each with a working button. A run is one path in the order it happens. Each build and each fix is
  its own entry. Finished steps fold. Before a deploy you see balance, cost and the balance after it.
- **Website.** A home page explains the product with one example from our own tests, and says so. The list moved to `/explorer`, and old search links still work.
- **A page for each program**, with its own title and share image. It keeps apart what the network says and what the person who registered it says, and tells whether
  that person controls the program.
- On a phone, programs are a list without sideways scrolling. The three number boxes are gone. When the network is down you see the last data with its time, or a
  clear message.
- `GOOGLE_SITE_VERIFICATION` adds the Google Search Console tag. A missing `NEXT_PUBLIC_SITE_URL` in production gives a clear warning.
- Removed tests for removed parts: "Rows per page", disabled page buttons, and the browser loading the list itself. New tests cover the parts that replace them.
- Errors in the panel say what changed on disk and on the network, and offer the next action. A deploy that was stopped says that a part may be on the network.
- When a write fails halfway, the panel names exactly the files that were written.
- **Try again** goes on with the written files. The buttons mean the program of the last run when a folder has several.
- **After a test with a new user.** The demo goes on with its program after a stopped run, says that it always builds the same one, and says that it
  cannot change it. **Build a Program** can change a program. A build that fails because of the internet says so and does not ask the AI for a fix.
  The button to start the web app is visible. The web app uses your local network address. Versions that are too old are reported, and so is a
  missing wallet. On a local network the panel gives the command for test SOL and does not offer a registry that is not there. **Check Tools** answers.

### Security
- **Deploy** after failed tests no longer forgets them. It runs the tests again and asks before it goes on.
- The demo's fixed text no longer counts as an AI review of your code.
- A test file can no longer print a made-up "all passed" result. Results come from the test tool's own report and must match its exit code.
- Creating a web app no longer overwrites a file that you changed while the preview was open.
- Share images of programs are drawn once and kept, and new ones are limited. Before, anyone could block the website by asking for them.
- A key of a custom server is removed from its error messages, whatever its format.

## [Unreleased] - The flow is real (2026-12-24)

Proof: `npm run e2e:flow` and `docs/READINESS.md`.

### Now real, was simulated
- **Registering.** The old client returned a made-up signature. The new one sends a transaction, waits for the network and reads the entry
  back before it says "registered". New command: **Register Program**.
- **Tests.** AI-written tests are shown, written and run on a private local network. Before, they were asked for and thrown away.
- **Build.** `anchor build` instead of `cargo check`, up to 30 minutes, with live output and a working stop.
- **Explorer.** Demo programs are gone. When the network is down you see the last good registry with its time, or a clear message.

### Changed
- One run for chat and commands, from the idea to the registry. Tests and review read the current files.
- The panel is in the side bar, so a diff no longer covers the question about it.
- The explorer says **Registered by** instead of Authority, shows descriptions, and says that names, descriptions and numbers come from that person.
  The totals of self-reported deployments and instructions are gone, also from `/api/programs`. New there: `readAt` and `isStale`.
- Limits are those of the registry program: name 50 characters, description 200 bytes, version 20 bytes, 50 instructions.
- Current model names, all in `src/ai/models.ts`. Every setting works, the others are removed.
- Publisher is `messibre`. The old name was not valid, so the extension could not be packaged.

### Removed
- `src/registryClient.ts` and the simulated client in `src/registry/`, with their tests (they checked the simulation). `client.test.ts` replaces them.
- The totals and demo rows of the explorer, with their checks.

## [Unreleased] - Safety (2026-12-24)

What changed, and why, for people who use or run SolanaPilot. Proof and limits: `docs/SECURITY.md`.

### Security, extension
- Deploys can only reach devnet or a local validator. The network must prove it with its genesis hash, and network and
  wallet are passed to every command. Before, `cluster = "mainnet"` in `Anchor.toml` was used for the deploy.
- Each AI provider gets only its own saved key. Before, the Gemini key from the environment was sent to any provider.
- Falling back to another provider is off until you choose it.
- One write function for all files. Links that lead out of the folder and files that run code are refused.
- Every write and fix is shown before it happens, and SolanaPilot asks before it first runs AI-written code.
  The extension does not run in Restricted Mode.
- Only known commands with known arguments run, without your API keys in their environment. Stopping a run also stops the programs it started.
- Serious review findings and failed tests stop the deploy until you decide.

### Security, web explorer
- GitHub is linked only while the person who started it is signed in.
- Wallet signatures count for one purpose, one account and one browser. Forged signatures for special addresses are refused.
- Unlinking a sign-in method ends its sessions. **Everyone is signed out once by this update.**
- `/api/ready` says only `ready` or `not_ready`. Its POST echo is gone.
- One RPC read serves all visitors, also when the RPC is down. The RPC must be devnet.
- Sign-in attempts are limited. The server warns about an unsafe production setup and stops on a guessable `AUTH_SECRET`.
- Next.js 16.5.3 and other updates remove all critical and most other dependency reports.

### Security, GitHub Actions
- **The registry program is upgraded only when you start the workflow by hand.** Before, a push to `main` could do it.
- Actions and tools are pinned and checked. New checks for the extension (Linux and Windows) and the web explorer.

### Removed
- Tests of removed features: the POST echo (`createApiHandler`, 4 tests), `TtlCache` (3 tests, replaced by the shared read) and `getEnv` (1 test).

## [Unreleased] - P-001: chat Agent mode runs the agent pipeline (2026-12-09)

### Changed — Anchor 1.2.2 / SBPF v3 (2026-12-09)
- Devnet only accepts SBPF v3 programs (since slot 528768000), so the registry program, the clients
  and the extension's generation rules move from Anchor 0.31 to Anchor 1.2.2 with Agave 4.1.2.
- The TypeScript client changes from `@coral-xyz/anchor` to `@anchor-lang/core`. Add a root Cargo workspace.
- The extension requires Anchor >= 1.0. Its prompts take versions from `src/core/toolchain.ts`.
  Removed the unused `templates/`.
- CI builds on every branch push, asserts SBPF v3, runs the registry tests on a local validator, and
  upgrades the devnet program from `main` only when the bytes change.
- Web: real icons, Open Graph image, robots.txt, sitemap.xml, llms.txt; per-user pages are noindex.

### Changed
- Extension: an Agent-mode workspace request ("create/generate/fix/update …") now runs the real
  agent pipeline (PLAN → GENERATE → preview → WRITE → BUILD/FIX → TEST → REVIEW) instead of one
  generate-and-write call. The chat's pipeline panel shows each stage, the model-call budget
  (`budgets.maxSteps`, default 25), the `cargo check` output, review findings and a run receipt.
  Files are still written only after the user approves the preview. Deploy is not started by these runs; it stays an explicit "deploy"
  request. Running out of budget ends the run as "budget exhausted".
- Extension: "Cancel run" now aborts the in-flight provider request (gateway and Gemini SDK
  `abortSignal`; fetch-based providers already honoured the signal) and stops the pipeline before
  its next stage; a cancelled request is never retried or sent to a fallback provider.

### Removed
- Extension: the single-shot workspace-update prompt and its JSON parser (`chat/handlers/parser.ts`).

### Known gaps
- The TEST stage validates generated tests but does not write them; the PLAN stage gets the
  request text only (no workspace context), so edits to an existing program are planned as a
  whole program. `cargo check` itself is not interrupted by a cancel (the run stops after it).

---

## [Unreleased] - Phase 8 (2026-11-18 .. 2026-12-09)

Fixes for the external review (`docs/review/external-review-2026-11-18.md`), each proven in a real
browser; per-finding evidence in `docs/READINESS.md`.

### Fixed
- Web: sign-in from the UI (GitHub + Solana wallets) through the real Auth.js endpoints; session guard
  validates the JWT; SIWS domain from `AUTH_URL`; no in-memory nonce fallback; one bounded rate limiter.
- Web: registry decoding from the IDL with per-account errors; chain reads moved to the server;
  My Programs, honest Activity feed, programs on Profile; atomic unlink, 409 on link conflicts,
  GitHub linking to the current user.
- Web: committed Prisma migrations (`db:deploy`), `prisma generate` on install, type-checked builds,
  nonce CSP from one source, local OFL fonts, AA contrast, 44 px touch targets, skip link, "vv" version.
- Extension: five contributed commands were never registered; chat webview CSP violation, Insert
  echo error, invalid provider ids and dead dropdowns; cancel run; error details.
- Explorer IDL copy had a corrupted event discriminator.

### Added
- E2E: `web-explorer` Playwright suite (production build, IDL-encoded mock RPC, real test DB, 63
  scenarios incl. axe), chat webview suite (`npm run e2e:webview`), VS Code host smoke test
  (`npm run test:host`), `check:idl-sync` in root `verify`.

### Known gaps
- Not verified on devnet or with a real GitHub OAuth app; see `BLOCKERS.md`.

---

## [2.0.0] - 2026-11-09

### Changed (Breaking Changes)
- **Extension Namespace**: Standardized all VS Code commands under the `solanaPilot.*` namespace (legacy `solanaCopilot.*` commands retained as deprecated aliases):
  - `solanaPilot.openChat`
  - `solanaPilot.generateProgram`
  - `solanaPilot.deployToDevnet`
  - `solanaPilot.generateFrontend`
  - `solanaPilot.setApiKey`
  - `solanaPilot.selectProviderAndModel`
  - `solanaPilot.testConnection`
  - `solanaPilot.showLogs`
  - `solanaPilot.exportReceipt`
- **Keybindings**: Migrated shortcut chords to prevent OS and editor conflicts:
  - `solanaPilot.openChat`: Changed from `Ctrl+Shift+S` to `Ctrl+Alt+S` (`Cmd+Alt+S` on macOS) to avoid hijacking "Save As".
  - `solanaPilot.generateProgram`: Changed from `Ctrl+Shift+G` to `Ctrl+Alt+G` (`Cmd+Alt+G` on macOS) to avoid hijacking Git Source Control view.
- **Anchor Upgrade**: Upgraded smart contract workspace and clients to **Anchor 0.31.1** and `solana-program 2.2.1`.
- **New Canonical Program ID**: Deployed hardened registry program to Solana Devnet at `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa` (verified in slot `519298165`).
- **Web Explorer Stack**: Migrated explorer to Next.js 16 (App Router) and Auth.js v5 (NextAuth v5 beta 32), replacing legacy custom session handling.
- **Boundary Decoupling**: Extension core logic (`core/`, `security/`, `ai/`, `agent/`) completely purged of `vscode` imports; VS Code APIs restricted strictly to `vscodeAdapters/` and `chat/`.

### Added
- **Multi-Provider AI Gateway**:
  - Native Node.js `fetch` adapters (zero external SDKs) for **Anthropic** (Claude 3.5 Sonnet/Haiku), **OpenAI-Compatible** (OpenAI, OpenRouter, Groq), and **Ollama** (offline local models).
  - Official `@google/genai` SDK integration for **Google Gemini** (Gemini 2.5 Flash/Pro).
  - Scripted `MockProvider` for deterministic offline testing.
- **8-Stage Autonomous Agent Pipeline**:
  - Explicit finite state graph: `PLAN → GENERATE → VALIDATE → WRITE → BUILD → TEST → REVIEW → DEPLOY → REGISTER`.
  - Self-healing compiler loop: feeds `anchor build` diagnostic errors to the model for up to 3 bounded surgical patches.
  - Run budget and token accounting with cycle detection.
  - JSON execution receipts with auditable stage history and token usage.
- **Web Explorer Capabilities**:
  - **Sign-In With Solana (SIWS)**: Cryptographic wallet sign-in with Phantom, Solflare, and Backpack using ed25519 signature checks (`tweetnacl`).
  - **Account Linking**: Dual-identity linking associating GitHub and Solana wallets with a single user account at `/profile`.
  - **Database Persistence**: PostgreSQL schema using Prisma 6.19 (`User`, `Identity`, `WalletNonce` models).
  - **Data Layer Caching**: Server-side devnet RPC caching with query parameter clamping ($1 \le \text{pageSize} \le 50$) and "my programs" filter.
  - **Observability Probes**: `/api/health` (process liveness) and `/api/ready` (deep dependency check).
  - **Integration Smoke Suite**: `scripts/smoke.mjs` verifying 200, 503, 400, and 413 responses.
- **Security Foundations**:
  - `pathGuard`: Workspace sandbox preventing directory traversal and denying access to `.env*`, `.git/`, and `*keypair*.json`.
  - `urlGuard`: SSRF defense blocking private IPs, link-local, and cloud metadata (169.254.169.254).
  - `injectionScreen`: Pre-screen for prompt injection and system override signatures.
  - `devnetGuard`: Verifies `solana config get` points to devnet or localhost before any on-chain transaction.
  - Automated secret hygiene scanner (`npm run check:secrets`).

---

## [1.0.0] - 2026-05-10

### Added
- Initial VS Code extension commands for chat, program generation, and frontend scaffolding.
- AI workflow for Anchor program creation using Gemini API.
- On-chain registry program for program metadata storage on Solana devnet.
- Next.js web explorer for browsing registry entries.
