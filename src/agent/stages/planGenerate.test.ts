/**
 * Unit tests for PLAN and GENERATE pipeline stages.
 * Tests scripted mock provider, malformed output, path traversal, oversized files, and overwrite guards.
 */

import { describe, it, expect } from "vitest";
import { MockLlmClient } from "../../ai/providers/mock";
import { planStage, type PlanOutput } from "./plan";
import { generateStage } from "./generate";
import { SchemaViolationError, ToolRefusedError } from "../../core/errors";

const MOCK_WORKSPACE = process.platform === "win32" ? "C:\\mock\\workspace" : "/mock/workspace";

describe("Stage: PLAN", () => {
  it("produces valid structured plan on happy path with MockLlmClient", async () => {
    const validPlan = {
      programName: "solana_vault",
      description: "A secure vault program for hackathon deposits",
      accounts: [
        { name: "Vault", description: "State account for vault balances", isMut: true, isSigner: false },
        { name: "Authority", description: "Vault admin signer", isMut: true, isSigner: true },
      ],
      instructions: [
        { name: "initialize", description: "Creates a new vault PDA" },
        { name: "deposit", description: "Deposits funds into vault" },
      ],
      risks: ["Missing signer check on withdraw", "Arithmetic overflow in deposit"],
      needsHumanReview: false,
    };

    const client = new MockLlmClient().enqueueResponse(JSON.stringify(validPlan));

    const plan = await planStage({
      client,
      userPrompt: "Build a secure vault program with deposits",
    });

    expect(plan.programName).toBe("solana_vault");
    expect(plan.description).toContain("vault");
    expect(plan.accounts.length).toBe(2);
    expect(plan.instructions.length).toBe(2);
    expect(plan.risks.length).toBe(2);
    expect(plan.needsHumanReview).toBe(false);
  });

  it("fails with SchemaViolationError when programName is not valid snake_case", async () => {
    const invalidPlan = {
      programName: "SolanaVaultProgram", // Invalid PascalCase
      description: "Vault description",
      accounts: ["Vault"],
      instructions: ["initialize"],
      risks: [],
      needsHumanReview: false,
    };

    // Client returns invalid plan twice (initial + 1 repair attempt)
    const client = new MockLlmClient()
      .enqueueResponse(JSON.stringify(invalidPlan))
      .enqueueResponse(JSON.stringify(invalidPlan));

    await expect(
      planStage({
        client,
        userPrompt: "Build a vault",
        maxRepairs: 1,
      })
    ).rejects.toThrow(SchemaViolationError);
  });

  it("fails with SchemaViolationError when accounts array is empty", async () => {
    const invalidPlan = {
      programName: "empty_vault",
      description: "Vault description",
      accounts: [], // Empty accounts rejected
      instructions: ["initialize"],
      risks: [],
      needsHumanReview: false,
    };

    const client = new MockLlmClient()
      .enqueueResponse(JSON.stringify(invalidPlan))
      .enqueueResponse(JSON.stringify(invalidPlan));

    await expect(
      planStage({
        client,
        userPrompt: "Build an empty vault",
        maxRepairs: 1,
      })
    ).rejects.toThrow(SchemaViolationError);
  });
});

