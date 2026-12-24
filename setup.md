# setup.md — Human Setup Guide

This file is for **you**, not the AI agent. Follow it top to bottom **before** you start the agent run. Plain language, step by step.

> Websites and menu names change. Where I'm not 100% sure of an exact label, I say so — check the official page linked.

---

## 1. What you are about to do (the big picture)

1. Install the tools on your computer (Section 2).
2. Make a few free accounts and keys (Section 3).
3. Put the secrets in the right places (Section 4).
4. Prepare the git repo so the agent starts clean (Section 5).
5. Start the AI agent in Antigravity with the goal prompt (Section 6).
6. Check on it from time to time (Section 7).
7. When it finishes: test, package, and publish the extension yourself (Sections 8–11).

The agent will **never** push to GitHub, publish the extension, or touch mainnet. You do those things.

---

## 2. Tools to install

Check each with the command shown. All must print a version.

| Tool | Check command | Notes |
|---|---|---|
| Node.js (22 or newer) | `node --version` | https://nodejs.org |
| npm | `npm --version` | comes with Node |
| Git | `git --version` | |
| Rust (stable) | `rustc --version` | https://rustup.rs |
| Solana CLI (Agave) | `solana --version` | https://solana.com/docs/intro/installation |
| Anchor CLI **1.2.2** (1.x required) | `anchor --version` | see below |
| VS Code | — | for testing the extension |
| Antigravity | — | where the agent runs |

**Anchor 1.x (important).** Since slot 528768000, devnet only accepts SBPF v3 programs. Anchor 0.x builds SBPF v0, so it can no longer deploy to devnet. Anchor 1.x builds v3 by default. The agent is **not allowed** to install system tools, so you do it:

```bash
cargo install --git https://github.com/solana-foundation/anchor avm --force   # installs the Anchor version manager
avm install 1.2.2
avm use 1.2.2
sh -c "$(curl -sSfL https://release.anza.xyz/v4.1.2/install)"   # Agave 4.1.2, the Solana CLI Anchor 1.2 is tested with
anchor --version
```

If that fails, follow https://www.anchor-lang.com/docs/installation — the install steps change over time. Newer Anchor versions can need a newer Solana CLI too; the Anchor docs say which.

**On Windows?** Anchor and the Solana tools work most reliably inside **WSL** (Windows Subsystem for Linux). Since you said it was already building and deploying for you, keep doing it the way you already do. Just tell me if the agent hits path problems.

---

## 3. Accounts and keys you need

| What | Why | Where |
|---|---|---|
| **GitHub OAuth App** | "Sign in with GitHub" on the web explorer | GitHub → Settings → Developer settings → OAuth Apps → New OAuth App |
| **Postgres database** | stores users and sign-in nonces | easiest: a free database at https://neon.tech (or any Postgres) |
| **Solana devnet wallet** | the agent deploys the new registry program to devnet | made with the CLI (Section 5) |
| **At least one AI provider key** (optional for the agent run) | needed only to *try* the extension for real | see list below |

**GitHub OAuth App values (local dev):**
- Application name: `SolanaPilot Explorer (dev)`
- Homepage URL: `http://localhost:3000`
- Authorization callback URL: `http://localhost:3000/api/auth/callback/github`
- Click **Register application**, then **Generate a new client secret**. Copy the Client ID and the secret **now** (the secret is shown once).

When you deploy for real, create a **second** OAuth app with your real domain, e.g. callback `https://your-domain.com/api/auth/callback/github`.

**AI provider keys (all optional, add what you have):**
- Gemini: https://aistudio.google.com (free tier available)
- OpenAI: https://platform.openai.com/api-keys
- Anthropic: https://console.anthropic.com
- OpenRouter: https://openrouter.ai/keys
- Ollama needs **no key** (Section 6B)

These keys are typed into VS Code later (command: `SolanaPilot: Set API Key`). They are stored in VS Code's secure storage, **not** in files.

---

