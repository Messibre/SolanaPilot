# Go-live checklist: Vercel, VS Code, Marketplace

Written 2026-12-09 for `feat/refactor`. Each step names who does it. Nothing here was done
automatically: Vercel, GitHub OAuth, the Marketplace publisher and all keys belong to the owner.

## 0. Devnet program: CI did not deploy

The `Deploy Registry Program to Devnet` workflow shows green, but run 48326071405 did not deploy.
The deploy step failed with `solana: command not found` on the runner, because `$(solana address)`
inside the double-quoted `docker run` string runs on the host, not in the container. The job still
passed. The verify step printed nothing.

A program **does** exist on devnet at `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa`
(executable, upgradeable loader) from an earlier deploy, with **0 registered programs**. It was
checked with `getAccountInfo` and `getProgramAccounts` on 2026-12-09. Whether that binary matches the
current `programs/registry` source is not verified.

To make CI really deploy, three changes are needed:
- Escape `\$(solana address)` in the workflow, so it runs inside the container.
- Store a funded devnet deployer keypair as a GitHub secret. A fresh `solana-keygen new` has 0 SOL
  and cannot pay for a deploy.
- Store the program's upgrade-authority keypair as a secret too, so `anchor deploy` upgrades
  `HsgU4d…` instead of creating a new address.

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
| `AUTH_SECRET` | output of `npx auth secret` (or 32 random bytes, base64) | Secret. Changing it signs everyone out. |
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
- `https://<domain>/api/ready` should return 200; it shows the database is reachable.
- The home page lists programs, or shows the empty state while the registry has none.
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
3. Agent mode, with a real provider and a real `cargo` (Rust plus Anchor installed). This is the
   one part of P-001 that has never been run for real. Check that the pipeline panel shows each
   stage and that **Cancel run** stops it.
4. Run `Generate Smart Contract`, then `Deploy to Devnet`. This needs the Solana CLI and a funded
   devnet wallet. Afterwards the program should appear in the web explorer.

## 3. Publish to the VS Code Marketplace

1. **Publisher.** `package.json` says `"publisher": "solanapilot-dev"`. Create that publisher at
   <https://marketplace.visualstudio.com/manage> while signed in with a Microsoft account. If the ID
   is taken, change `publisher` in `package.json` to the one you get.
2. **Token.** At <https://dev.azure.com> → User settings → Personal access tokens, create a token for
   **All accessible organizations** with the scope **Marketplace → Manage**. Keep it out of the repo.
3. **Log in and publish.** `vsce login` asks for the token in the terminal:

```powershell
npx vsce login solanapilot-dev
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
   - Consider hiding the five `(Legacy)` `solanaCopilot.*` commands from the Command Palette before
     the first public release.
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
