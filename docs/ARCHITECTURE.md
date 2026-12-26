# Architecture

```mermaid
flowchart LR
    subgraph Computer["Your computer"]
        Panel["Panel (media/)"] <--> Session["Session (src/chat/)"]
        Session --> Run["Run (src/agent/)"]
        Run --> AI["AI client (src/ai/)"]
        Run --> Files["Files (src/security/safeWrite.ts)"]
        Run --> Tools["Tools (src/exec/)"]
        Run --> Deploy["Network (src/deploy/, src/registry/)"]
    end
    AI --> Provider["The provider you chose"]
    Deploy --> Program["Your program on devnet"]
    Deploy --> Registry["Registry program on devnet"]
    subgraph Site["Web explorer (web-explorer/)"]
        Server["Next.js server"] --> DB[("Postgres")]
        Browser["Pages"] --> Server
    end
    Server --> Registry
```

The extension and the website share no server. The registry on devnet is the only connection between them.

## Extension (`src/`)

| Folder | Contains | May use `vscode` |
|---|---|---|
| `core/` | Settings schema, typed errors, limits of the registry, logger | no |
| `security/` | Path rules, the one write function, address rules, redaction, screening of project files | no |
| `ai/` | Providers, models, retries and fallback, answers checked against schemas | no |
| `agent/` | One run and its steps. It asks and reports through `RunHost` | no |
| `exec/` | Starts tools without a shell, with known arguments, a clean environment, time limits and stop | no |
| `project/` | Fixed project files, program address, changes to show | no |
| `deploy/` | Network and wallet, cost, deploy, reading back | no |
| `registry/` | The client of the registry program | no |
| `chat/` | Panel, session, messages to and from the page | `panel.ts` only |
| `vscodeAdapters/` | Secret storage, settings, diffs, logs | yes |

`npm run check:boundaries` fails when `core`, `security`, `ai` or `agent` import `vscode`.

The page in the panel is plain JavaScript modules and three style sheets in `media/`, without a bundler. It is untrusted. Every message from it is checked by a schema in `src/chat/protocol.ts`, and it can only start
actions from a fixed list. One run is described in [AGENT_PIPELINE.md](AGENT_PIPELINE.md).

## Registry program (`programs/registry/`)

One account per program, at an address made from the program's ID. It stores name, description, instruction count, version,
the wallet that registered it, dates and a deployment count. See [CONTRACT.md](CONTRACT.md). The same IDL is in `idl/` (extension) and
`web-explorer/lib/idl.json`. `npm run check:idl-sync` fails when they differ.

## Web explorer (`web-explorer/`)

Next.js with Auth.js and Prisma.

- **Registry:** only the server talks to Solana. One read serves all visitors for 30 seconds. When the network does not answer, the
  last good read is shown with its time. The server checks by genesis hash that the RPC is the right network.
- **Sign-in:** with a Solana wallet (a signed text with a one-time number) or GitHub. A user can link both. The database stores users,
  their sign-in methods and used one-time numbers, nothing else.
- **My Programs** lists the entries registered by the wallets linked to the signed-in user.

Risks and protections of all parts: [SECURITY.md](SECURITY.md). Decisions: [adr/](adr/).
