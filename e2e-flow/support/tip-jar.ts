/** The answers of the scripted AI. The first code has a real compile error, so one real fix round is needed. */

const LIB = "programs/tip_jar/src/lib.rs";
const BROKEN = "jar.total = jar.total.checked_add(amount);";
const FIXED = "jar.total = jar.total.checked_add(amount).ok_or(TipError::TooMuch)?;";

const SOURCE = `use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

declare_id!("11111111111111111111111111111111");

#[program]
pub mod tip_jar {
    use super::*;

    pub fn open(ctx: Context<Open>) -> Result<()> {
        let jar = &mut ctx.accounts.jar;
        jar.owner = ctx.accounts.owner.key();
        jar.total = 0;
        jar.bump = ctx.bumps.jar;
        Ok(())
    }

    pub fn tip(ctx: Context<Tip>, amount: u64) -> Result<()> {
        require!(amount > 0, TipError::Nothing);
        let accounts = Transfer { from: ctx.accounts.giver.to_account_info(), to: ctx.accounts.jar.to_account_info() };
        transfer(CpiContext::new(ctx.accounts.system_program.key(), accounts), amount)?;
        let jar = &mut ctx.accounts.jar;
        ${BROKEN}
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Open<'info> {
    #[account(init, payer = owner, space = 8 + Jar::INIT_SPACE, seeds = [b"jar", owner.key().as_ref()], bump)]
    pub jar: Account<'info, Jar>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Tip<'info> {
    #[account(mut, seeds = [b"jar", jar.owner.as_ref()], bump = jar.bump)]
    pub jar: Account<'info, Jar>,
    #[account(mut)]
    pub giver: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[account]
#[derive(InitSpace)]
pub struct Jar {
    pub owner: Pubkey,
    pub total: u64,
    pub bump: u8,
}

#[error_code]
pub enum TipError {
    #[msg("Give at least one lamport")]
    Nothing,
    #[msg("The jar is full")]
    TooMuch,
}
`;

const TESTS = `import * as anchor from "@anchor-lang/core";
import { expect } from "chai";
import idl from "../target/idl/tip_jar.json";

describe("tip_jar", () => {
  const provider = anchor.AnchorProvider.env();
  const program = new anchor.Program(idl as anchor.Idl, provider);
  const owner = provider.wallet.publicKey;
  const [jar] = anchor.web3.PublicKey.findProgramAddressSync([Buffer.from("jar"), owner.toBuffer()], program.programId);
  const total = async () => (await (program.account as any).jar.fetch(jar)).total.toNumber();

  it("opens an empty jar", async () => {
    await program.methods.open().accounts({ jar, owner }).rpc();
    expect(await total()).to.equal(0);
  });

  it("takes a tip", async () => {
    const before = await provider.connection.getBalance(jar);
    await program.methods.tip(new anchor.BN(5000)).accounts({ jar, giver: owner }).rpc();
    expect(await total()).to.equal(5000);
    expect((await provider.connection.getBalance(jar)) - before).to.equal(5000);
  });

  it("refuses an empty tip", async () => {
    let message = "";
    try {
      await program.methods.tip(new anchor.BN(0)).accounts({ jar, giver: owner }).rpc();
    } catch (err) {
      message = String(err);
    }
    expect(message).to.contain("Give at least one lamport");
  });
});
`;

export const DESCRIPTION = "A tip jar that counts every lamport people give.";
export const FIXED_LINE = FIXED;

export const TIP_JAR = {
  plan: {
    programName: "tip_jar",
    description: DESCRIPTION,
    accounts: [{ name: "Jar", description: "Holds the tips and their total", isMut: true, isSigner: false }],
    instructions: [
      { name: "open", description: "Opens a jar for the caller" },
      { name: "tip", description: "Moves SOL from the giver into the jar" },
    ],
    risks: ["Nobody can take the money out yet, not even the owner."],
    needsHumanReview: false,
  },
  generate: { programName: "tip_jar", files: [{ path: LIB, content: SOURCE }], needsHumanReview: false },
  fix: { patches: [{ file: LIB, search: BROKEN, replace: FIXED, explanation: "checked_add returns an Option" }], needsHumanReview: false },
  tests: {
    testFiles: [{ path: "tests/tip_jar.ts", content: TESTS }],
    coverage: ["open", "tip"].map((instructionName) => ({ instructionName, hasHappyPath: true, hasFailurePath: instructionName === "tip" })),
    needsHumanReview: false,
  },
  review: {
    summary: "The program is small and checks its numbers.",
    findings: [{ severity: "low", location: "tip", issue: "Tips cannot be taken out", suggestion: "Add a withdraw instruction for the owner" }],
    needsHumanReview: false,
  },
};

/** The same program, already correct, for runs that are about something else. */
export const GOOD_TIP_JAR = {
  ...TIP_JAR,
  generate: { ...TIP_JAR.generate, files: [{ path: LIB, content: SOURCE.replace(BROKEN, FIXED) }] },
};
