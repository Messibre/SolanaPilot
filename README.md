# SolanaPilot

Describe a Solana program in your own words. SolanaPilot writes it, builds it, tests it, and puts it on
**devnet**, Solana's free test network. You see and approve every step. It never uses mainnet.

It has three parts:

- a **VS Code extension** that does the work,
- a **registry**, a program on devnet that lists what people built,
- a **web explorer** where everyone can find it. No public address is known to this repository yet. You can
  [run it yourself](web-explorer/README.md).

> Read the code before you trust it. AI makes mistakes. A program from SolanaPilot is a good start for a
> hackathon, not a finished product for real money.
>
> What was tested: the whole path on a local Solana network, with prepared AI answers. Not tested yet: a deploy to
> devnet, and how good the answers of real AI models are. See [docs/READINESS.md](docs/READINESS.md).

## Start

### 1. Install the tools

| Tool | Version | Check |
|---|---|---|
| Node.js | 22 or newer | `node --version` |
| Rust | 1.89 or newer | `cargo --version` |
| Solana CLI (Agave) | 4.1 or newer | `solana --version` |
| Anchor | 1.2.2 | `anchor --version` |

Follow the [Anchor installation guide](https://www.anchor-lang.com/docs/installation). On Windows, use
[WSL](https://code.visualstudio.com/docs/remote/wsl): the Solana tools need it.

You also need a wallet for deploys. If `solana address` shows an error instead of an address, create one:

```bash
solana-keygen new
```

### 2. Install the extension

It is not in the Marketplace yet, so build the package yourself:

```bash
git clone https://github.com/Messibre/SolanaPilot.git
cd SolanaPilot
npm ci
npm run package
code --install-extension solanapilot-1.0.0.vsix
```

### 3. Set it up

Open an empty folder in VS Code and trust it. Click the compass in the side bar, or press `Ctrl+Alt+S`
(`Cmd+Alt+S` on a Mac). The panel leads you through three steps:

1. **Choose an AI.** No key yet? Choose the demo. It uses no AI and always builds the same small counter,
   but the build, the tests and the deploy are real.
2. **Add your key.** It is kept in your system's secret storage and sent only to that provider.
3. **Check your tools.** The panel says what is missing.

### 4. Build something

Type an idea, for example *A tip jar where only the owner can take out the money*. Then:

| Step | What happens | You decide |
|---|---|---|
| Plan | The AI writes down accounts, instructions and risks | |
| Files | You see every file with its changes | Write them? |
| Build | `anchor build`. If it fails, the AI suggests a fix, at most 3 times | Run it? Apply each fix? |
| Tests | The AI writes tests. They run on a private local network | Write and run them? |
| Review | Built-in checks and the AI look for security problems | Continue if there are serious ones? |
| Deploy | Shows network, wallet, balance and cost | Deploy? |
| Register | Adds the program to the public registry | Register? |

The first build takes a few minutes. You can stop at any time. No free SOL? Get some at
[faucet.solana.com](https://faucet.solana.com).

#### Without devnet

When devnet or its faucet does not answer, use a Solana network on your own computer. Set `solanaPilot.deploy.cluster` to
`localnet` in the VS Code settings, and run these in two terminals:

```bash
solana-test-validator
```

```bash
solana airdrop 10 --url http://127.0.0.1:8899
```

Your local network has no registry, so the last step is left out and the program is not in the explorer.

Already have an Anchor program that SolanaPilot wrote? Use the commands **Deploy Program**, **Register Program** and
**Create Web App**. All commands start with `SolanaPilot:`.

## AI providers

Google Gemini, Anthropic Claude, OpenAI, OpenRouter, Ollama on your own computer, or your own server
(command **SolanaPilot: Choose AI Provider and Model**). The model names are in one file, [`src/ai/models.ts`](src/ai/models.ts). More in [docs/PROVIDERS.md](docs/PROVIDERS.md).

## Work on SolanaPilot

```bash
npm run verify      # types, lint, rules and unit tests of the extension
npm run e2e:flow    # the whole product, from an idea to the explorer
```

`e2e:flow` installs the packaged extension in a clean VS Code, builds, fixes, tests, deploys and registers a program on
a local network, and finds it in the web explorer. Only the AI's answers are prepared. What it needs, and all other checks:
[docs/TESTING.md](docs/TESTING.md).

| Read | About |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the parts fit together |
| [docs/AGENT_PIPELINE.md](docs/AGENT_PIPELINE.md) | What one run does, step by step |
| [docs/SECURITY.md](docs/SECURITY.md) | What is protected, how, and what is not |
| [docs/READINESS.md](docs/READINESS.md) | What is proven, and what is not |
| [docs/CONTRACT.md](docs/CONTRACT.md) | The registry program |
| [web-explorer/README.md](web-explorer/README.md) | The website |
| [docs/release/rollback.md](docs/release/rollback.md) | How to go back |
| [CHANGELOG.md](CHANGELOG.md) | What changed |

MIT license.
