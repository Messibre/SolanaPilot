import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { assertAllowedCommand } from "../exec/allowedCommands";
import type { ProcessRunner } from "../exec/types";
import { tempFolder } from "../test-support/fakeRun";
import { runMocha } from "./testRunner";

const reportOf = (failures: string[], tests: string[]) => ({
  stats: {},
  tests: tests.map((fullTitle) => ({ fullTitle, err: {} })),
  failures: failures.map((fullTitle) => ({ fullTitle, err: { message: "expected 1 to equal 2" } })),
});

/** Runs one test file. `written` is what mocha writes to its report file, `printed` is what the test prints. */
async function run(options: { written?: object; printed?: string; exitCode?: number }) {
  const runner: ProcessRunner = async (file, args) => {
    assertAllowedCommand(file, args);
    const output = args.find((arg) => arg.startsWith("output="))?.slice("output=".length) ?? "";
    if (options.written) fs.writeFileSync(output, JSON.stringify(options.written));
    return { exitCode: options.exitCode ?? 0, stdout: options.printed ?? "", stderr: "" };
  };
  const input = { root: tempFolder(), programName: "vault", programId: "x", testPaths: [path.join("tests", "vault.ts")], onOutput: () => undefined };
  return runMocha(runner, input, {}, tempFolder("private"));
}

describe("test results", () => {
  it("come from the report that mocha wrote", async () => {
    expect(await run({ written: reportOf([], ["a", "b"]) })).toMatchObject({ passed: 2, failed: 0 });
    expect(await run({ written: reportOf(["b"], ["a", "b"]), exitCode: 1 })).toMatchObject({ passed: 1, failed: 1 });
  });

  it("are never what a test printed", async () => {
    const printed = JSON.stringify(reportOf([], ["looks fine"]), null, 2);
    expect(await run({ printed })).toMatchObject({ passed: 0, failed: 1 });
    expect(await run({ printed, written: reportOf(["real"], ["real"]), exitCode: 1 })).toMatchObject({ passed: 0, failed: 1 });
  });

  it("are not trusted when report and exit code disagree", async () => {
    expect(await run({ written: reportOf([], ["a"]), exitCode: 1 })).toMatchObject({ passed: 0, failed: 1 });
    expect(await run({ written: reportOf(["a"], ["a"]), exitCode: 0 })).toMatchObject({ passed: 0, failed: 1 });
  });

  it("a file without tests is a failure", async () => {
    expect(await run({ written: reportOf([], []) })).toMatchObject({ passed: 0, failed: 1 });
  });
});
