# Go-live checklist: Vercel, VS Code, Marketplace

Written 2026-12-09 for `feat/refactor`. Each step names who does it. Nothing here was done
automatically: Vercel, GitHub OAuth, the Marketplace publisher and all keys belong to the owner.

## 0. Devnet program and the deploy workflow

**State on 2026-12-09, before the upgrade of that evening.** Run 48404756363 then put the SBPF v3 build on devnet at slot 531314355 (see [deployments.md](../deployments.md)). Devnet program `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa`:
- Its upgrade authority is `9K7gwEsQvuRAu7J5Rd6jo2VmhTPhtc8MZAv3D9fZWjG9`, your local Solana CLI wallet.
- It was last deployed at slot 519298165.
- Its bytes are **identical** to the local build in `target/deploy/`; this was checked by sha256.
- `programs/registry/src` has not changed since that build (commit 4137796, 2026-11-06).
- It holds 0 registered programs.

**The old workflow never deployed.** It still showed green, for two reasons:
- The image's `ENTRYPOINT` was already `bash -lc`, so the step's `/bin/bash -lc "…"` became an empty
  shell that exited silently.
- The image installed Solana 1.17 from the retired `release.solana.com`, with `|| true` hiding the
  failure.

The deploy step also generated a new, unfunded keypair on every run.

**The new workflow** (`.github/workflows/deploy-registry.yml`, no Docker) runs two jobs:
- **build:** runs on every push or PR that touches the program, IDL or workflow. It pins Agave
  v4.1.2 and Anchor 1.2.2, runs `check-idl-sync` and `anchor build`, then checks that the built
  IDL equals the committed `idl/` and that its address equals `HsgU4d…`. It uploads the `.so`
  and IDL as artifacts.
- **deploy:** runs only when you start it by hand on `main` (Actions tab, "Run workflow"), in a
  GitHub environment named `devnet`. A push does not start it. It checks the hash of every tool and
  of the program, and that the RPC is devnet. Then it:
  1. Loads the keypair from a secret and checks that it is the program's upgrade authority.
  2. Compares the on-chain bytes with the build, and **skips** the upgrade when they are equal.
  3. Checks the SOL balance.
  4. Extends the program account if the new build is larger.
  5. Runs `solana program deploy --program-id HsgU4d…`, which upgrades the program at the same
     address.
  6. Dumps the program again and checks that the on-chain bytes equal the build.

  Any problem fails the run with a message saying what to fix.

The check step was dry-run against devnet on 2026-12-09 with your public address. It correctly
reported "unchanged", "changed and 100 bytes larger" (balance 4.2 SOL, needs about 0.71) and "wrong
key". The first successful run was 48404756363, with the version of the workflow from that day. The version here has built and tested on GitHub, but its
deploy job has not run yet.

**What you need to do (once):**
1. In GitHub, go to repo → Settings → Environments → `devnet` → Add environment secret, and
   add **`DEVNET_DEPLOYER_KEYPAIR`**. If it exists as a repository secret, delete it there: every
   workflow of the repository can read that one. Its value is the full contents of your wallet file
   `~/.config/solana/id.json` (a JSON array of 64 numbers). This is a **private key**: paste it
   only into GitHub's secret form, never into chat, a file in the repo, or a log. A devnet-only
   wallet is safest. If this wallet also holds mainnet funds, move the upgrade authority to a new
   devnet-only key first:
   `solana program set-upgrade-authority HsgU4d… --new-upgrade-authority <new pubkey> --skip-new-upgrade-authority-signer-check --url devnet`.
2. Optional: add a `DEVNET_RPC_URL` secret with a keyed devnet RPC (Helius, QuickNode). The public
   endpoint can rate-limit dumps.
3. In the same place, add yourself as a required reviewer and allow only the branch `main`, so
   every devnet upgrade waits for your click.
   Also check that no branch named `deploy` may use this environment: the old workflow, which is still in the git history, upgraded devnet after a
   push to such a branch.
