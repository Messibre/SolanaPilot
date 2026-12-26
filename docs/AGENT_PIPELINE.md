# One run

`runProgram` in [`src/agent/run.ts`](../src/agent/run.ts) does everything from an idea to a registered program. The panel,
the commands and the end-to-end tests all call it. There is no second path.

```mermaid
stateDiagram-v2
    [*] --> PLAN
    PLAN --> GENERATE
    GENERATE --> VALIDATE
    VALIDATE --> WRITE: files are shown
    WRITE --> BUILD: you agree
    BUILD --> FIX: build fails, at most 3 times
    FIX --> BUILD: you agree to the change
    BUILD --> TEST: build works
    TEST --> REVIEW
    REVIEW --> AWAIT_DEPLOY_CONFIRM
    AWAIT_DEPLOY_CONFIRM --> DEPLOY: you agree
    AWAIT_DEPLOY_CONFIRM --> DONE: not now
    DEPLOY --> REGISTER: you agree
    DEPLOY --> DONE: not now
    REGISTER --> DONE
```

Every state can also end in `FAILED` or `CANCELLED`. The allowed changes are in `src/agent/pipeline.ts`.

## Who does what

| Step | File | What it does | Done when |
|---|---|---|---|
| Plan | `stages/plan.ts` | Asks the AI for name, accounts, instructions and risks | The answer fits its schema |
| Files | `writeFlow.ts` | Asks for the Rust source. `Cargo.toml`, `Anchor.toml` and the rest come from fixed templates, never from the AI. Creates the program's address | You agreed and the files are on disk |
| Build | `buildFlow.ts` | Runs `anchor build`. On an error the AI proposes a patch, and you see it as a diff | `target/deploy/<name>.so` and the IDL exist, and `declare_id!`, `Anchor.toml` and the keypair have the same address |
| Tests | `checkFlow.ts`, `testRunner.ts` | Writes the tests after your yes, starts a private validator with a throwaway wallet, runs them | Real results are shown. Failed tests do not stop the run, they stop the deploy |
| Review | `checkFlow.ts`, `stages/review.ts` | Built-in checks, then the AI | Findings are shown |
| Deploy | `deployFlow.ts`, `src/deploy/` | Checks the network by its genesis hash, shows wallet, balance and cost, deploys | The program was read back from the network |
| Register | `deployFlow.ts`, `src/registry/` | Signs one transaction | It is confirmed and the entry was read back |

Every step reads the program from disk, so tests and review see the fixed code.

## Other starts

- **Change a program:** when the folder has a program that SolanaPilot wrote, a request changes it.
- **Deploy Program** builds, runs the tests that are in `tests/` again, checks and deploys what is in the folder. It works without an AI key and then says that the AI review is missing.
- A build that fails because something could not be downloaded stops the run. The AI is not asked, because the code is not the reason.
- **The demo** can only create its one program. Asked again, it goes on with the program in the folder. It refuses to change or fix code.
- A network without the registry, such as your own local one, ends the run after the deploy and says so.
- **Try again** goes on with the files that are written. It does not ask the AI for new ones.
- When the folder has several programs, the one named in the text counts, then the one of the last run.
- **Register Program** only registers a program that your wallet has deployed. If it is registered already, nothing is sent. If another wallet registered it, you are asked before the entry becomes yours.
- **Create Web App** writes a small React app into `app/`.

## Limits

One run at a time. `budgets.maxSteps` and `budgets.maxTokens` end a run that asks the AI too often. A first build may take 30 minutes, then it is stopped.
**Stop** ends the AI request and every program the run started.

**Save Report of the Last Run** writes what happened as JSON: files, fixes, tests, findings, addresses and transactions. No keys, no code.
