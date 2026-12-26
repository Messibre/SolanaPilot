/**
 * A project folder, tools and network for tests of a whole run. The code under test is real; only
 * the outside is scripted: the AI, the command line tools and the Solana network.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Keypair } from "@solana/web3.js";
import type { ApprovalRequest, RegistryService, RunEvent, RunHost, RunServices, TestReport } from "../agent/host";
import { runProgram } from "../agent/run";
import type { RunInput, RunSummary } from "../agent/runContext";
import { MockLlmClient } from "../ai/providers/mock";
import type { LlmPurpose } from "../ai/types";
import { loadConfig } from "../core/config";
import { PUBLIC_GENESIS, resolveDeployTarget } from "../deploy/target";
import type { Chain, DeploySettings } from "../deploy/types";
import type { ProcessResult, ProcessRunner } from "../exec/types";

export const LIB = "programs/my_vault/src/lib.rs";
export const WALLET = "HfXCv2FSvCeNLBYug7X36gkCw2qTVpdeAUGngYEfH5M3";
export const OTHER_WALLET = "4Nd1mBQtrMJVYVfKf2PJy9NZzqD3ChLQ8rGoUibpmwaZ";
const OK: ProcessResult = { stdout: "", stderr: "", exitCode: 0 };

export function tempFolder(name = "project"): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `solanapilot-${name}-`)));
}

export function writeProject(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

export const answers = {
  plan: { programName: "my_vault", description: "Keeps SOL safe", accounts: ["Vault"], instructions: ["initialize"], risks: [], needsHumanReview: false },
  generate: { programName: "my_vault", files: [{ path: LIB, content: 'declare_id!("11111111111111111111111111111111");\n// OLD\n' }], needsHumanReview: false },
  tests: {
    testFiles: [{ path: "tests/my_vault.ts", content: "it('works', () => {});" }],
    coverage: [{ instructionName: "initialize", hasHappyPath: true, hasFailurePath: true }],
    needsHumanReview: false,
  },
  review: { summary: "Looks fine", findings: [] as unknown[], needsHumanReview: false },
  fix: { patches: [{ file: LIB, search: "// OLD", replace: "// FIXED" }], needsHumanReview: false },
};

/** Answers by purpose, so a test does not depend on the order of the requests. */
export class ScriptedClient extends MockLlmClient {
  /** Stands for a real provider, not for the demo. */
  public override readonly id = "gemini";
  constructor(private readonly script: Partial<Record<LlmPurpose, unknown>> = answers) {
    super();
  }
  public override async generate(req: Parameters<MockLlmClient["generate"]>[0]): ReturnType<MockLlmClient["generate"]> {
    const answer = req.purpose ? this.script[req.purpose] : undefined;
    if (answer instanceof Error) throw answer;
    this.enqueueResponse(JSON.stringify(answer ?? {}));
    return super.generate(req);
  }
  public prompt(purpose: LlmPurpose): string {
    return this.calls.filter((c) => c.purpose === purpose).at(-1)?.messages.map((m) => m.content).join("\n") ?? "";
  }
}

export interface FakeWorldOptions {
  /** Results of `anchor build`, in order. The last one repeats. */
  builds?: Array<Partial<ProcessResult> | Error>;
  deploy?: Partial<ProcessResult>;
  settings?: Partial<DeploySettings>;
  chain?: Partial<Chain>;
  tests?: TestReport;
  registry?: RegistryService;
}

/** Records every command, question and event of a run. */
export class FakeWorld {
  public readonly root = tempFolder();
  public readonly commands: string[][] = [];
  public readonly asked: ApprovalRequest[] = [];
  public readonly events: RunEvent[] = [];
  private builds = 0;
  private deployed = false;

  public readonly chain: Chain;

  constructor(private readonly options: FakeWorldOptions = {}) {
    this.chain = {
      genesisHash: async () => PUBLIC_GENESIS.devnet,
      balanceLamports: async () => 9_000_000_000,
      rentLamports: async (bytes) => (bytes + 128) * 6960,
      programState: async () => (this.deployed ? { upgradeAuthority: WALLET } : undefined),
      ...options.chain,
    };
  }

  public readonly runner: ProcessRunner = async (file, args) => {
    this.commands.push([file, ...args]);
    if (file === "anchor") return this.build(args[2]);
    if (args[0] === "address") return { ...OK, stdout: `${this.addressOf(args[2])}\n` };
    if (args[0] === "config") return { ...OK, stdout: "RPC URL: https://api.mainnet-beta.solana.com\nKeypair Path: /home/me/wallet.json\n" };
    if (args[0] === "program") {
      this.deployed = true;
      const programId = this.addressOf(args[args.indexOf("--program-id") + 1]);
      return { ...OK, stdout: JSON.stringify({ programId, signature: "sig" }), ...this.options.deploy };
    }
    return OK;
  };

  public services(): RunServices {
    const { registry, tests } = this.options;
    const settings: DeploySettings = { cluster: "devnet", rpcUrl: "", walletPath: "", ...this.options.settings };
    return {
      runner: this.runner,
      createChain: () => this.chain,
      resolveTarget: (signal) => resolveDeployTarget({ settings, runner: this.runner, createChain: () => this.chain, cwd: this.root, signal }),
      runTests: async () => tests ?? { passed: 1, failed: 0, tests: [{ title: "works", passed: true }] },
      openRegistry: registry && (() => registry),
    };
  }

  public host(answer: (request: ApprovalRequest) => boolean = () => true): RunHost {
    return {
      approve: async (request) => {
        this.asked.push(request);
        return answer(request);
      },
      emit: (event) => void this.events.push(event),
    };
  }

  public run(input: Partial<RunInput> = {}, answer?: (request: ApprovalRequest) => boolean): Promise<RunSummary> {
    return runProgram({
      root: this.root,
      prompt: "Create a vault",
      intent: "create",
      client: new ScriptedClient(),
      services: this.services(),
      host: this.host(answer),
      budgets: loadConfig({}).budgets,
      ...input,
    });
  }

  public read(file: string): string {
    return fs.readFileSync(path.join(this.root, file), "utf8");
  }
  public has(file: string): boolean {
    return fs.existsSync(path.join(this.root, file));
  }
  public ran(...start: string[]): string[][] {
    return this.commands.filter((command) => start.every((part, i) => command[i] === part));
  }
  public kinds(): string[] {
    return this.asked.map((request) => request.kind);
  }

  private build(name: string): ProcessResult {
    const { builds = [{}] } = this.options;
    const result = builds[Math.min(this.builds++, builds.length - 1)];
    if (result instanceof Error) throw result;
    const full = { ...OK, ...result };
    if (full.exitCode === 0) writeProject(this.root, { [`target/deploy/${name}.so`]: "ELF", [`target/idl/${name}.json`]: '{"instructions":[{}]}' });
    return full;
  }

  private addressOf(file: string): string {
    if (!file.endsWith("-keypair.json")) return WALLET;
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8")) as number[])).publicKey.toBase58();
  }
}