4. The program that is live since 2026-12-09 is the same as the build of this code (sha256 `d356dbe54d0295cc2c3de133276792497f0908e0f405c7b3740c0d6b097a83c7`), so a run of the workflow says "already equals this build" and changes nothing.
   This ends when `programs/` changes, for example with the branch `fix/registry-ownership`. From then on **a run upgrades devnet**.

**Devnet only accepts SBPF v3 programs now (found 2026-12-09).** The first real deploy run (48385305641)
built the program and wrote the upgrade buffer, then devnet rejected the upgrade. Simulating the same
upgrade shows the loader's reason: "Detected sbpf_version required by the executable which are not
enabled".

Devnet activated `disable_sbpf_v0_v1_v2_deployment` (B8JJXCy5…) at slot 528768000. That was after
the program's last deploy (slot 519298165). On mainnet the gate is still pending. Existing v0 programs
keep running, but they cannot be upgraded with a v0 build.

Anchor 0.31 with Agave 2.1 (this repo) and the old local 1.18 toolchain both build SBPF v0. Anchor 1.x
builds v3 by default. **Done 2026-12-09:** the repo is migrated to Anchor 1.2.2 with Agave 4.1.2, and
CI proves the binary is SBPF v3 and passes the registry tests (see BLOCKERS.md).

The workflow now refuses a build the cluster would reject **before** writing any buffer. If an upgrade
fails anyway, it closes the deployer's buffers so their SOL returns.

It is not known if this buffer still exists. The failed run left buffer `7fQoBe7M8dMubqqV1EfgABaJ4GzWoQrBwUPbjz3mZpgm` holding 0.60 SOL. You can
reclaim it with `solana program close 7fQoBe7M8dMubqqV1EfgABaJ4GzWoQrBwUPbjz3mZpgm --url devnet`.

## 1. Vercel (web explorer)

**Project settings**
- **Root Directory:** `web-explorer`. The framework, install and build commands come from
  `web-explorer/vercel.json`.
- **Node.js:** 20 or newer.
- **Analytics:** go to Project → Analytics → Enable Web Analytics. The app loads the script by itself
  when `VERCEL=1`. It is served from the same site, so the CSP needs no change.

**Environment variables.** Set these for Production. Set them for Preview too, except as noted.

| Variable | Value | Notes |
|---|---|---|
| `DATABASE_URL` | Neon **production** DB, pooled string (host contains `-pooler`), `?sslmode=require` | A new Neon database, **not** the E2E test DB, which tests wipe. Secret. |
| `AUTH_SECRET` | output of `npx auth secret` (or 32 random bytes, base64) | Secret, at least 32 characters. The server does not start with a shorter one. Changing it signs everyone out. |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | from a GitHub OAuth app (see below) | Secret. |
| `AUTH_URL` | `https://<your-domain>` | **Required in production.** Wallet sign-in messages must name this host. On Preview URLs wallet sign-in fails unless this matches the preview domain. |
| `TRUST_PROXY` | `1` | Vercel sets `x-forwarded-for`, so rate limits key on the client IP. |
| `SOLANA_RPC_URL` | a devnet RPC URL (Helius, QuickNode, …) or `https://api.devnet.solana.com` | Server-only. The public endpoint is rate-limited. Use a keyed URL for real traffic. |
| `NEXT_PUBLIC_SOLANA_NETWORK` | `devnet` | Read at build time: redeploy after changing it. |
| `NEXT_PUBLIC_SITE_URL` | `https://<your-domain>` | Read at build time. Without it, the canonical/OG links and the sitemap stay empty. |
| `REGISTRY_CACHE_TTL_MS` | optional, default `30000` | |

Do **not** set `DATABASE_URL_TEST`, `E2E_*` or any `NEXT_PUBLIC_*` secret on Vercel. The app refuses
to start if a `NEXT_PUBLIC_` copy of a secret is set.