## 4. Environment variables

The AI agent keeps this table up to date if it adds or removes a variable.

**The extension itself uses no `.env` file.** Keys go through VS Code's secret storage.

**Web explorer** — create the file `web-explorer/.env.local` (never commit it; it is git-ignored):

| Variable | Secret? | Required | What to put | How to get it |
|---|---|---|---|---|
| `DATABASE_URL` | yes | yes | `postgresql://user:password@host:5432/dbname?sslmode=require` | from Neon / your Postgres provider |
| `AUTH_SECRET` | yes | yes | a long random string, at least 32 characters (the production server does not start with a short or example value) | run `npx auth secret` or `openssl rand -base64 32` |
| `AUTH_GITHUB_ID` | no | yes | GitHub OAuth Client ID | Section 3 |
| `AUTH_GITHUB_SECRET` | yes | yes | GitHub OAuth Client secret | Section 3 |
| `AUTH_URL` | no | **yes in production** | `https://your-domain.com` | your deployed URL. Wallet sign-in messages must name this host; it is never taken from request headers |
| `TRUST_PROXY` | no | no (`0`) | `1` behind Vercel or another proxy that sets `x-forwarded-for` | with `0` every client shares one rate-limit bucket, and the server warns when it sees proxied requests. On Vercel it is on by itself. Do not set `1` without a proxy: visitors could then choose the address they are counted under. Limits are in-memory **per server instance** (swap point: `RateLimiter` in `lib/http`) |
| `SOLANA_RPC_URL` | maybe (if your RPC URL has a key) | no | default is `https://api.devnet.solana.com` | a Helius/QuickNode URL if you want faster reads |
| `REGISTRY_CACHE_TTL_MS` | no | no | registry cache in ms (default `30000`) | lower it if you want fresher data; the browser never calls the RPC, only the server does |
| `NEXT_PUBLIC_SITE_URL` | **public** | yes in production | `https://your-domain.com` | without it the sitemap is empty and shared links have no address and no preview; built into the site, so build again after a change; leave empty locally |
| `GOOGLE_SITE_VERIFICATION` | no | no | the `content` value from Google's HTML tag | adds the Google Search Console tag; a wrong value is left out with a warning |
| `NEXT_PUBLIC_ENABLE_ANALYTICS` | **public** | no | `1` to load Vercel Analytics outside Vercel | on Vercel it loads automatically (`VERCEL=1`) |
| `DATABASE_URL_TEST` | yes | E2E only | a **separate, empty** Postgres the tests may wipe | Section 8B; never the same as `DATABASE_URL` |

**Database step (once per database).** The app needs its tables. After setting `DATABASE_URL`, run:

```bash
cd web-explorer && npm run db:deploy
```

Do it once for your real database and once for any other database you point the app at (the E2E suite does this for the test database itself). `npm run db:status` shows which migrations are applied. Without it the app starts but `/api/ready` answers 503 `not_ready`, and the server log says why.

Starter file:

```bash
# web-explorer/.env.local
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DBNAME?sslmode=require"
AUTH_SECRET="paste-a-random-string"
AUTH_GITHUB_ID="your-github-client-id"
AUTH_GITHUB_SECRET="your-github-client-secret"
SOLANA_RPC_URL="https://api.devnet.solana.com"
```

**Rules of thumb**
- A variable with a secret in it **never** starts with `NEXT_PUBLIC_`.
- `.env.local` and keypair files must never be committed. The agent has a scanner for that, but you are the last line of defense — don't paste keys into chat or issues either.

**Publishing tokens** (only you use these, never give them to the agent): `VSCE_PAT` (Section 10), `OVSX_PAT` (Section 11). If you later publish from GitHub Actions, store them as repository **Secrets**, not in files.

---

## 5. Prepare the repo and your devnet wallet

### 5A. Devnet wallet (for deploying the registry program)

