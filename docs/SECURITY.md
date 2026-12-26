# Security

What SolanaPilot protects, how, and what it does not protect. Every line in the tables names the test
that fails when the protection is removed. If you change one, change this page in the same commit.

## What we trust

| Not trusted | Why |
|---|---|
| Everything an AI answers | It can be wrong, or steered by text it has read |
| Files in the opened folder | The folder can come from a stranger |
| The panel's web page and the browser | Messages from them are checked like any outside input |
| Text in the on-chain registry | Anyone can write there |
| The RPC address | It can be wrong or answer for another network |

Trusted: the person using the editor, VS Code, and the tools they installed (`solana`, `anchor`, `cargo`, `node`).

**The one big risk that stays:** building and testing a program runs code that an AI wrote, with the
same rights as you. SolanaPilot shows every file first and asks once before it runs any. It is not a sandbox.

## Extension

| Risk | Protection | Code | Test |
|---|---|---|---|
| A transaction on mainnet | Network and wallet are decided once and passed to every command. The genesis hash must be the one of devnet, or of no public network for a local validator. It is checked again right before the deploy. `Anchor.toml` and the CLI's cluster are never used | `src/deploy/target.ts`, `deployRunner.ts` | `src/deploy/*.test.ts` |
| An API key goes to another company | Keys are stored per provider in VS Code SecretStorage. A client gets only the key of its own provider. A custom endpoint's key belongs to that address. Environment variables are not read | `src/ai/createClient.ts`, `src/vscodeAdapters/secretStorage.ts` | `createClient.test.ts`, `secretStorage.test.ts` |
| Your code goes to another company | Fallback to another provider is off. It happens only for providers you list in `solanaPilot.fallbackOrder`, and the panel says so each time | `src/ai/gateway.ts` | `gateway.test.ts` |
| Writes outside the project | One write function. It checks all paths first, resolves links also for folders that do not exist yet, and replaces each file in one step | `src/security/safeWrite.ts`, `pathGuard.ts` | `safeWrite.test.ts`, `pathGuard.test.ts` |
| Files that run code when opened | `.vscode`, `.cargo`, `.github`, `.husky`, `build.rs`, `.npmrc` and similar are refused. `package.json` and other project files come from fixed templates, not from the AI | `pathGuard.ts`, `src/project/` | `pathGuard.test.ts`, `project.test.ts` |
| Changes you did not see | Every write, fix and test file is shown with a diff and waits for your answer. The first build asks once more | `src/agent/`, `src/chat/session.ts` | `run.test.ts`, `session.test.ts` |
| A folder you do not trust | The extension does not start in Restricted Mode, and its settings cannot be set by a folder | `package.json` | `npm run test:host` |
| Commands with hidden options | Only known commands with known arguments start, without a shell. They get a clean environment without your API keys. A tool inside the opened folder is never used | `src/exec/` | `src/exec/*.test.ts` |
| Deploying an unsafe program | Serious findings, failed tests and a missing AI review stop the deploy. You can go on only after a separate question that lists them. A later deploy runs the tests in the folder again. The demo never counts as a review. Tests that you skipped or deleted only show as "Not run" | `src/agent/deployFlow.ts` | `run.test.ts` |
| Orders hidden in project files | Files are checked for known tricks before they are sent as context, and left out with a message. This finds simple tricks only. The real protection is that no AI answer can act without the checks above | `src/security/injectionScreen.ts`, `src/workspace/context.ts` | `context.test.ts` |
| Requests to internal servers | Provider requests need https, refuse private addresses and do not follow redirects. Only Ollama and a custom server you mark as local may use this computer | `src/security/urlGuard.ts` | `urlGuard.test.ts` |
| Secrets in logs and reports | Known key formats are removed before anything is logged, shown or saved | `src/security/redact.ts` | `redact.test.ts` |

SolanaPilot handles two private keys besides your API key. **Your wallet file** is given to the `solana` command line tool
for a deploy, and is read by SolanaPilot itself to sign a registration, only after you agree (`src/registry/wallet.ts`). Its content is never logged,
shown or sent, and errors do not quote it. **The program's keypair** is created in `target/deploy/` and never shown or sent.

A registration counts as done only when the network confirmed it and the entry was read back with the expected values
(`src/registry/client.ts`, `client.test.ts`).

## Web explorer

