import { describe, expect, it } from "vitest";
import { describeState, judgeEntry, type ProgramState } from "./facts";

const A = "AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9";
const B = "9hSR6S7WPtxmTojgo6GG3k4yDPecgJY292j7xrsUGWBu";
const controlledBy = (address: string): ProgramState => ({ kind: "deployed", control: { kind: "address", address } });

describe("what a visitor is told about an entry", () => {
  it("confirms an entry only when the same wallet controls the program", () => {
    expect(judgeEntry(controlledBy(A), A).tone).toBe("good");
    const others: ProgramState[] = [
      controlledBy(B),
      { kind: "deployed", control: { kind: "nobody" } },
      { kind: "deployed", control: { kind: "unknown" } },
      { kind: "closed" },
      { kind: "missing" },
      { kind: "not_a_program" },
      { kind: "unknown" },
    ];
    for (const state of others) expect(judgeEntry(state, A).tone, state.kind).not.toBe("good");
  });

  it("warns when another address controls the program, and says why it matters", () => {
    const verdict = judgeEntry(controlledBy(B), A);
    expect(verdict.tone).toBe("problem");
    expect(verdict.text).toContain("did not check older entries");
    expect(verdict.text).toContain("take over");
    expect(describeState(controlledBy(B), A).isRegistrant).toMatch(/^No/);
  });

  it("says unknown, not no, when the network does not answer", () => {
    expect(describeState({ kind: "unknown" }, A)).toEqual({ exists: "Unknown", canChange: "Unknown", isRegistrant: "Unknown" });
    expect(judgeEntry({ kind: "unknown" }, A).tone).toBe("open");
  });
});
