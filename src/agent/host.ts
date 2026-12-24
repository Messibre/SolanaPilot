/**
 * What a run needs from the outside: someone who answers questions, a place to show progress, and
 * the tools. The chat panel implements it in VS Code; the end-to-end script and tests bring their own.
 * Boundary constraint: Zero vscode imports allowed.
 */

import type { Chain, DeployEstimate, DeployTarget } from "../deploy/types";
import type { ProcessRunner } from "../exec/types";
import type { FileChange } from "../project/project";
import type { PlanOutput } from "./stages/plan";
import type { ReviewFinding } from "./stages/review";

export interface TestResult {
  title: string;
  passed: boolean;
  error?: string;
}

export interface TestReport {
  passed: number;
  failed: number;
  tests: TestResult[];
}

export interface RegisterOffer {
  target: DeployTarget;
  programId: string;
  name: string;
  description: string;
  /** true = the entry exists already and only the new deployment is recorded. */
  isUpdate: boolean;
  /** Set when this wallet controls the program, but another wallet registered it. The entry changes hands. */
  takesOverFrom?: string;
  costLamports: number;
}

/** Every question a run can ask. Nothing in the list happens unless the answer is yes. */
export type ApprovalRequest =
  | { kind: "write"; files: FileChange[] }
  | { kind: "fix"; files: FileChange[]; round: number; maxRounds: number; errors: string[] }
  | { kind: "tests"; files: FileChange[] }
  /** Asked before the first build: building and testing runs AI-written code on this computer. */
  | { kind: "runCode"; programName: string }
  | { kind: "override"; findings: ReviewFinding[]; failedTests: TestResult[]; reviewMissing: boolean }
  | { kind: "airdrop"; estimate: DeployEstimate; sol: number }
  | { kind: "deploy"; estimate: DeployEstimate; tests: "passed" | "failed" | "not run" }
  | { kind: "register"; offer: RegisterOffer };

export type ApprovalKind = ApprovalRequest["kind"];

/** The steps the user sees, in order. */
export type RunStep = "plan" | "files" | "build" | "tests" | "review" | "deploy" | "register";
export type StepStatus = "running" | "done" | "failed" | "skipped" | "cancelled";

export type BuildStatus = "running" | "done" | "failed";

export interface BuildProblem {
  message: string;
  /** File and line, when the compiler named them. */
  where?: string;
}

export type RunEvent =
  | { type: "step"; step: RunStep; status: StepStatus; text: string }
  | { type: "plan"; plan: PlanOutput }
  /** One try to build. A run has several when the first ones fail. */
  | { type: "build"; attempt: number; status: BuildStatus; problems: BuildProblem[] }
  | { type: "filesWritten"; paths: string[] }
  | { type: "log"; step: RunStep; text: string }
  | { type: "tests"; report: TestReport }
  | { type: "findings"; summary: string; findings: ReviewFinding[] }
  | { type: "deployed"; programId: string; cluster: string; signature?: string }
  | { type: "registered"; programId: string; signature: string; entryAddress: string }
  | { type: "notice"; text: string };

export interface RunHost {
  /** Must resolve to false when `signal` aborts. */
  approve(request: ApprovalRequest, signal?: AbortSignal): Promise<boolean>;
  emit(event: RunEvent): void;
}

export interface RegistryEntry {
  entryAddress: string;
  programId: string;
  registeredBy: string;
  name: string;
  description: string;
  /** Counted by the person who registered it, not by the network. */
  deployments: number;
}

export interface RegistryReceipt {
  signature: string;
  entryAddress: string;
}

/** Writes to and reads from the on-chain registry. Every write is confirmed and read back. */
export interface RegistryService {
  find(programId: string): Promise<RegistryEntry | undefined>;
  registerCostLamports(isUpdate: boolean): Promise<number>;
  register(input: { programId: string; name: string; description: string; instructionCount: number }): Promise<RegistryReceipt>;
  recordDeployment(programId: string): Promise<RegistryReceipt>;
  /** For a program that this wallet controls, and that another wallet has registered. */
  takeOver(input: { programId: string; name: string; description: string; instructionCount: number }): Promise<RegistryReceipt>;
}

export interface TestRunInput {
  root: string;
  programName: string;
  programId: string;
  testPaths: string[];
  signal?: AbortSignal;
  onOutput: (chunk: string) => void;
}

export interface RunServices {
  runner: ProcessRunner;
  createChain: (rpcUrl: string) => Chain;
  resolveTarget: (signal?: AbortSignal) => Promise<DeployTarget>;
  runTests?: (input: TestRunInput) => Promise<TestReport>;
  openRegistry?: (target: DeployTarget) => RegistryService;
}