```bash
solana config set --url devnet
solana-keygen new --outfile ~/.config/solana/id.json     # if you don't already have one; WRITE DOWN the seed phrase offline
solana address                                           # prints your PUBLIC address (safe to share)
solana airdrop 2                                         # devnet only; if rate-limited, try again later or use https://faucet.solana.com
solana balance
```

- Your keypair file = **the key to your program upgrades**. Back it up somewhere private (not in the repo, not in cloud notes).
- The agent deploys with the wallet your Solana CLI is configured to use. Confirm with `solana config get` that the URL says **devnet**.

### 5B. Make a safety net and a clean starting point

Do this in the repo folder:

```bash
git status                                  # should be clean
git tag pre-refactor                        # a bookmark of the original code
git checkout -b feat/refactor
# put the 4 files (Agent.md, taskslist.md, checkup.md, setup.md) in the repo root, then:
git add Agent.md taskslist.md checkup.md setup.md
git commit -m "chore: add agent harness"
git status                                  # must say: nothing to commit, working tree clean
```

That last check matters: the agent starts every loop by checking that the tree is clean.

Optional but smart: copy the whole project folder to a backup location before the first run.

### 5C. Don't push
You asked for no pushing. Good — the agent won't. When you're happy, you push yourself.

---

## 6. Start the agent

