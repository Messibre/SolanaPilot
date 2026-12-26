/**
 * Runs the project's tests for real: a fresh local validator with the built program loaded, a
 * throwaway wallet with test SOL, and ts-mocha. The user's own wallet is never involved.
 * Boundary constraint: Zero vscode imports allowed.
 */

import type { ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { Keypair } from "@solana/web3.js";
import { RunCancelledError, ToolCrashedError } from "../core/errors";
import { createConnection } from "../deploy/chain";
import { killTree, startProcess } from "../exec/processRunner";
import type { ProcessRunner } from "../exec/types";
import { programKeypairPath } from "../project/programId";
import { redactString } from "../security/redact";
import { TEST_DEPENDENCIES } from "../project/templates";
import type { TestReport, TestResult, TestRunInput } from "./host";

const INSTALL_TIMEOUT_MS = 10 * 60_000;
const VALIDATOR_START_MS = 90_000;
const TEST_TIMEOUT_MS = 10 * 60_000;
const MOCHA_TIMEOUT_MS = 120_000;
const DYNAMIC_PORTS = 32;

interface MochaReport {
  tests?: Array<{ fullTitle?: string; err?: { message?: string } }>;
  failures?: Array<{ fullTitle?: string; err?: { message?: string } }>;
}

/**
 * Reads the report that mocha wrote to its own file. What a test prints is never taken as a result:
 * the tests are written by an AI, and a printed report could be made up.
 */
export function readMochaReport(reportPath: string, exitCode: number): TestReport | undefined {
  if (!fs.existsSync(reportPath)) return undefined;
  const report = toReport(JSON.parse(fs.readFileSync(reportPath, "utf8")) as MochaReport);
  // Mocha exits with the number of failures. If the two disagree, the report is not trusted.
  return (report.failed === 0) === (exitCode === 0) ? report : undefined;
}

function toReport(json: MochaReport): TestReport {
  // A failing "before" hook is in failures but not in tests, and must count as a failure too.
  const failed = new Map((json.failures ?? []).map((t) => [t.fullTitle ?? "Unnamed test", t.err?.message ?? "Failed"]));
  const titles = new Set([...(json.tests ?? []).map((t) => t.fullTitle ?? "Unnamed test"), ...failed.keys()]);
  const tests: TestResult[] = [...titles].map((title) => {
    const error = failed.get(title);
    return error === undefined ? { title, passed: true } : { title, passed: false, error: redactString(error).slice(0, 500) };
  });
  return { tests, passed: tests.filter((t) => t.passed).length, failed: tests.filter((t) => !t.passed).length };
}

function canListen(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, host, () => server.close(() => resolve(true)));
  });
}

/** Ports for a second validator, so it does not collide with one the user already runs on 8899. */
async function findPorts(): Promise<{ rpc: number; faucet: number; gossip: number; dynamic: string }> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const base = 20_000 + Math.floor(Math.random() * 25_000);
    // The validator also takes rpc + 1 for its websocket.
    const needed = [base, base + 1, base + 2, base + 3];
    const free = await Promise.all(needed.map((port) => canListen(port, "127.0.0.1")));
    if (free.every(Boolean)) {
      return { rpc: base, faucet: base + 2, gossip: base + 3, dynamic: `${base + 10}-${base + 10 + DYNAMIC_PORTS}` };
    }
  }
  throw new ToolCrashedError("No free network ports were found for the local test network.");
}

async function waitUntilReady(rpcUrl: string, validator: ChildProcess, output: () => string, signal?: AbortSignal): Promise<void> {
  const connection = createConnection(rpcUrl);
  const deadline = Date.now() + VALIDATOR_START_MS;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new RunCancelledError();
    if (validator.exitCode !== null || validator.signalCode !== null) break;
    const isReady = await connection.getSlot("confirmed").then((slot) => slot > 0, () => false);
    if (isReady) return;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new ToolCrashedError(`The local test network did not start. ${redactString(output()).trim().slice(-400)}`);
}

