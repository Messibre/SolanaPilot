# checkup.md — The Loop and the Completion Log

Two parts:
1. **Protocol** (human-owned — you may not edit it)
2. **Completion Log** (you append to it, one row per finished task, with the commit hash)

---

# Part 1 — Protocol

You do one task at a time, forever, until a stop condition is hit. This file is how you stay on track over a very long run. **Re-read `Agent.md` and this Protocol at the start of every iteration** — don't rely on what you remember.

## Iteration steps

### Step 0 — Orient (every iteration)
1. Read `Agent.md` (all of it) and this Protocol.
2. `git branch --show-current` must be `feat/refactor`. If not, switch to it. If it doesn't exist, only T-000 may create it.
3. `git status --porcelain`:
   - **Empty:** good, continue.
   - **Not empty:** a previous iteration was cut off. Look at the *Current Task* block below (Part 2). If a task is marked in progress, **resume that task** at the step it reached. If nothing explains the changes, run `git diff --stat`, decide whether they belong to the in-progress task; if they do not, `git stash push -m "orphaned-<date>"` (never delete), and write a blocker note about the stash.
4. Read the last 5 rows of the Completion Log and the open items in `BLOCKERS.md`.

### Step 1 — Select
- Open `taskslist.md`. Pick the **first** `[ ]` task whose `Needs:` are all `[x]`.
- Nothing eligible? Go to *Stop conditions*.
- Change its box to `[~]`. Fill in the **Current Task** block (Part 2): task ID, start time, attempt number `1`.

### Step 2 — Inspect
- Read every file in the task's Scope and the files they import. Read relevant existing tests.
- Run `npm run verify` (and the web-explorer one if that package is in scope). Record the starting result. **If verify fails before you changed anything,** the tree is broken: fix that first as part of this task only if it's in Scope; otherwise write a blocker.
- **Exploration cap:** at most 25 tool calls (reads/searches/commands) before you must write the Plan. If you hit the cap, write the plan with what you know and note unknowns; if the unknowns affect correctness, block.

### Step 3 — Plan
Write into the **Current Task** block (max 10 lines):
- What you will change, file by file
- What tests you will write first
- Which `Agent.md` rules are most relevant here
- Risks or unknowns

Then check the plan against `Agent.md` §3 (hard rules) and §7 (dependencies). If the plan violates a rule, log it to `docs/agent/rejections.md` and change the plan. If something is ambiguous or needs a human, **block** (see below) instead of guessing.

### Step 4 — Edit
- Tests first for logic (write the failing test, see it fail, then implement).
- Smallest change that satisfies **Done when**. No drive-by refactors, no bonus features.
- Keep commits focused: everything you change belongs to this task.

### Step 5 — Test
- Run `npm run verify` (+ web-explorer verify / `anchor build` / `anchor test` if in scope or if the task text says so).
- If the task has a tag (`[UI]`, `[AUTH]`, `[DATA]`), run the E2E suite for the touched package (`npm run e2e`) and every scenario named in **Done when**. Paste the scenario names and pass counts into the log. Read the browser console and server log output; any unexpected error is a failure even if the assertions passed.
- Run every task-specific check in **Done when**, including red-green checks.
- Copy the key result lines (pass counts, exit codes) for the log. Don't paste secrets or large output.

### Step 6 — Review
Read your own `git diff` top to bottom. Tick all of these (write "ok" or the problem):
- [ ] `git diff --name-only` ⊆ Scope
- [ ] No new dependency outside the allowlist; lockfile changed only if a dependency changed
- [ ] No secrets, keys, or personal paths (`npm run check:secrets` ok)
- [ ] No `any`, no `@ts-ignore`, no `eslint-disable`, no `.skip/.only`, no `console.log`
- [ ] Every new validation/security test was red-green checked
- [ ] No test only asserts what it mocked
- [ ] Docs, env tables, CHANGELOG updated if behavior changed
- [ ] Root cause or reasoning for non-trivial choices is stated for the commit body
- [ ] Reachability: I can state the click path to every new UI element (Agent.md 18.3)
- [ ] No silent fallback introduced (Agent.md 18.5); if one exists, it is visible and tested
- [ ] For tagged tasks: the E2E scenario drives the UI, not a direct API call (Agent.md 18.2)
- [ ] Screenshots saved and listed (Agent.md 18.7), where the task is `[UI]`

