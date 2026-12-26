# What is proven

Only things that were run and seen working are listed as proven. Older versions of this file called work done that was
not. They are in the git history and no longer count.

## Proven on Linux, 2026-12-24

| What | How |
|---|---|
| Idea, files, build, real fix, real tests, review, deploy, register, explorer, My Programs | `npm run e2e:flow`, `flow.spec.ts`: packaged extension, clean VS Code profile, local network |
| Failures are told as failures, a stop leaves nothing running | `npm run e2e:flow`, `failures.spec.ts` |
| The rules behind it | `npm run verify` in the root and in `web-explorer` |
| The panel at 300 and 500 px, light, dark, high contrast, keyboard | `npm run e2e:webview` |
| The website with a real database: every page at 360, 768 and 1440 px, light and dark, WCAG 2.2 AA rules of axe | `npm run e2e` in `web-explorer` |
| The registry program | `anchor test` on a local validator |

## Not proven

- **Real AI answers.** No key and no Ollama were available. Requests to Gemini, Anthropic, OpenAI, OpenRouter and Ollama are tested only against
  prepared answers. How often a real model writes a program that builds is unknown.
- **Devnet.** It could not be reached from the test machine. Everything ran on a local validator. The registry program of this branch is newer than the one on devnet, and nobody has put it there.
- **Windows and macOS.** On Windows, CI passed the unit tests and the start of the extension. Building and deploying a program there is not tested. The Solana tools need WSL there. Nothing was tested on macOS.
- **GitHub Actions.** The checks ran and passed, the full flow too. The job that upgrades devnet has not run in its new version.
- **GitHub sign-in** with a real GitHub app, and **real browser wallets** (Phantom, Solflare, Backpack).
- **Search engines and social networks.** Sitemap, tags and share images are tested as files. Nobody saw yet how Google or a chat app shows them.
- **Safari, Firefox and real phones.** The tests use Chromium.
- **Screen readers.** The rules are checked by axe and the keyboard paths by tests. Nobody listened to it yet.

## Known limits

They are listed in [SECURITY.md](SECURITY.md#known-limits). The most important one: on the deployed registry, anyone can register any program ID.