async function installPackages(runner: ProcessRunner, input: TestRunInput): Promise<void> {
  const isInstalled = (name: string): boolean => fs.existsSync(path.join(input.root, "node_modules", name, "package.json"));
  if (Object.keys(TEST_DEPENDENCIES).every(isInstalled)) return;
  input.onOutput("Installing the test packages with npm\n");
  const res = await runner("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: input.root,
    timeoutMs: INSTALL_TIMEOUT_MS,
    signal: input.signal,
    onOutput: input.onOutput,
  });
  if (res.exitCode !== 0) {
    throw new ToolCrashedError(`The test packages could not be installed: ${redactString(res.stderr).trim().slice(-400)}`);
  }
}

export async function runMocha(runner: ProcessRunner, input: TestRunInput, env: Record<string, string>, privateDir: string): Promise<TestReport> {
  const all: TestResult[] = [];
  for (const [index, testPath] of input.testPaths.entries()) {
    const reportPath = path.join(privateDir, `report-${index}.json`);
    const mocha = path.join(input.root, "node_modules", "ts-mocha", "bin", "ts-mocha");
    const args = [mocha, "-p", "tsconfig.json", "--timeout", String(MOCHA_TIMEOUT_MS), "--no-config", "--reporter", "json", "--reporter-option", `output=${reportPath}`, testPath];
    const res = await runner("node", args, { cwd: input.root, timeoutMs: TEST_TIMEOUT_MS, signal: input.signal, env });
    const report = readMochaReport(reportPath, res.exitCode);
    if (!report) {
      const detail = redactString(res.stderr || res.stdout).trim().slice(-800) || "It ended without a result.";
      input.onOutput(`${detail}\n`);
      all.push({ title: testPath, passed: false, error: `The test file could not run: ${detail.slice(0, 500)}` });
    } else if (report.tests.length === 0) {
      all.push({ title: testPath, passed: false, error: "The file contains no tests." });
    } else {
      all.push(...report.tests);
    }
  }
  for (const test of all) input.onOutput(`${test.passed ? "PASS" : "FAIL"} ${test.title}${test.error ? `\n     ${test.error}` : ""}\n`);
  return { tests: all, passed: all.filter((t) => t.passed).length, failed: all.filter((t) => !t.passed).length };
}

export function createTestRunner(runner: ProcessRunner): (input: TestRunInput) => Promise<TestReport> {
  return async (input) => {
    await installPackages(runner, input);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "solanapilot-tests-"));
    let validator: ChildProcess | undefined;
    try {
      const wallet = Keypair.generate();
      const walletPath = path.join(dir, "test-wallet.json");
      fs.writeFileSync(walletPath, JSON.stringify([...wallet.secretKey]), { mode: 0o600 });
      const ports = await findPorts();
      const soPath = programKeypairPath(input.root, input.programName).replace(/-keypair\.json$/, ".so");
      const address = wallet.publicKey.toBase58();

      input.onOutput("Starting a local Solana network for the tests\n");
      let output = "";
      validator = startProcess(
        "solana-test-validator",
        [
          "--quiet", "--reset",
          "--ledger", path.join(dir, "ledger"),
          "--rpc-port", String(ports.rpc),
          "--faucet-port", String(ports.faucet),
          "--gossip-port", String(ports.gossip),
          "--dynamic-port-range", ports.dynamic,
          "--mint", address,
          "--upgradeable-program", input.programId, soPath, address,
        ],
        { cwd: input.root },
      );
      for (const stream of [validator.stdout, validator.stderr]) {
        stream?.on("data", (chunk: Buffer) => (output = (output + chunk.toString()).slice(-4000)));
      }
      validator.on("error", (err) => (output += err.message));

      const rpcUrl = `http://127.0.0.1:${ports.rpc}`;
      await waitUntilReady(rpcUrl, validator, () => output, input.signal);
      return await runMocha(runner, input, { ANCHOR_PROVIDER_URL: rpcUrl, ANCHOR_WALLET: walletPath }, dir);
    } finally {
      if (validator) await stopValidator(validator);
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  };
}

function stopValidator(validator: ChildProcess): Promise<void> {
  if (validator.exitCode !== null || validator.signalCode !== null || validator.pid === undefined) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 5_000);
    validator.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
    killTree(validator);
  });
}