Fix any problem found, then re-run Step 5.

### Step 7 — Commit (work commit)
```
git add <explicit paths only>
git commit -m "type(scope): summary [T-0xx]" -m "<root cause / why / verification lines / red-green checked>"
git rev-parse --short HEAD     # this is the hash you will log
```
Never `git add .`. Never push. Never amend after this point.

### Step 8 — Log (log commit)
1. In Part 2's **Completion Log**, add a row:
   `| T-0xx | <short title> | <hash> | <date UTC> | <verify result> | <attempts> | <notes> |`
2. In `taskslist.md`, change that task's box from `[~]` to `[x]`.
3. Clear the **Current Task** block.
4. Commit only those two files: `git add checkup.md taskslist.md && git commit -m "chore(log): T-0xx done"`
   (The hash can't be inside its own commit, which is why the log lives in a second small commit.)

### Step 9 — Checkpoints
- **Every 5 completed tasks:** run the full audit AND re-run the E2E scenarios of the last 5 tagged tasks from a clean build. Do not rely on what the log says; a task whose scenario now fails is reopened (`[ ]`) with a `REOPENED` row in the log and its failure signature. Then `git log --stat -n 12` for unexpected files. (Full audit = `npm run verify` (root), `npm run verify` (`web-explorer`), `npm run check:secrets`; add a row `AUDIT` to the log with the result; fix failures before continuing as a `fix(audit)` commit.)
- **Every 10 completed tasks:** overwrite `docs/agent/handoff.md` with: current phase, last task, open blockers, any conventions you established, anything a fresh session must know. Commit as `docs(agent): handoff snapshot`. Then **re-read `Agent.md` start to finish** and continue.

### Step 10 — Loop
Go to Step 0.

---

## Failure handling (this is what keeps the run from spinning)

**Attempts.** An attempt = one full pass of Edit → Test → Review that ended in failure. Maximum **3 attempts per task**. Track the count in the Current Task block.

**Failure signature.** After each failed attempt write a one-line signature: the first error message with paths, numbers and hashes removed (e.g. `TS2345 argument of type X not assignable`).

- **Same signature twice in a row** → you are repeating yourself. Before attempt 3 you must change the approach: re-read the relevant docs/types/source, and write one sentence on *why the previous approach failed*.
- **Never** run the same failing command with the same inputs a third time without a change in between.
- **Never** "fix" by disabling checks, deleting tests, loosening types, or catching and ignoring the error.

**After attempt 3 fails → BLOCK:**
1. Restore the working tree **for the task's Scope only**: `git restore --staged --worktree -- <scope paths>` and remove only new untracked files you created in that Scope (`git clean -f -- <those files>`). Do not use `reset --hard`.
2. Append to `BLOCKERS.md`: task ID, the three attempts and their signatures, what you believe the cause is, what the human should check or decide, which later tasks depend on this one.
3. Change the task box to `[!]`.
4. Add a log row with status `BLOCKED` (no commit hash; put `—`). Commit `BLOCKERS.md`, `taskslist.md`, `checkup.md` as `chore(log): T-0xx blocked`.
5. Continue with the next eligible task. Tasks that depend on a blocked task are not eligible and must be skipped, not worked around.

**Immediate block** (don't spend attempts) when:
- the task needs a secret/account/service you don't have,
- the task needs a tool that isn't installed,
- the task text is ambiguous in a way that changes behavior,
- following the task would break a hard rule in `Agent.md`,
- the change would affect who can do what in the contract or move funds beyond what the task states.

## Stop conditions

Stop the run, write a final status message at the top of `docs/agent/handoff.md`, and wait for the human when **any** is true:
1. Every task is `[x]` or `[!]`, or the remaining `[ ]` tasks all depend on blocked tasks.
2. **Three tasks in a row** ended `[!]` (something systemic is wrong).
3. `npm run verify` fails on a clean tree and you cannot fix it within Scope after 3 attempts.
4. You were about to violate a hard rule and there is no compliant way forward.
5. You discover a committed secret (write a blocker with the file and line only; never print it).
6. The human's message says stop.
7. A `[HUMAN-ENV]` task needs something missing (database URL, browser download, display). Write the blocker, skip dependent tasks, and continue with independent ones.

When you stop, do not delete anything, do not "tidy up", and leave the tree clean and committed.

## Status vocabulary in the Log
`DONE` · `BLOCKED` · `AUDIT` · `HANDOFF`

---

# Part 2 — State and Log (you edit this part)

## Current Task

```
Task:
Started (UTC):
Attempt:
Plan:
Failure signatures so far:
```

## Completion Log

| Task | Title | Commit hash | Date (UTC) | Verify result | Attempts | Status / Notes | E2E evidence |
|---|---|---|---|---|---|---|---|
| T-000 | Branch and environment snapshot | 270d085 | 2026-11-03 08:05 | N/A (baseline) | 1 | DONE: feat/refactor created, toolchain versions recorded | n/a |
| T-001 | One verify command | 7673a07 | 2026-11-03 08:21 | verify PASS (5 scripts, 1 test) | 1 | DONE: vitest, prettier, verify command added and red-green checked | n/a |
| T-002 | Baseline report | 53a5a1d | 2026-11-03 08:27 | root: verify PASS, 5 warnings; web-explorer: lint 1 err, tsc 3 err | 1 | DONE: baseline captured in docs/agent/baseline.md | n/a |
| T-003 | Secret hygiene | 70997bf | 2026-11-03 08:34 | verify PASS (12 tests) | 1 | DONE: check-secrets scanner + tests + gitignores | n/a |
| T-004 | Boundary lint | 0fd8b56 | 2026-11-03 08:38 | verify PASS (12 tests) | 1 | DONE: boundary lint in ESLint and check-boundaries.mjs | n/a |
| AUDIT | Full checkpoint (tasks 0-4) | 0fd8b56 | 2026-11-03 08:40 | root: verify PASS, secrets PASS, log-stat verified; web: verify pending T-060 | 1 | PASS | n/a |
| T-010 | Create layout skeleton | 6b69d87 | 2026-11-03 08:44 | verify PASS (12 tests) | 1 | DONE: layout skeleton and ADR 0001 created | n/a |
| T-011 | Typed errors and failure categories | 8f7e43d | 2026-11-03 08:48 | verify PASS (21 tests) | 1 | DONE: 15 error categories + classify function | n/a |
| T-012 | Redaction | c776d9a | 2026-11-03 08:54 | verify PASS (36 tests) | 1 | DONE: deep redaction with cycle detection | n/a |
| T-013 | Structured logger and spans | 3dc6437 | 2026-11-03 08:59 | verify PASS (41 tests) | 1 | DONE: structured logger, span tracking, and redact-on-write | n/a |
| T-014 | Path guard | 487bc06 | 2026-11-03 09:05 | verify PASS (56 tests) | 1 | DONE: workspace path containment, deny list, symlinks | n/a |
| T-014-HANDOFF | Handoff snapshot (tasks 0-14) | cadd7ab | 2026-11-03 09:07 | docs/agent/handoff.md updated | 1 | HANDOFF | n/a |
| T-015 | URL guard (SSRF) | df30465 | 2026-11-03 09:14 | verify PASS (69 tests) | 1 | DONE: SSRF protection, numeric/hex/octal/IPv6-mapped IP checks, guardedFetch redirects | n/a |
| AUDIT | Full checkpoint (tasks 10-15) | df30465 | 2026-11-03 09:15 | root: verify PASS (69 tests), secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-016 | Shared validation schemas | 987b26e | 2026-11-03 09:22 | verify PASS (91 tests) | 1 | DONE: zod schemas, boundary checks, base58 32-byte pubkey, prompt, path, url | n/a |
| T-017 | Typed settings | f6b02b2 | 2026-11-03 09:26 | verify PASS (99 tests) | 1 | DONE: zod config schema, defaults, loadConfig with typed ConfigError naming bad key | n/a |
| T-020 | LLM client interface and gateway | 46bbf12 | 2026-11-03 09:35 | verify PASS (107 tests) | 1 | DONE: LlmClient, LlmGateway, timeout, retry backoff, fallback chain, pre-flight key check | n/a |
| T-021 | Mock provider (offline lane) | ea2869a | 2026-11-03 09:39 | verify PASS (112 tests) | 1 | DONE: MockLlmClient with FIFO response queue, error injection, delay, call recording | n/a |
| T-022 | Gemini provider | 599e08b | 2026-11-03 09:50 | verify PASS (119 tests) | 1 | DONE: GeminiClient with @google/genai, mapped 401/429/503/timeout/empty/safety | n/a |
| T-023 | OpenAI-compatible provider | 9dc0397 | 2026-11-03 09:54 | verify PASS (130 tests) | 1 | DONE: OpenAiCompatibleClient, presets (openai, openrouter, custom), guardedFetch SSRF, key redaction | n/a |
| T-024 | Anthropic provider | 7c38dd9 | 2026-11-03 10:03 | verify PASS (142 tests) | 1 | DONE: AnthropicClient, Messages API, guardedFetch SSRF, refusal handling, error mapping, key redaction | n/a |
| AUDIT | Full checkpoint (tasks 16-24) | 7c38dd9 | 2026-11-03 10:05 | root: verify PASS (142 tests), secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-025 | Ollama provider (local) | df84361 | 2026-11-03 10:10 | verify PASS (153 tests) | 1 | DONE: OllamaClient, loopback enforcement, listModels, healthCheck, 120s timeout, jsonMode warnings | n/a |
| T-026 | Structured output layer | fb82ed2 | 2026-11-03 10:15 | verify PASS (160 tests) | 1 | DONE: generateStructured, fence stripping, balanced JSON extraction, strict Zod validation, repair loop, empty content flag | n/a |
| T-026-HANDOFF | Handoff snapshot (tasks 0-26) | 2ad3ec2 | 2026-11-03 10:16 | docs/agent/handoff.md updated | 1 | HANDOFF | n/a |
| T-027 | Wire providers into extension | c63972e | 2026-11-03 10:23 | verify PASS (160 tests), esbuild PASS | 1 | DONE: SecretStorage per provider, commands (selectProviderAndModel, testConnection, setApiKey), status bar item, thin extension.ts | n/a |
| T-028 | Budget module | 9e14c88 | 2026-11-03 10:27 | verify PASS (166 tests) | 1 | DONE: BudgetTracker for steps, tokens, wallClock, callsPerHour, conservative estimation fallback | n/a |
| T-029 | Retire old aiClient.ts | 2d0fdca | 2026-11-03 10:38 | verify PASS (166 tests), esbuild PASS | 1 | DONE: removed @google/generative-ai, deleted rateLimiter.ts, routed legacy calls through LlmGateway | n/a |
| AUDIT | Full checkpoint (tasks 25-29) | 2d0fdca | 2026-11-03 10:41 | root: verify PASS (166 tests), secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-030 | Tool registry | 1d9a124 | 2026-11-03 10:51 | verify PASS (200 tests) | 1 | DONE: tool registry, read_file, list_dir, search_text, write_file, run_check, fetch_docs, side-effect proof | n/a |
| T-031 | Injection screen | 3b094a9 | 2026-11-03 10:57 | verify PASS (219 tests) | 1 | DONE: injection screen, negative/positive fixtures, untrusted tool envelope | n/a |
| T-032 | Agent loop orchestrator | ea903c0 | 2026-11-03 11:20 | verify PASS (228 tests) | 1 | DONE: agent loop orchestrator, 6 terminal states, duplicate/oscillation cycle detection, receipts | n/a |
| T-033 | Pipeline state graph | c914955 | 2026-11-03 11:28 | verify PASS (236 tests) | 1 | DONE: pipeline state machine, 196 transitions tested, bounded fix loop, serialization, diagram | n/a |
| T-034 | Skills (progressive disclosure) | f59164c | 2026-11-03 11:40 | verify PASS (244 tests) | 1 | DONE: 8 modular skills, SkillLoader, base prompt (>80% token reduction), ADR 0002 | n/a |
| AUDIT | Full checkpoint (tasks 30-34) | f59164c | 2026-11-03 11:42 | root: verify PASS (244 tests), secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-035 | Stage: PLAN and GENERATE | 0afbc16 | 2026-11-03 11:57 | verify PASS (255 tests) | 1 | DONE: structured plan & generate stages, pathGuard write containment, size caps, overwrite protection, red-green checked | n/a |
| T-036 | Stage: BUILD and FIX loop | 180b1bd | 2026-11-03 12:08 | verify PASS (264 tests) | 1 | DONE: compiler error parser, surgical patch schema, signature tracking, strategy adaptation, cycle detection cap | n/a |
| T-037 | Stage: TEST generation and REVIEW | 8b257e6 | 2026-11-03 12:21 | verify PASS (272 tests) | 1 | DONE: Anchor TS test generation, security review with 10-point checklist, blocksDeploy on high severity, red-green checked | n/a |
| T-038 | Deploy runner refactor (devnet only) | e47a489 | 2026-11-03 12:36 | verify PASS (280 tests) | 1 | DONE: execFile deploy runner, devnetGuard mainnet refusal, balance check, airdrop retry bound, Windows path handling | n/a |
| T-039 | Stage: DEPLOY, REGISTER, wiring, and resume | 43e799d | 2026-11-03 13:23 | verify PASS (304 tests) | 1 | DONE: deployStage with AWAIT_DEPLOY_CONFIRM callback, registerStage with validated schema, registry client, pipelineRunner end-to-end, frontendGenerator structured output | n/a |
| AUDIT | Full checkpoint (tasks 35-39) | d890fe8 | 2026-11-03 13:26 | root: verify PASS (304 tests), secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-040 | Contract baseline | 6bb9dec | 2026-11-03 13:42 | verify PASS (304 tests) | 1 | DONE: anchor build baseline recorded, toolchain edition2024 failure documented in BLOCKERS.md | n/a |
| T-041 | Anchor upgrade | f104387 | 2026-11-04 12:30 | verify PASS (304 tests) | 1 | DONE: anchor-cli 0.31, anchor-lang 0.31, @coral-xyz/anchor ^0.31, anchor build succeeded, IDL generated | n/a |
| T-042 | Harden the registry program | 164fd5f | 2026-11-04 13:44 | verify PASS (311 tests), cargo test PASS (5 tests) | 1 | DONE: checked math, named errors, InitSpace, events on state changes, docs/CONTRACT.md | n/a |
| T-043 | Anchor tests | 442f526 | 2026-11-06 10:00 | anchor test PASS (18 tests), verify PASS (311 tests) | 1 | DONE: 18 integration tests covering all instructions, error codes, limits, red-green checked | n/a |
| T-044 | New program ID | 4137796 | 2026-11-06 10:14 | anchor build PASS, secrets PASS, verify PASS (311 tests) | 1 | DONE: new program ID HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa, all references updated | n/a |
| T-050 | Split chatPanel.ts | fa4828e | 2026-11-04 12:49 | verify PASS (311 tests) | 1 | DONE: split chatPanel into src/chat/ (<300 lines each), Zod protocol validation, deleted chatPanel.ts | n/a |
| T-051 | Webview rebuild (secure + themed) | 7089384 | 2026-11-06 10:33 | verify PASS (325 tests) | 1 | DONE: media/chat.css & media/chat.js, CSP nonce, Agent.md §14 tokens, pipeline progress, WCAG contrast tests, red-green checked | n/a |
| AUDIT | Full checkpoint (tasks 40-44, 50-51) | eb48499 | 2026-11-06 10:35 | root: verify PASS (325 tests), web-explorer: lint PASS, secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-052 | Telemetry sinks and commands | 793e503 | 2026-11-06 10:43 | verify PASS (330 tests) | 1 | DONE: OutputChannelSink, rotating JsonlFileSink, exportRunReceipt, red-green checked secret proof | n/a |
| T-053 | Manifest, commands and metadata | 33abfd7 | 2026-11-06 11:00 | verify PASS (330 tests), vsce ls clean | 1 | DONE: solanapilot rename, solanaPilot.* commands, keybinding fixes, .vscodeignore clean, CHANGELOG breaking renames | n/a |
| T-054 | Prerequisite checks and first-run | 0c614a5 | 2026-11-06 12:05 | verify PASS (354 tests) | 1 | DONE: pure version parsing in core/prereqs.ts, Anchor >= 0.31 warning, session-cached checks, first-run Ollama onboarding | n/a |
| T-045 | Devnet deployment | 33af87f | 2026-11-06 12:28 | verify PASS (354 tests), devnet deployed | 1 | DONE: deployed registry to devnet HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa slot 519298165 | n/a |
| T-046 | Update consumers of the program | ebe9497 | 2026-11-06 12:35 | verify PASS (354 tests), tsc PASS | 1 | DONE: copied Anchor 0.31 IDL to explorer, updated PROGRAM_ID to HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa, 0 old ID references remain, web-explorer typecheck passes | n/a |
| AUDIT | Full checkpoint (tasks 52-54, 45-46) | ebe9497 | 2026-11-06 12:39 | root: verify PASS (354 tests), web: lint PASS & tsc PASS, secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-060 | Explorer cleanup and env validation | 995f302 | 2026-11-06 13:07 | root verify PASS (354 tests), web verify PASS (10 tests, lint, tsc) | 1 | DONE: renamed to solanapilot-explorer, added verify/test/typecheck scripts with Vitest, Zod env validation, removed 54 unused UI/hook components and 36 unused dependencies, added explicit demo mode banner | n/a |
| T-061 | Design tokens and theming | ead67f2 | 2026-11-06 13:16 | root verify PASS (354 tests), web verify PASS (22 tests, lint, tsc) | 1 | DONE: tokens.css with dark/light/system, ThemeToggle, next/font Inter+JetBrains Mono, WCAG AA contrast tests, deleted duplicate globals.css, docs/DESIGN.md | n/a |
| T-062 | Restyle registry UI | 61d6813 | 2026-11-06 13:29 | root verify PASS (354 tests), web verify PASS (22 tests, lint, tsc) | 1 | DONE: dense ProgramTable, mono addresses + copy buttons, ThemeToggle + sign-in slot in header, 0 gradients/blur remain, keyboard reachable | n/a |
| T-063 | Database schema | 342cc9d | 2026-11-06 13:57 | root verify PASS (354 tests), web verify PASS (22 tests, tsc, lint) | 1 | DONE: prisma schema with User, Identity, WalletNonce, unique indexes, singleton client | n/a |
| T-064 | Auth.js with GitHub | e92ec8c | 2026-11-06 14:17 | root verify PASS (354 tests), web verify PASS (28 tests, tsc, lint) | 1 | DONE: Auth.js v5 GitHub provider, User+Identity upsert, session shaping, fake DB tests, ADR 0003 | n/a |
| AUDIT | Full checkpoint (tasks 60-64) | e92ec8c | 2026-11-06 14:20 | root: verify PASS (354 tests), web: verify PASS (28 tests), secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-065 | Sign-In With Solana | 7d6989a | 2026-11-06 14:28 | root verify PASS (354 tests), web verify PASS (36 tests, tsc, lint) | 1 | DONE: SIWS ed25519 tweetnacl verification, atomic nonce store, /api/auth/nonce, credentials provider, wallet UI, 8 tests | n/a |
| T-066 | Account linking | 946ec9d | 2026-11-06 14:39 | root verify PASS (354 tests), web verify PASS (42 tests, tsc, lint) | 1 | DONE: account link/unlink with ownership proof, zero-identity unlink protection, /api/account/* routes, ProfileView, 6 tests | n/a |
| T-067 | Route protection and security headers | 82656fd | 2026-11-06 14:48 | root verify PASS (354 tests), web verify PASS (46 tests, tsc, lint) | 1 | DONE: middleware route protection, security headers, apiHandler (400/401/413/429), rate limiter, 4 tests | n/a |
| T-068 | Explorer data layer | 0ef009a | 2026-11-06 14:58 | root verify PASS (354 tests), web verify PASS (57 tests, tsc, lint) | 1 | DONE: /api/programs server route, SOLANA_RPC_URL prioritization, TTL cache, param clamping, authority filter, 11 tests | n/a |
| T-069 | Health, readiness and smoke script | 4778993 | 2026-11-09 08:35 | root verify PASS (354 tests), web verify PASS (57 tests), smoke PASS (4/4) | 1 | DONE: GET /api/health (200), GET /api/ready (200/503), POST /api/ready (400/413), smoke.mjs, rollback runbook | n/a |
| AUDIT | Full checkpoint (tasks 65-69) | 4778993 | 2026-11-09 08:37 | root: verify PASS (354 tests), web: verify PASS (57 tests), secrets PASS, log-stat verified | 1 | PASS | n/a |
| T-070 | Docs rewrite | 3e84807 | 2026-11-09 08:47 | root verify PASS (354 tests), web verify PASS (57 tests), 0 dead links | 1 | DONE: README, ARCHITECTURE, PROVIDERS, SECURITY, AGENT_PIPELINE, REGISTRY_DEPLOYMENT, web-explorer/README, CHANGELOG 2.0.0 | n/a |
| T-071 | ADR set | 7a2a795 | 2026-11-09 09:02 | root verify PASS (354 tests, ADR check OK), web verify PASS (57 tests) | 1 | DONE: ADRs 0001-0006, scripts/check-adrs.mjs, check:adrs in verify, red-green checked | n/a |
| T-072 | Package the extension | 0eb191f | 2026-11-09 09:09 | root verify PASS (354 tests), web verify PASS (57 tests) | 1 | DONE: solanapilot-1.0.0.vsix (451.84 KB), git-ignored, 0 secrets/maps/tests, vsix-report.md | n/a |
| T-073 | Production-readiness audit | fb806f1 | 2026-11-09 09:26 | all suites PASS (429 tests: 354 root, 57 web, 18 anchor), secrets PASS | 1 | DONE: 14 areas audited, gaps listed, blockers summarized, production sign-off in docs/READINESS.md | n/a |
| T-080 | E2E harness | ab2e63a | 2026-11-18 22:05 | web verify PASS (63 tests) | 1 | DONE: Playwright + prod build + IDL-encoded mock RPC + DATABASE_URL_TEST (local Docker pg16); red-green: RPC stopped -> exit 1 | smoke 3/3 (home lists seeded programs green after T-082), DB cleaned between scenarios |
| T-082 | Fix registry decoding | 6ceb2d9 | 2026-11-18 22:10 | web verify PASS (72 tests) | 1 | DONE: IDL-driven name/id/discriminator, per-account decode + skipped, typed errors; F-18 fix pulled forward (7e8790a) | registry.spec 3/3 (seeded live, corrupt notice, down banner 'RPC unreachable'); total 6/6 |
| T-081 | Database migrations | 1ea61f1 | 2026-11-18 22:30 | web verify PASS (72 tests) | 1 | DONE: init migration, db:deploy/db:status, /api/ready 503 on missing tables, setup.md Database step | db-ready.spec 2/2 (503 without deploy, 200 after db:deploy); total 8/8 |
| T-083 | Chain reads on the server | 2bbe762 | 2026-11-18 23:05 | web verify PASS (77 tests) | 1 | DONE: server-only, /api/programs + pagination, one cache, NEXT_PUBLIC RPC removed from docs; dead program-card removed | server-reads.spec 4/4 (no browser->RPC, pagination clicks, server search, bundle clean); total 12/12 |
| T-084 | Split SIWS client/server | d2247e2 | 2026-11-18 23:04 | web verify PASS (77 tests) | 1 | DONE: format.ts client-safe; verify/nonce-store server-only; boundary test red-green | n/a (untagged); build passes with server-only |
| AUDIT | Phase 8 checkpoint (T-080..T-084) | 843142f | 2026-11-18 23:20 | root verify PASS (354), web verify PASS (77), secrets PASS, git log --stat ok | 1 | PASS: no task reopened | clean .next rebuild: 12/12 (db-ready 2, registry 3, server-reads 4, smoke 3) |
| T-085 | Real session guard, proxy.ts | ab260d6 | 2026-11-18 23:55 | web verify PASS (77 tests) | 1 | DONE: split auth config, proxy validates JWT, /profile dynamic + auth(), notice, jwt DB read only at sign-in/update | session-guard.spec 3/3 (no cookie, junk cookie, valid session real DB); total 15/15; no middleware deprecation |
| T-086 | Sign-in UI | 18cc6a5 | 2026-11-19 00:30 | web verify PASS (77 tests) | 1 | DONE: one dialog (GitHub + wallets), account menu, wired buttons, focus mgmt; @theme token fix | auth-ui.spec 7/7; total 23/23; screenshots t086-* (12) |
| T-087 | Server hardening for sign-in | 6daf405 | 2026-11-19 01:10 | web verify PASS (85 tests) | 1 | DONE: AUTH_URL-based SIWS, nonce 503 no fallback + purge, one bounded limiter, TRUST_PROXY | siws-server.spec 8/8 (7 real-DB rules + rate-limit UI); total 31/31 |
| T-088 | My Programs, Activity, Profile | bb77861 | 2026-11-19 01:40 | web verify PASS (85 tests) | 1 | DONE: server-resolved wallets, honest activity, profile list | my-programs.spec 5/5; total 36/36; screenshots t088-* (12) |
| T-089 | Link and unlink hardening | 40aad99 | 2026-11-19 02:20 | web verify PASS (90 tests) | 1 | DONE: FOR UPDATE unlink, 409 conflicts, signed GitHub link intent, Profile rework, WalletModal removed | link-unlink.spec 3/3 (UI link+unlink+last refused; real-DB concurrent unlink; 409 conflict); total 40/40; screenshots t089-* |
| AUDIT | Phase 8 checkpoint (T-085..T-089) | 61955ba | 2026-11-19 02:35 | root verify PASS (354), web verify PASS (90), secrets PASS, git log --stat ok | 1 | PASS: no task reopened | clean .next rebuild: 41/41 |
| HANDOFF | Snapshot after 10 Phase 8 tasks | 61955ba | 2026-11-19 02:40 | — | 1 | docs/agent/handoff.md rewritten | n/a |
| T-090 | Build gates and headers | 33b1785 | 2026-11-19 03:20 | web verify PASS (93 tests), next build type-check 0 errors | 1 | DONE: no ignoreBuildErrors, proxy-only headers + nonce CSP, local OFL fonts, anchor 0.31 | security-headers.spec 6/6 (CSP+no violations on 5 pages, offline-safe build); total 47/47 |
| T-095 | Contract/IDL parity check | 19ac605 | 2026-11-21 | root verify PASS (354 tests, idl-sync OK) | 1 | DONE: check:idl-sync in verify (copies, declare_id, deployments, discriminators); fixed corrupted event discriminator in web IDL; red-green x3 | n/a (untagged) |
| T-093 | Chat webview in a real browser | 6079708 | 2026-11-21 | root verify PASS (357 tests) | 1 | DONE: CSP attr fix, insert echo fix, real provider ids + setProvider, cancel run, error details, untrusted-message hardening; pipeline panel hidden until wired (P-001) | e2e:webview 16/16 (8 scenarios x dark/light); red: old webview 8/8 failed; screenshots webview-* (6) |
| T-094 | Extension host smoke test | 96525e1 | 2026-11-22 | root verify PASS (357 tests) | 1 | DONE: real VS Code (installed exe; download timed out), 14/14 commands registered after fixing 5 missing registrations, no leaked handles; red-green checked | n/a (untagged); test:host PASSED |
| T-091 | UI polish fixes | b0dd78c | 2026-11-22 | web verify PASS | 1 | DONE: skip link, formatVersion, 404 main, metadata from NEXT_PUBLIC_SITE_URL (F-18 earlier) | ui-polish.spec 5/5; total 63/63 |
| T-092 | Responsive, states, a11y E2E | 5261eca | 2026-11-22 | web verify PASS | 1 | DONE: 44px targets, AA contrast token, no-store on /api/programs, session refresh after sign-in | responsive-a11y.spec 10/10 (axe 0 serious/critical, 5 pages x 2 themes); total 63/63; screenshots t092-* (20) |
| T-096 | Final E2E audit | 3f5b9af | 2026-12-09 | clean clone: root verify PASS (357), web verify PASS (94), anchor test 18/18 (Localnet) | 5 | DONE: READINESS per-finding status, clean-clone-run.md, BLOCKERS open items; clean clone found + fixed: missing prisma generate (9f8536e), P2028 unlink 500 (06aa04d), harness budgets/cold start (6c51322, 92ad8ee) | web e2e 63/63 (Neon), e2e:webview 16/16, test:host PASS |
| AUDIT | Final Phase 8 audit (T-090..T-096) | 3f5b9af | 2026-12-09 | clean clone: all suites PASS, secrets OK, git log --stat ok | 1 | PASS: no task reopened; all Phase 8 tasks [x] -> stop condition 1 | web 63/63, webview 16/16, host PASS, anchor 18/18 |
| HANDOFF | Final status written | 3f5b9af | 2026-12-09 | — | 1 | docs/agent/handoff.md status block on top | n/a |
| P-001 | Chat Agent mode runs the agent pipeline; cancel aborts the request | d03b40b | 2026-12-09 | root verify PASS (364 tests) | 1 | DONE: agentRun.ts drives runPipeline and emits pipelineStage/budget/buildLog/reviewFindings/receipt; AbortController per run through gateway + Gemini; preview approval-only; red-green x4. Follow-ups in BLOCKERS/CHANGELOG known gaps | panel.test.ts 4/4 (exact event sequence, decline, budget, cancel aborts); e2e:webview 16/16; test:host PASSED |