### 6A. Antigravity setup
1. Open the SolanaPilot folder in Antigravity.
2. Make sure the agent can see `Agent.md`. As far as I know, Antigravity reads project rule files, but I'm not sure it picks up a file named exactly `Agent.md` by itself. That is why the goal prompt tells it to read the file first. If you want extra safety, also copy the contents into Antigravity's rules/instructions for this workspace (look in its settings for "Rules" — I can't promise the exact menu name).
3. Terminal permissions: for a non-stop run the agent needs to run commands (`npm`, `git`, `anchor`, `solana`) without asking you every time. Look in Antigravity's settings for the terminal / command execution policy and choose the option that lets it run commands on its own. If there is a **deny list**, add: `git push`, `rm -rf`, `sudo`, `vsce publish`, `ovsx publish`, `npm publish`. (Option names may differ from what I say here.)
4. Pick the strongest model you have access to. Long runs hit usage limits sometimes; see "If it stops" in Section 7.
5. Paste the **goal prompt** I gave you in chat and start.

### 6B. Optional: Ollama (free local AI)
1. Install from https://ollama.com
2. Download a model: `ollama pull <model-name>` — pick a coding model from https://ollama.com/library (the best names change often, so check the page).
3. Make sure it's running (`ollama serve` or the desktop app), default address `http://127.0.0.1:11434`.
4. In the extension: `SolanaPilot: Choose AI Provider and Model` → Ollama.

Honest note: small local models often fail to produce strict JSON. The extension asks again with the error, then stops with a clear message. For serious generation use a larger model or a cloud provider.

---

## 7. While it runs

**How to see progress (read-only, safe):**

```bash
git log --oneline -n 20       # each task = a "feat/fix/..." commit + a "chore(log)" commit
```
- `checkup.md` → bottom table has every finished task with its commit hash.
- `taskslist.md` → boxes: `[x]` done, `[~]` in progress, `[!]` blocked.
- `BLOCKERS.md` → what it needs from you. **Check this first when progress stalls.**
- `docs/agent/rejections.md` → times the agent caught itself breaking a rule (good sign if it has entries, it means the policy is working).

**Things you may need to do for it:**
- `BLOCKERS.md` says it needs a key/env var → add it (Section 4), then tell the agent "blocker resolved, continue per checkup.md".
- Devnet airdrop blocked → get devnet SOL from https://faucet.solana.com using the **public** address it wrote.
- Anchor older than 1.2.2 → upgrade (Section 2).

**If it stops** (usage limit, crash, closed window): open a new agent chat in the same folder and send:

> Continue the SolanaPilot refactor. Read Agent.md and checkup.md fully, follow the Protocol from Step 0, and resume.

It recovers from the files, not from memory — that's by design.

**To stop it on purpose:** tell it "stop", or close the agent session. Check `git status`; if something is half-done, resume later with the message above.

**Never** let it run with unlimited spending on a paid API key you can't afford. If you use paid keys for the agent itself, set a spending limit in your provider's dashboard.

---

## 8. After it finishes: test it yourself

Run these yourself (the agent can't judge look-and-feel):

```bash
npm ci && npm run verify                      # root: unit tests, secrets, ADRs, IDL sync
npm run e2e:flow                              # the whole product on a local network (see docs/TESTING.md)
npm run e2e:webview                           # the panel in Chromium
npm run test:host                             # real VS Code smoke test (downloads VS Code once; see docs/TESTING.md)
cd web-explorer && npm ci                     # also runs `prisma generate`
npm run db:deploy                             # once per database (DATABASE_URL)
npm run verify && npm run e2e                 # e2e needs DATABASE_URL_TEST (section 8B); builds first
npm run dev
```

What the automated runs do **not** cover (check by hand): a real GitHub OAuth sign-in and GitHub
linking, a real Phantom/Solflare/Backpack extension, and devnet data in the explorer.
Then check by hand:
- [ ] Web: open http://localhost:3000. Switch dark/light. Sign in with GitHub. Sign in with a wallet (Phantom on devnet). Open Profile.
- [ ] Web: does the whitespace feel right? Is the Solana purple only on buttons/icons/focus? Tell the agent what to change.
- [ ] Extension: press `F5` in VS Code (Extension Development Host). Click the compass in the side bar, follow the three setup steps, then build a small idea.
- [ ] Try Ollama if you installed it.
- [ ] Try a bad input on purpose (empty prompt, giant prompt, wrong key). You should get clear messages, no crashes, no key in any message.

## 8B. Test environment (needed before Phase 8)

1. **A separate test database.** Create a second, empty Postgres database (a second free Neon database, or a local one). Put its connection string in `web-explorer/.env.local` as `DATABASE_URL_TEST`. The tests wipe tables in this database, so it must NEVER be your real one.
   Local option used during Phase 8 (Docker Desktop must be running):
   ```bash
   docker run -d --name solanapilot-testdb -e POSTGRES_USER=sp_test -e POSTGRES_PASSWORD=sp_test_local -e POSTGRES_DB=solanapilot_test -p 127.0.0.1:55432:5432 postgres:16
   ```
   then `DATABASE_URL_TEST="postgresql://sp_test:sp_test_local@127.0.0.1:55432/solanapilot_test"`. After a reboot: `docker start solanapilot-testdb`.
2. **Playwright browsers.** The agent installs the package, but the browser download is big. Run once yourself:
   ```bash
   cd web-explorer && npx playwright install chromium
   ```
3. **No internet is needed for the build.** The fonts are in the repo.
4. **Database tables.** After pulling the agent's work, run `npm run db:deploy` once per database (your real one and the test one). Without it the app starts but has no tables.
5. **A real display is NOT needed**; browsers run headless. For T-094 (real VS Code smoke test) the first run downloads VS Code; on a headless Linux box you need `xvfb`.
6. GitHub OAuth callback for local testing stays `http://localhost:3000/api/auth/callback/github`.

---

## 9. Package the extension (a `.vsix` file)

```bash
npm run package
```
This creates `solanapilot-<version>.vsix`. Install it to test:
- VS Code: `code --install-extension solanapilot-<version>.vsix`
- Antigravity (or Cursor, other VS Code forks): Extensions panel → `...` menu → **Install from VSIX…** (exact wording may differ)

To see what is inside: `npx vsce ls`. It must be the bundle, the panel's files, the icon and the texts, nothing else.

**Before the first publish, check** that `"publisher": "messibre"` in `package.json` is **your** publisher ID (Section 10).

---

## 10. Publish to the VS Code Marketplace (you do this)

1. Make a Microsoft account if you don't have one. Create an Azure DevOps organization at https://dev.azure.com (free).
2. Create a **Personal Access Token (PAT)**:
   - Azure DevOps → User settings → Personal access tokens → New Token
   - Organization: **All accessible organizations**
   - Scopes: choose **Custom defined** → **Marketplace** → **Manage**
   - Copy the token now. This is your `VSCE_PAT`.
3. Create a publisher at https://marketplace.visualstudio.com/manage → **Create publisher**. The **ID** (lowercase, no spaces) goes into `package.json` → `"publisher"`.
4. Log in and publish:
   ```bash
   npx @vscode/vsce login <your-publisher-id>      # paste the PAT when asked
   npx @vscode/vsce publish
   ```
   (Or upload the `.vsix` manually on the manage page.)
5. Requirements the Marketplace checks: a `README.md`, a `LICENSE`, a **PNG** icon (128×128 or bigger), a `repository` URL, and no secrets. The agent prepared these; verify them.

Official guide (check for changes): https://code.visualstudio.com/api/working-with-extensions/publishing-extension

---

## 11. Publish to Open VSX (for Antigravity, Cursor, VSCodium)

As far as I know, Antigravity and similar editors use the **Open VSX** registry rather than Microsoft's Marketplace, so publish there too or those users won't find the extension.

1. Create an account at https://open-vsx.org (sign in with GitHub).
2. Create an **Eclipse Foundation** account at https://accounts.eclipse.org and link your GitHub username in your Open VSX profile settings, then **sign the Publisher Agreement** (Open VSX requires it).
3. In your Open VSX profile settings, create an **access token**. This is your `OVSX_PAT`.
4. Create your namespace (once), then publish:
   ```bash
   npx ovsx create-namespace <your-publisher-id> -p <OVSX_PAT>
   npx ovsx publish solanapilot-<version>.vsix -p <OVSX_PAT>
   ```
Docs (check for changes): https://github.com/eclipse/openvsx/wiki/Publishing-Extensions

---

## 12. Deploy the web explorer (Vercel)

1. Push the repo yourself to GitHub (when you are ready).
2. Vercel → New Project → import the repo → set **Root Directory** to `web-explorer`.
3. Add the environment variables from Section 4 in Vercel's project settings (use your **production** GitHub OAuth app and set `AUTH_URL`).
4. Deploy. Then run the smoke test from your computer against the live URL:
   ```bash
   cd web-explorer && node scripts/smoke.mjs https://your-domain.com
   ```
5. Rollback rules (numbers) are in `docs/release/rollback.md`. If the live site breaks, use Vercel's "Promote previous deployment".

---

## 13. Safety checklist (read once before pressing go)

- [ ] `git status` clean on branch `feat/refactor`; `pre-refactor` tag exists
- [ ] Solana CLI config shows **devnet** (`solana config get`)
- [ ] Wallet backed up offline; no keypair file inside the repo folder
- [ ] `web-explorer/.env.local` exists and is git-ignored (`git status` doesn't list it)
- [ ] No paid API key without a spending limit
- [ ] Anchor 1.2.2 (`anchor --version`)
- [ ] You know where to look when it stalls: `BLOCKERS.md`

---

## 14. Troubleshooting

| Problem | Try |
|---|---|
| "Anchor is too old" | Section 2, then tell it to continue |
| `airdrop` fails | devnet faucet is rate-limited; wait, or https://faucet.solana.com |
| Sign-in with GitHub shows "redirect_uri mismatch" | callback URL in GitHub app must exactly match, including `http/https` and port |
| Wallet sign-in fails | wallet must be set to the same network the app expects; domain in the sign-in message must match the site you're on |
| Ollama "connection refused" | start Ollama; check `http://127.0.0.1:11434` in a browser |
| Agent keeps hitting the same error | read `BLOCKERS.md` and `docs/agent/rejections.md`; it stops after 3 tries by design |
| Extension commands missing after install | restart VS Code; check `Developer: Show Running Extensions` |
