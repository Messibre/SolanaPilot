/**
 * The demo provider: no AI and no network. It always returns the same small counter program, so
 * people can see the whole flow without a key. The build, tests, deploy and registry stay real.
 * Zero vscode imports allowed.
 */

import { DomainRefusalError } from "../../core/errors";
import type { LlmClient, LlmPurpose, LlmRequest, LlmResult } from "../types";

const NAME = "demo_counter";
const DESCRIPTION = "A counter that only its owner can increase.";

const LIB = `use anchor_lang::prelude::*;

declare_id!("11111111111111111111111111111111");

#[program]
pub mod demo_counter {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        let counter = &mut ctx.accounts.counter;
        counter.owner = ctx.accounts.owner.key();
        counter.value = 0;
        counter.bump = ctx.bumps.counter;
        Ok(())
    }

    pub fn increment(ctx: Context<Increment>) -> Result<()> {
        let counter = &mut ctx.accounts.counter;
        counter.value = counter.value.checked_add(1).ok_or(CounterError::Overflow)?;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(
        init,
        payer = owner,
        space = 8 + Counter::INIT_SPACE,
        seeds = [b"counter", owner.key().as_ref()],
        bump
    )]
    pub counter: Account<'info, Counter>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Increment<'info> {
    #[account(
        mut,
        seeds = [b"counter", owner.key().as_ref()],
        bump = counter.bump,
        has_one = owner
    )]
    pub counter: Account<'info, Counter>,
    pub owner: Signer<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct Counter {
    pub owner: Pubkey,
    pub value: u64,
    pub bump: u8,
}

#[error_code]
pub enum CounterError {
    #[msg("The counter cannot go any higher")]
    Overflow,
}
`;

const TESTS = `import * as anchor from "@anchor-lang/core";
import { expect } from "chai";
import idl from "../target/idl/demo_counter.json";

describe("demo_counter", () => {
  const provider = anchor.AnchorProvider.env();
  const program = new anchor.Program(idl as anchor.Idl, provider);
  const owner = provider.wallet.publicKey;
  const counterOf = (address: anchor.web3.PublicKey) =>
    anchor.web3.PublicKey.findProgramAddressSync([Buffer.from("counter"), address.toBuffer()], program.programId)[0];
  const counter = counterOf(owner);
  const read = async () => (await (program.account as any).counter.fetch(counter)).value.toNumber();

  it("starts at zero", async () => {
    await program.methods.initialize().accounts({ counter, owner }).rpc();
    expect(await read()).to.equal(0);
  });

  it("cannot be created twice", async () => {
    let failed = false;
    try {
      await program.methods.initialize().accounts({ counter, owner }).rpc();
    } catch {
      failed = true;
    }
    expect(failed).to.equal(true);
  });

  it("goes up by one", async () => {
    await program.methods.increment().accounts({ counter, owner }).rpc();
    expect(await read()).to.equal(1);
  });

  it("refuses a wallet that is not the owner", async () => {
    const stranger = anchor.web3.Keypair.generate();
    let failed = false;
    try {
      await program.methods.increment().accounts({ counter, owner: stranger.publicKey }).signers([stranger]).rpc();
    } catch {
      failed = true;
    }
    expect(failed).to.equal(true);
    expect(await read()).to.equal(1);
  });
});
`;

const APP = `import { web3 } from "@anchor-lang/core";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useCallback, useEffect, useState } from "react";
import { CLUSTER } from "./config";
import { useProgram } from "./program";

type CounterAccount = { value: { toString(): string } };

export default function App() {
  const program = useProgram();
  const owner = program?.provider.publicKey;
  const [value, setValue] = useState<string>();
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!program || !owner) return;
    const [address] = web3.PublicKey.findProgramAddressSync([new TextEncoder().encode("counter"), owner.toBytes()], program.programId);
    const info = await program.provider.connection.getAccountInfo(address);
    setValue(info ? program.coder.accounts.decode<CounterAccount>("counter", info.data).value.toString() : undefined);
  }, [program, owner]);

  useEffect(() => {
    load().catch((err: Error) => setMessage(err.message));
  }, [load]);

  async function send(name: "initialize" | "increment") {
    if (!program || !owner) return;
    setMessage("Waiting for your wallet");
    try {
      await program.methods[name]().accounts({ owner }).rpc();
      await load();
      setMessage("Done");
    } catch (err) {
      setMessage((err as Error).message);
    }
  }

  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 480, margin: "0 auto", padding: 24 }}>
      <h1>Demo counter</h1>
      <p>Network: {CLUSTER}</p>
      <WalletMultiButton />
      {program && (
        <section>
          <p>{value === undefined ? "You have no counter yet." : "Your counter is at " + value + "."}</p>
          <button type="button" onClick={() => send(value === undefined ? "initialize" : "increment")}>
            {value === undefined ? "Create my counter" : "Add one"}
          </button>
        </section>
      )}
      <p role="status">{message}</p>
    </main>
  );
}
`;

const ANSWERS: Partial<Record<LlmPurpose, unknown>> = {
  plan: {
    programName: NAME,
    description: DESCRIPTION,
    accounts: [{ name: "Counter", description: "Stores the owner and the current number", isMut: true, isSigner: false }],
    instructions: [
      { name: "initialize", description: "Creates a counter for the caller, starting at zero" },
      { name: "increment", description: "Adds one. Only the owner can do it" },
    ],
    risks: ["The number could overflow, so the program checks every addition."],
    needsHumanReview: false,
    uncertainty: "This is the demo. It always builds the same counter, whatever you ask for.",
  },
  generate: { programName: NAME, files: [{ path: `programs/${NAME}/src/lib.rs`, content: LIB }], needsHumanReview: false },
  tests: {
    testFiles: [{ path: `tests/${NAME}.ts`, content: TESTS }],
    coverage: ["initialize", "increment"].map((instructionName) => ({ instructionName, hasHappyPath: true, hasFailurePath: true })),
    needsHumanReview: false,
  },
  frontend: { files: [{ path: "app/src/App.tsx", content: APP }], needsHumanReview: false },
  review: {
    summary: "This is the demo's fixed text, not a real review. SolanaPilot's built-in checks did run.",
    findings: [],
    needsHumanReview: false,
  },
};

export const DEMO_PROGRAM_NAME = NAME;

/** The demo can only create its one program: it cannot change or repair code. */
export const isDemo = (client: Pick<LlmClient, "id">): boolean => client.id === "mock";

export class DemoClient implements LlmClient {
  public readonly id = "mock" as const;

  public generate(req: LlmRequest): Promise<LlmResult> {
    const answer = req.purpose ? ANSWERS[req.purpose] : undefined;
    if (req.purpose === "chat" || req.purpose === undefined) return Promise.resolve(this.result(CHAT_ANSWER));
    if (answer === undefined) {
      return Promise.reject(new DomainRefusalError("The demo cannot do this. Choose an AI provider and add a key."));
    }
    return Promise.resolve(this.result(JSON.stringify(answer)));
  }

  public healthCheck(): Promise<void> {
    return Promise.resolve();
  }

  private result(text: string): LlmResult {
    return { text, provider: this.id, model: "demo", usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
  }
}

const CHAT_ANSWER =
  "This is the demo, so there is no AI behind this answer. Ask me to create a program and I will build a small counter with you, or choose an AI provider and add a key.";
