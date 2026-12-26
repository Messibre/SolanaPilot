import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { RunCancelledError, ToolCrashedError, ToolRefusedError } from "../core/errors";
import { tempFolder, WALLET } from "../test-support/fakeRun";
import { assertAllowedCommand } from "./allowedCommands";
import { buildChildEnv } from "./childEnv";
import { runProcess, startProcess } from "./processRunner";
import { resolveExecutable, ToolNotFoundError } from "./resolveExecutable";
import { checkTools } from "./toolCheck";

describe("allowed commands", () => {
  it.each([
    ["cargo", ["check", "--config", 'build.rustc-wrapper="/tmp/evil"']],
    ["cargo", ["run"]],
    ["anchor", ["deploy"]],
    ["anchor", ["build", "-p", "--provider.cluster=mainnet"]],
    ["anchor", ["build", "-p", "a", "--", "--config", "x"]],
    ["solana", ["transfer", WALLET, "1"]],
    ["solana", ["config", "set", "--url", "m"]],
    ["solana", ["address", "-k", "--help"]],
    ["npm", ["install"]],
    ["npm", ["install", "evil-package"]],
    ["node", ["-e", "1"]],
    ["sh", ["-c", "true"]],
    ["constructor", []],
  ])("refuses %s %j", (file, args) => {
    expect(() => assertAllowedCommand(file, args)).toThrow(ToolRefusedError);
  });

  it("allows the commands a run needs", () => {
    expect(() => assertAllowedCommand("anchor", ["build", "-p", "my_vault"])).not.toThrow();
    expect(() => assertAllowedCommand("solana", ["address", "-k", "C:\\my wallet\\id.json"])).not.toThrow();
  });
});

describe("the environment of a command", () => {
  it("does not contain the user's keys", () => {
    const env = buildChildEnv({ PATH: "/bin", HOME: "/home/me", GEMINI_API_KEY: "k", AWS_SECRET_ACCESS_KEY: "s", RUSTC_WRAPPER: "/tmp/evil", NODE_OPTIONS: "--require x" });
    expect(env).toMatchObject({ PATH: "/bin", HOME: "/home/me" });
    for (const name of ["GEMINI_API_KEY", "AWS_SECRET_ACCESS_KEY", "RUSTC_WRAPPER", "NODE_OPTIONS"]) expect(env).not.toHaveProperty(name);
  });
});

describe("finding a tool", () => {
  it("never takes a program from the project folder", () => {
    const root = tempFolder();
    fs.writeFileSync(path.join(root, "anchor"), "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(root, "anchor.exe"), "", { mode: 0o755 });
    for (const PATH of [root, ".", ""]) {
      expect(() => resolveExecutable("anchor", { env: { PATH, HOME: root }, platform: process.platform, workspaceRoot: root })).toThrow(ToolNotFoundError);
    }
  });
});

describe("tool check", () => {
  const tools = async (anchor: string) =>
    checkTools(async (file) => {
      if (anchor === "" && file === "anchor") throw new ToolNotFoundError(file);
      return { exitCode: 0, stdout: file === "anchor" ? anchor : `${file} 22.1.0`, stderr: "" };
    }, ".");
  it("reports a missing or old Anchor", async () => {
    const anchorOf = async (output: string) => (await tools(output)).find((tool) => /anchor/i.test(tool.name));
    expect((await anchorOf("anchor-cli 1.2.2"))?.ok).toBe(true);
    expect((await anchorOf("anchor-cli 0.31.0"))?.ok).toBe(false);
    expect((await anchorOf(""))?.ok).toBe(false);
  });

  it("does not accept versions that the README calls too old", async () => {
    const versions: Record<string, string> = { cargo: "cargo 1.60.0 (d1fd9fe2c 2022-03-01)", solana: "solana-cli 1.18.26 (src:0; feat:1)", node: "v16.20.2", npm: "8.19.4", anchor: "anchor-cli 1.2.2" };
    const checked = await checkTools(async (file) => ({ exitCode: 0, stdout: versions[file] ?? "solana-test-validator 1.18.26", stderr: "" }), ".");
    const old = checked.filter((tool) => !tool.ok).map((tool) => tool.name);
    expect(old).toEqual(["Rust", "Solana CLI", "Solana test validator", "Node.js"]);
    expect(checked.find((tool) => tool.name === "Node.js")?.text).toBe("16.20.2 is too old. 22 or newer is needed.");
  });
});

/** Runs the test runner command, the one allowed command that can start any script of ours. */
function nodeScript(source: string): { cwd: string; args: string[] } {
  const cwd = tempFolder("exec");
  const script = path.join(cwd, "node_modules", "ts-mocha", "bin", "ts-mocha");
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, source);
  return { cwd, args: [script, "-p", "tsconfig.json", "--timeout", "1000", "--no-config", "--reporter", "json", "--reporter-option", "output=/tmp/report-0.json", "tests/a.ts"] };
}

const isAlive = (pid: number): boolean => {
  try {
    // A killed process can stay as a zombie until its parent collects it.
    const state = process.platform === "linux" ? fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(" ")[2] : "";
    process.kill(pid, 0);
    return state !== "Z";
  } catch {
    return false;
  }
};

describe("running a command", () => {
  it("passes output on while the command runs and removes keys from it", async () => {
    const { cwd, args } = nodeScript('console.log("one"); setTimeout(() => { console.log("sk-ant-api03-" + "a".repeat(40)); process.exit(3); }, 50);');
    const chunks: string[] = [];
    const result = await runProcess("node", args, { cwd, onOutput: (chunk) => chunks.push(chunk) });
    expect(result.exitCode).toBe(3);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join("")).not.toContain("aaaaaaaa");
  });

  const withChild = 'const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); console.log("pid " + c.pid); setInterval(() => {}, 1000);';

  it.each(["cancel", "time limit"])("%s stops the command and everything it started", async (how) => {
    const { cwd, args } = nodeScript(withChild);
    const abort = new AbortController();
    let pid = 0;
    const running = runProcess("node", args, {
      cwd,
      signal: abort.signal,
      timeoutMs: how === "time limit" ? 1500 : 60_000,
      onOutput: (chunk) => {
        pid = Number(/pid (\d+)/.exec(chunk)?.[1] ?? pid);
        if (how === "cancel") abort.abort();
      },
    });
    await expect(running).rejects.toBeInstanceOf(how === "cancel" ? RunCancelledError : ToolCrashedError);
    expect(pid).toBeGreaterThan(0);
    await expect.poll(() => isAlive(pid), { timeout: 6000 }).toBe(false);
  }, 15_000);

  it("does not start after a cancel or for an unknown command", async () => {
    await expect(runProcess("cargo", ["check"], { cwd: ".", signal: AbortSignal.abort() })).rejects.toBeInstanceOf(RunCancelledError);
    expect(() => startProcess("bash", ["-c", "true"], { cwd: "." })).toThrow(ToolRefusedError);
  });
});
