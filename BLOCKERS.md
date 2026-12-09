# BLOCKERS.md

Active and historical blockers encountered during task execution.

## Format
- **Task ID**: T-0xx
- **Attempt**: Number / Immediate
- **Tried**: What was attempted
- **Error / Ambiguity**: Exact redacted error message or ambiguity
- **Needed from Human**: Clear action or decision requested
- **Affected Tasks**: Later tasks blocked or impacted

---

## Log

### Note: Orphaned changes stashed on Step 0 (2026-11-03)
- **Context**: Prior uncommitted modifications found in `.gitignore` and `web-explorer/.gitignore` (including ignoring `checkup.md`, `taskslist.md`, `setup.md`, and `.vercel`).
- **Action**: Per Step 0 of Protocol, stashed to `orphaned-2026-11-03` to keep clean working tree on `feat/refactor`.

### T-040: Toolchain failure on `anchor build` baseline
- **Task ID**: T-040
- **Attempt**: 1
- **Tried**: Executed `anchor build` on the unchanged `programs/registry` program.
- **Error / Ambiguity**:
  ```
  error: failed to download `toml_datetime v1.1.1+spec-1.1.0`
  Caused by: feature `edition2024` is required
  The package requires the Cargo feature called `edition2024`, but that feature is not stabilized in this version of Cargo (1.75.0 (827d7a4d2 2024-02-16)).
  ```
  Additionally, `anchor-cli` version is currently `0.30.0` (T-041 requires `>= 0.31`).
- **Needed from Human**:
  - Upgrade Anchor CLI to `>= 0.31` using `avm` (`avm use 0.31.0` or newer) per `setup.md`.
  - Upgrade Solana CLI if needed (`agave-install` or `solana-install init 2.0+` supporting Cargo edition2024).
- **Affected Tasks**: T-041, T-042, T-043, T-044, T-045, T-046.

### T-041: Anchor CLI version is below requirement (RESOLVED)
- **Status**: Resolved. Human upgraded `anchor-cli` to 0.31.0 via `avm`. Task T-041 completed.

### T-050: Rule 7 Scope restriction on deleting `src/chatPanel.ts` (RESOLVED)
- **Status**: Resolved. Human added `src/extension.ts` to T-050 Scope in `taskslist.md`.

### T-042: Rule 7 Scope restriction on creating `docs/CONTRACT.md` (RESOLVED)
- **Status**: Resolved. Human authorized adding `docs/CONTRACT.md` to T-042 Scope.

### T-051: Rule 7 Scope restriction on `src/chat/panel.ts` and test files (RESOLVED)
- **Status**: Resolved. Human authorized adding `src/chat/panel.ts`, `src/chat/html.test.ts`, and `src/chat/contrast.test.ts` to T-051 Scope.

### T-045: Devnet airdrop rate-limited / RPC faucet closed (RESOLVED)
- **Status**: Resolved. Human funded wallet with 5 devnet SOL; program successfully deployed to devnet at `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa` in slot 519298165. Deployment record saved in `docs/deployments.md`. Task completed.

### T-054: Rule 7 Scope restriction on `src/core/` for version parsing/decision logic (RESOLVED)
- **Status**: Resolved. Human authorized expanding T-054 Scope to include `src/core/prereqs.ts` and `src/core/prereqs.test.ts`.

## Phase 8 — open items after T-096 (2026-11-22)

Nothing blocks the Phase 8 tasks (all [x]); these remain unverified or deliberately deferred and need
the human:

- **Devnet end-to-end not run.** No program was registered on devnet and viewed in the explorer during
  Phase 8 (all chain data came from the mock RPC with IDL-encoded accounts). Needs a funded devnet
  wallet and the human's go-ahead to send devnet transactions.
- **Real GitHub OAuth not run.** The authorize redirect (client_id, redirect_uri, PKCE) is asserted; the
  round-trip and GitHub *linking* were tested with a fake GitHub profile only. Needs a GitHub OAuth app.
- **Offline build with the network unplugged not run**; only the build output was checked for Google
  Fonts URLs.
- **P-001 (taskslist proposals):** done (see `checkup.md` log). Not yet run with a real provider and
  a real `cargo check` inside VS Code; only the mock provider + fake `cargo` test covers it.
- **Mobile tables:** at 390 px the registry/My Programs tables scroll sideways inside their card with no
  visual hint (screenshots t092-*-mobile). Design decision for the human (cards vs. table).
- **Environment:** Docker Desktop on this 8 GB machine repeatedly hung, so the E2E test database is now
  a dedicated Neon database (`DATABASE_URL_TEST` in `web-explorer/.env.local`; `DATABASE_URL` lines
  there are commented out). Production builds on the G: drive took ~13 min (2-3 min on C:). The
  harness allows for it (20 min start-up, 90 s tests, 30 s expects, connect_timeout=30).

## Devnet deploy workflow (found and fixed 2026-12-09)

The old `deploy-registry.yml` passed without deploying. It is rewritten without Docker: it builds,
checks the IDL, then upgrades `HsgU4d…` in place only when the bytes changed, and fails loudly on a
missing key, the wrong key or low SOL. The devnet program already equals the current build.
**Open:** the owner must add the `DEVNET_DEPLOYER_KEYPAIR` secret, then run the workflow once. The new
workflow has not run on GitHub yet. Details: `docs/release/go-live.md` §0.

## Devnet rejects SBPF v0 deploys (found and fixed 2026-12-09)

Devnet activated `disable_sbpf_v0_v1_v2_deployment` at slot 528768000 and now accepts only SBPF v3
programs. Anchor 0.31 built SBPF v0.

**Migrated to Anchor 1.2.2 with Agave 4.1.2**, which builds SBPF v3. This covers:
- the program;
- a root Cargo workspace;
- `@anchor-lang/core` in the extension, tests and web explorer;
- the extension's prompts and prerequisite check (now Anchor >= 1.0), via `src/core/toolchain.ts`;
- CI.

Proven in CI run 48398398809: the binary is SBPF v3, all 18 registry tests pass on
solana-test-validator, and the built IDL equals the committed IDL.

**Open:**
- The devnet upgrade itself happens on the next push to `main`.
- Programs the extension generates now follow the Anchor 1.x rules, but none has been generated and
  deployed end to end with a real AI provider yet.