| Risk | Protection | Code | Test |
|---|---|---|---|
| A signature is used twice or elsewhere | The message must be exactly the text this site makes, for its own address, not expired, with a nonce that this browser asked for. A nonce works once, also when many requests arrive together | `lib/siws/` | `siws.test.ts`, `siws-server.spec.ts` |
| A sign-in signature links a wallet | The two texts differ, and the one for linking names the account | `lib/siws/format.ts` | `link-unlink.spec.ts` |
| A forged signature | Keys for which anyone can sign (small order), such as the System Program address, are refused | `lib/siws/verify.ts` | `siws.test.ts` |
| Someone else's GitHub is linked to you | Linking counts only while the person who started it is signed in. Signing out cancels it | `auth.ts` | `auth-callbacks.test.ts` |
| A removed sign-in method still works | A session ends when the method it was started with is unlinked. Sessions last at most 7 days | `auth.ts` | `auth-callbacks.test.ts`, `link-unlink.spec.ts` |
| Another site changes your account | Changes need our own `Origin` header and a session cookie with `SameSite=Lax` | `lib/http` | `link-unlink.spec.ts` |
| Too many requests | Limits for nonces, sign-in and account changes. Registry reads and `/api/ready` are shared and cached, failures too, so visitors cannot cause load on the RPC | `lib/http`, `lib/shared-load.ts` | `http.test.ts`, `solana.test.ts` |
| Program pages used to load the RPC | Only programs in the registry are looked up. One answer is shared, at most 500 are kept, and all visitors together cause at most 120 lookups a minute | `lib/program-state.ts` | `program-state.test.ts` |
| Names and descriptions in structured data and share images | Everything that could end the script is escaped. Images are drawn without any request to another server | `lib/site/json-ld.ts`, `lib/share-image/` | `site.test.ts`, `render.test.tsx` |
| Share images used to block the server | Each is drawn once and kept, one at a time, at most 60 new ones a minute. After that, links show the picture of the site | `lib/share-image/store.ts` | `store.test.ts`, `program-page.spec.ts` |
| Data of another network | The RPC must prove with its genesis hash that it is devnet | `lib/solana.ts` | `solana.test.ts` |
| Internal details leak | `/api/ready` says only `ready` or `not_ready`. The reason is in the server log | `app/api/ready` | `db-ready.spec.ts` |
| Misleading text from the chain | Control characters and characters that change the text direction are removed. React escapes the rest | `lib/solana.ts` | `solana.test.ts` |
| A wrong production setup | The server does not start with a guessable `AUTH_SECRET` or another network, and warns about missing settings | `lib/env.ts`, `instrumentation.ts` | `env.test.ts` |

`proxy.ts` is the one place that sets security headers, for every route except static files:
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy: camera=(), microphone=(), geolocation=()` and this Content-Security-Policy with a new nonce for each answer:

| Directive | Value | Why |
|---|---|---|
| `default-src` | `'self'` | baseline |
| `script-src` | `'self' 'nonce-<random>' 'strict-dynamic'` (+ `'unsafe-eval'` in `next dev` only) | only our own scripts |
| `style-src` | `'self' 'unsafe-inline'` | React sets `style` attributes, which nonces cannot cover |
| `img-src` | `'self' data: blob:` | logo and icons |
| `font-src` | `'self'` | fonts are in `public/fonts` |
| `connect-src` | `'self'` | the browser never calls the RPC, the server does |
| `object-src` | `'none'` | no plugins |
| `base-uri` / `form-action` | `'self'` | no redirected forms |
| `frame-ancestors` | `'none'` | no clickjacking |

## GitHub Actions and the deployer key

The key that can upgrade the registry program is the most valuable secret of this project.

- The upgrade job starts only when a person starts it by hand on `main`. A push alone does not upgrade.
- Actions are pinned to commit hashes. The Solana and Anchor tools are pinned and their hash is checked.
- The upgrade job uses no cache, checks the hash of the program it got from the build job, and stops unless the RPC is devnet.
- Store the key as a secret of the GitHub **environment** `devnet` with a required reviewer, not as a repository secret. Only a repository admin can do that.

## Known limits

- **Registry:** names, descriptions and deployment numbers come from the person who registered a program. The program in this
  repository lets only the upgrade authority register, **but it is not on devnet yet** ([REGISTRY-UPGRADE.md](REGISTRY-UPGRADE.md)). Until then
  anyone can register any program ID. Old entries of programs that nobody can upgrade cannot be taken over.
- **Tests are written by the AI too.** Results come from the test tool's own report, never from what a test prints, and must match its exit code. But a test can be
  empty, or be written to deceive. Passed tests do not prove that a program is safe. Read them.
- **Rate limits** count per server instance. With several instances the real limit is higher. A shared store can be added behind the `RateLimiter` interface.
- **`TRUST_PROXY=1` without a proxy** lets a client choose the address it is counted under. Without it behind a proxy, all visitors share one limit. The server warns about the second case.
- **DNS rebinding:** a provider's host name is resolved once for the check and again for the request. Only an attacker who controls the DNS of a host you configured can use this.
- **`solanaPilot.customEndpoint` and `deploy.rpcUrl`** are your choice. Their operators see what you send.
- **Accounts** can be unlinked but not deleted from the website yet.
- **Accepted dependency reports:** `npm audit` still lists `uuid`, `stream-json` and `toml` (through `@solana/web3.js` and Anchor's
  client, which use them only for RPC calls and for reading our own `Anchor.toml`) and `effect` and `deepmerge-ts`
  (Prisma's command line, not in the running site). None gets text from visitors. CI fails on critical reports.
- **A keypair is in the git history:** `registry-keypair.json`, added in commit `207b406` and removed in `2b6288e`. Treat it as public and never use it again.

## Report a problem

Please do not open a public issue for a security problem. Use "Report a vulnerability" in the Security tab of the GitHub repository.
