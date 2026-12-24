/** Realistic messages of one run, made with the extension's own code where it has some. */
import AxeBuilder from "@axe-core/playwright";
import type { RunSummary } from "../src/agent/runContext";
import { PROVIDERS } from "../src/ai/models";
import { MissingKeyError } from "../src/ai/createClient";
import { describeApproval } from "../src/chat/approvalView";
import type { PanelSettings, WebviewOutgoingMessage } from "../src/chat/protocol";
import { errorMessage, resultMessage } from "../src/chat/results";
import { toolNote, withHelp } from "../src/chat/toolHelp";
import { ToolCrashedError } from "../src/core/errors";
import { expect, type Webview } from "./fixtures";

export const NAME = "crowdfunding_campaign";
export const ID = "4Nd1mBQtrMJVYVfKf2PJy9NZzqD3ChLQ8rGoUibpmwaZ";
export const WALLET = "HfXCv2FSvCeNLBYug7X36gkCw2qTVpdeAUGngYEfH5M3";
export const LIB = `programs/${NAME}/src/lib.rs`;
export const LONG = `programs/${NAME}/src/instructions/withdraw_contribution.rs`;
export const IDEA = "A crowdfunding campaign: people give SOL, and they get it back when the goal is not reached in time";
const SIGNATURE = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";

type Settings = PanelSettings;
export const providers = Object.entries(PROVIDERS).map(([id, p]) => ({ id, ...p })) as Settings["providers"];
const TOOL_NAMES = ["Rust", "Solana CLI", "Solana test validator", "Anchor", "Node.js", "npm"];
export const tools = (missing: Record<string, string> = {}) =>
  TOOL_NAMES.map((name) => withHelp({ name, ok: !(name in missing), text: missing[name] ?? "1.2.2" }));
export const MISSING = tools({ "Solana test validator": "not installed", Anchor: "not installed" });

export const settings = (part: Partial<Settings> = {}): Settings => ({
  type: "settings", provider: "gemini", model: providers[0].models[0], providers, providerChosen: true, key: "saved",
  tools: tools(), toolNote: toolNote("linux"), hasFolder: true, running: false, ...part,
});

const lines = (count: number): string => Array.from({ length: count }, (_, i) => `line ${i}`).join("\n");
export const RUST_ERROR =
  "the trait bound `CampaignAccount: anchor_lang::AccountDeserialize` is not satisfied: the trait `anchor_lang::AccountDeserialize` is not implemented for `CampaignAccount`, which is required by `anchor_lang::prelude::Account<'_, CampaignAccount>`";

const estimate = {
  target: { cluster: "devnet" as const, rpcUrl: "https://api.devnet.solana.com/", walletPath: "/w.json", walletAddress: WALLET },
  programName: NAME, programId: ID, isUpgrade: false, balanceLamports: 4_200_000_000, costLamports: 1_290_000_000, neededLamports: 1_290_000_000,
};
const FINDINGS = [
  { severity: "high" as const, location: `${LONG}:41`, issue: "Anyone can withdraw the money of another person", suggestion: "Check that the signer is the person who gave it: add has_one = contributor." },
  { severity: "low" as const, location: "create_campaign", issue: "The deadline can be in the past", suggestion: "Compare it with the clock." },
];
const FAILED_TEST = { title: "gives the money back after the deadline", passed: false, error: "AssertionError: expected 1000000000 to equal 0" };

export const questions = {
  write: describeApproval("write", {
    kind: "write",
    files: [
      { path: LIB, after: lines(118) },
      { path: `programs/${NAME}/src/instructions/create_campaign.rs`, after: lines(64) },
      { path: LONG, after: lines(87) },
      { path: `programs/${NAME}/Cargo.toml`, after: lines(21), warning: "Tells Rust which packages to download and compile." },
      { path: "Anchor.toml", before: "x\n", after: "x\ny\n", warning: "Settings for the Anchor build tool." },
      { path: ".gitignore", before: "a\nb\n", after: "a\nc\nd\n" },
    ],
  }),
  runCode: describeApproval("code", { kind: "runCode", programName: NAME }),
  fix: describeApproval("fix", { kind: "fix", round: 1, maxRounds: 3, errors: [RUST_ERROR], files: [{ path: LIB, before: "a\nb\n", after: "a\nc\n" }] }),
  tests: describeApproval("tests", { kind: "tests", files: [{ path: `tests/${NAME}.ts`, after: lines(140) }, { path: "package.json", after: lines(18), warning: "Lists the npm packages the tests download." }] }),
  override: describeApproval("override", { kind: "override", findings: [FINDINGS[0]], failedTests: [FAILED_TEST], reviewMissing: false }),
  deploy: describeApproval("deploy", { kind: "deploy", estimate, tests: "passed" }),
  register: describeApproval("register", { kind: "register", offer: { target: estimate.target, programId: ID, name: NAME, description: "People give SOL together and get it back when the goal is not reached.", isUpdate: false, costLamports: 3_100_000 } }),
};