**GitHub OAuth app.** Create it in GitHub → Settings → Developer settings → OAuth Apps.
- Homepage URL: `https://<your-domain>`.
- Callback URL: `https://<your-domain>/api/auth/callback/github`.

**Database migrations.** Vercel builds do not run them. Run them once from your machine, with the
Neon **direct** (non-pooled) string, and again whenever `prisma/migrations` changes:

```powershell
cd web-explorer; $env:DATABASE_URL = "<neon direct production url>"; npm run db:deploy; Remove-Item Env:DATABASE_URL
```

**Check after deploying**
- `https://<domain>/api/health` should return `ok`.
- `https://<domain>/api/ready` should return 200 and `{"status":"ready"}`. If not, the server log says why.
- `/explorer` lists programs, or explains that the registry is empty. A program opens on its own page.
- `/robots.txt`, `/sitemap.xml`, `/llms.txt` and the share card all work. Test the card with any
  Open Graph preview tool.
- Sign in with GitHub, and with Phantom or Solflare on devnet.

## 2. Try the extension in your own VS Code

Option A, run from source:
1. Open the repo root in VS Code.
2. Run `npm ci`.
3. Press **F5** to start an Extension Development Host window. Your local `.vscode/launch.json`
   handles this, but `.vscode/` is git-ignored: on a fresh clone, choose "VS Code Extension
   Development" when VS Code asks.

Option B, install the packaged extension:

```powershell
npx vsce package
```

```powershell
code --install-extension solanapilot-1.0.0.vsix
```

Then work through this list in the new window:
1. Run `SolanaPilot: Set API Key` (the key goes into VS Code's secret storage), then
   `SolanaPilot: Test Connection`.
2. Open the chat with `Ctrl+Alt+S`. Ask a question and use Insert / Preview on a code block.
3. Choose Build and describe a program, with a real AI provider. This has never been run with a real AI model.
   Check that each step shows its result and that **Stop** ends the run.
4. Say yes to the deploy and to the registry. This needs a wallet with devnet SOL and has never been run on
   devnet. Afterwards the program should appear in the web explorer.

## 3. Publish to the VS Code Marketplace

1. **Publisher.** `package.json` says `"publisher": "messibre"`. Create that publisher at
   <https://marketplace.visualstudio.com/manage> while signed in with a Microsoft account. If the ID
   is taken, change `publisher` in `package.json` to the one you get.
2. **Token.** At <https://dev.azure.com> → User settings → Personal access tokens, create a token for
   **All accessible organizations** with the scope **Marketplace → Manage**. Keep it out of the repo.
3. **Log in and publish.** `vsce login` asks for the token in the terminal:

```powershell
npx vsce login messibre
```

```powershell
npx vsce publish
```

To bump the version as part of publishing, run `npx vsce publish minor` instead.

4. **Before publishing, check:**
   - `npx vsce ls` lists only `README.md`, `package.json`, `LICENSE`, `CHANGELOG.md`, `media/*`,
     `assets/icon.png` and `out/extension.js`.
   - The icon is a 256 px PNG. Until 2026-12-09 it was an empty file, which the Marketplace rejects.
   - The README is the listing page, and its links must be absolute or resolvable from `repository`.
5. **Optional: Open VSX** (for VSCodium and Cursor). Run `npx ovsx publish` with a token from
   open-vsx.org.

## 4. Search engines and AI agents

- `robots.txt` allows all crawlers, including AI agents, on public pages and on `/api/programs`. It
  blocks `/api/`, `/profile` and `/programs`.
- `/profile` and `/programs` also send `noindex`.
- To keep AI **training** crawlers out while still allowing search, add rules for `GPTBot`,
  `Google-Extended` and `CCBot` in `web-explorer/app/robots.ts`.
- `/llms.txt` gives agents a short map of the site and the JSON API.
- After the domain is live, submit `https://<domain>/sitemap.xml` in Google Search Console and Bing
  Webmaster Tools. The owner does this step.