describe("Stage: GENERATE", () => {
  const samplePlan: PlanOutput = {
    programName: "token_locker",
    description: "Lock tokens until timestamp",
    accounts: [{ name: "Locker", isMut: true, isSigner: false }],
    instructions: [{ name: "lock", description: "locks tokens" }],
    risks: ["Timestamp manipulation"],
    needsHumanReview: false,
  };

  it("produces validated files on happy path", async () => {
    const validGeneration = {
      programName: "token_locker",
      files: [
        {
          path: "programs/token_locker/src/lib.rs",
          content: "use anchor_lang::prelude::*;\n\ndeclare_id!(\"11111111111111111111111111111111\");",
        },
      ],
      needsHumanReview: false,
    };

    const client = new MockLlmClient().enqueueResponse(JSON.stringify(validGeneration));

    const output = await generateStage({
      client,
      workspaceRoot: MOCK_WORKSPACE,
      plan: samplePlan,
    });

    expect(output.programName).toBe("token_locker");
    expect(output.files.length).toBe(1);
    expect(output.files[0].path).toBe("programs/token_locker/src/lib.rs");
  });

  it("rejects path traversal in file paths (relativeWorkspacePathSchema)", async () => {
    const traversalGeneration = {
      programName: "token_locker",
      files: [
        {
          path: "../outside/evil.rs",
          content: "// malicious file",
        },
      ],
      needsHumanReview: false,
    };

    const client = new MockLlmClient()
      .enqueueResponse(JSON.stringify(traversalGeneration))
      .enqueueResponse(JSON.stringify(traversalGeneration));

    await expect(
      generateStage({
        client,
        workspaceRoot: MOCK_WORKSPACE,
        plan: samplePlan,
      })
    ).rejects.toThrow(SchemaViolationError);
  });

  it("rejects forbidden files in deny list via resolveInWorkspace (e.g. .git/config)", async () => {
    const forbiddenGeneration = {
      programName: "token_locker",
      files: [
        {
          path: ".git/config",
          content: "[core]\nrepositoryformatversion = 0",
        },
      ],
      needsHumanReview: false,
    };

    const client = new MockLlmClient().enqueueResponse(JSON.stringify(forbiddenGeneration));

    await expect(
      generateStage({
        client,
        workspaceRoot: MOCK_WORKSPACE,
        plan: samplePlan,
      })
    ).rejects.toThrow(ToolRefusedError);
  });

  it("rejects keypair and id.json files via resolveInWorkspace", async () => {
    const keypairGeneration = {
      programName: "token_locker",
      files: [
        {
          path: "target/deploy/my_program-keypair.json",
          content: "[1,2,3]",
        },
      ],
      needsHumanReview: false,
    };

    const client = new MockLlmClient().enqueueResponse(JSON.stringify(keypairGeneration));

    await expect(
      generateStage({
        client,
        workspaceRoot: MOCK_WORKSPACE,
        plan: samplePlan,
      })
    ).rejects.toThrow(ToolRefusedError);
  });

  it("rejects oversized single file content (> 1MB)", async () => {
    const oversizedContent = "a".repeat(1_000_001);
    const oversizedGeneration = {
      programName: "token_locker",
      files: [
        {
          path: "programs/token_locker/src/lib.rs",
          content: oversizedContent,
        },
      ],
      needsHumanReview: false,
    };

    const client = new MockLlmClient()
      .enqueueResponse(JSON.stringify(oversizedGeneration))
      .enqueueResponse(JSON.stringify(oversizedGeneration));

    await expect(
      generateStage({
        client,
        workspaceRoot: MOCK_WORKSPACE,
        plan: samplePlan,
      })
    ).rejects.toThrow(SchemaViolationError);
  });

  it.each(["Anchor.toml", "programs/token_locker/Cargo.toml", "programs/token_locker/build.rs", "package.json", ".cargo/config.toml", "programs/other/src/lib.rs"])(
    "refuses %s, because SolanaPilot writes everything except the program's own Rust files",
    async (file) => {
      const answer = { programName: "token_locker", files: [{ path: file, content: "x" }], needsHumanReview: false };
      const client = new MockLlmClient().enqueueResponse(JSON.stringify(answer));
      await expect(generateStage({ client, workspaceRoot: MOCK_WORKSPACE, plan: samplePlan })).rejects.toThrow(ToolRefusedError);
    }
  );

  it("needs lib.rs for a new program", async () => {
    const answer = { programName: "token_locker", files: [{ path: "programs/token_locker/src/state.rs", content: "x" }], needsHumanReview: false };
    const client = new MockLlmClient().enqueueResponse(JSON.stringify(answer));
    await expect(generateStage({ client, workspaceRoot: MOCK_WORKSPACE, plan: samplePlan })).rejects.toThrow(/lib\.rs/);
  });

  it("rejects when generated programName does not match plan programName", async () => {
    const mismatchedGeneration = {
      programName: "different_program",
      files: [
        {
          path: "programs/different_program/src/lib.rs",
          content: "// code",
        },
      ],
      needsHumanReview: false,
    };

    const client = new MockLlmClient().enqueueResponse(JSON.stringify(mismatchedGeneration));

    await expect(
      generateStage({
        client,
        workspaceRoot: MOCK_WORKSPACE,
        plan: samplePlan,
      })
    ).rejects.toThrow(/does not match plan programName/);
  });
});