const summary: RunSummary = {
  outcome: "done", text: `${NAME} is on devnet and in the registry.`, programName: NAME, programId: ID,
  filesWritten: ["a", "b", "c", "d", "e", "f", "g", "h"], fixRounds: 1, tests: { passed: 4, failed: 0, tests: [] },
  deployed: { programId: ID, cluster: "devnet", signature: SIGNATURE }, registered: { signature: SIGNATURE, entryAddress: WALLET },
  usage: { steps: 5, tokens: 48_213, wallClockMs: 1, stagesUsage: {} } as unknown as RunSummary["usage"], durationMs: 412_000,
};
export const results = {
  registered: resultMessage(summary),
  deployed: resultMessage({ ...summary, text: `${NAME} is on devnet.`, registered: undefined }),
  written: resultMessage({ ...summary, text: `${NAME} is ready in your folder. It is not deployed. The deploy was stopped because of the problems shown.`, tests: { passed: 3, failed: 1, tests: [] }, deployed: undefined, registered: undefined }),
  noBuild: errorMessage(
    new ToolCrashedError(`The program does not build after 3 fixes. First error: ${RUST_ERROR} (${LIB}:58)`),
    { ...summary, outcome: "failed", fixRounds: 3, tests: undefined, deployed: undefined, registered: undefined },
  ),
  noKey: errorMessage(new MissingKeyError("gemini")),
};

type Message = WebviewOutgoingMessage;
const step = (name: Extract<Message, { type: "step" }>["step"], status: Extract<Message, { type: "step" }>["status"], text: string): Message => ({ type: "step", step: name, status, text });
const closed = (id: string, approved = true): Message => ({ type: "approvalClosed", id, approved });
export const LOG = "   Compiling proc-macro2 v1.0.101\n   Compiling solana-program-entrypoint v3.1.0\n\u001b[1m\u001b[32m   Compiling\u001b[0m anchor-attribute-program v1.2.2\n";

/** The run in parts. A test sends them in this order up to the state it looks at. */
export const story = {
  start: [
    { type: "userMessage", text: IDEA, mode: "agent" },
    { type: "runStarted", mode: "agent", steps: ["plan", "files", "build", "tests", "review", "deploy", "register"] },
    step("plan", "running", "Planning the program"),
  ],
  planned: [
    {
      type: "plan",
      plan: {
        programName: NAME, description: "People give SOL together and get it back when the goal is not reached.", accounts: ["Campaign"],
        instructions: [
          { name: "create_campaign", description: "Starts a campaign with a goal and a deadline" },
          { name: "contribute", description: "Puts SOL into the campaign" },
          { name: "withdraw_contribution", description: "Gives the SOL back after a campaign that failed" },
        ],
        risks: ["The program holds money of other people."], needsHumanReview: false,
      },
    },
    step("plan", "done", NAME),
    step("files", "running", "Writing the code"),
  ],
  files: [questions.write],
  written: [closed("write"), step("files", "done", "6 files written"), questions.runCode],
  building: [
    closed("code"),
    step("build", "running", "Building with Anchor"),
    { type: "build", attempt: 1, status: "running", problems: [] },
    { type: "log", step: "build", text: LOG },
  ],
  buildFailed: [
    { type: "build", attempt: 1, status: "failed", problems: [{ message: RUST_ERROR, where: `${LONG}:58` }] },
    step("build", "running", "Build failed. Preparing fix 1 of 3"),
    questions.fix,
  ],
  fixed: [
    closed("fix"),
    step("build", "running", "Building again"),
    { type: "build", attempt: 2, status: "running", problems: [] },
    { type: "log", step: "build", text: LOG },
  ],
  built: [{ type: "build", attempt: 2, status: "done", problems: [] }, step("build", "done", "Builds after 1 fix"), step("tests", "running", "Writing tests")],
  testsAsked: [questions.tests],
  tested: [closed("tests"), step("tests", "running", "Running the tests on a local network"), { type: "log", step: "tests", text: "Starting a local Solana network\n" }],
  goodTests: [
    { type: "tests", tests: [{ title: "starts a campaign", passed: true }, { title: "refuses a stranger", passed: true }] },
    step("tests", "done", "4 tests passed"),
    step("review", "running", "Checking for security problems"),
    { type: "findings", summary: "No serious problems.", findings: [FINDINGS[1]] },
    step("review", "done", "1 finding, 0 serious"),
  ],
  badTests: [
    { type: "tests", tests: [{ title: "starts a campaign", passed: true }, { title: "takes contributions until the deadline", passed: true }, FAILED_TEST] },
    step("tests", "failed", "1 of 3 tests failed"),
    step("review", "running", "Checking for security problems"),
    { type: "findings", summary: "The refund can be stolen.", findings: FINDINGS },
    step("review", "failed", "2 findings, 1 serious"),
    questions.override,
  ],
  deploy: [questions.deploy],
  deployed: [closed("deploy"), step("deploy", "running", "Sending the program to devnet"), step("deploy", "done", "Deployed to devnet"), questions.register],
  registered: [closed("register"), step("register", "running", "Adding the program to the registry"), step("register", "done", "In the registry"), results.registered, { type: "runEnded", outcome: "done" }],
} satisfies Record<string, Message[]>;

export type Part = keyof typeof story;
export async function play(w: Webview, ...parts: Part[]): Promise<void> {
  for (const part of parts) for (const message of story[part]) await w.send(message);
}

export const last = async (w: Webview, type: string) => (await w.posted()).filter((m) => m.type === type).at(-1);
export async function sendPrompt(w: Webview, text: string): Promise<void> {
  await w.page.getByLabel("Your message").fill(text);
  await w.page.keyboard.press("Enter");
}
export async function expectAccessible(w: Webview): Promise<void> {
  const { violations } = await new AxeBuilder({ page: w.page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.failureSummary}`).join(" | ")}`)).toEqual([]);
}
export async function expectNoSidewaysScroll(w: Webview): Promise<void> {
  expect(await w.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await w.page.locator("#feed").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
}
