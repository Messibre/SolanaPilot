/** Turns a question of the run into the words and numbers the user sees. */

import { formatSol } from "../agent/deployFlow";
import type { ApprovalRequest } from "../agent/host";
import type { FileChange } from "../project/project";
import { countLineChanges } from "./lineDiff";
import type { ApprovalView, LabelValue } from "./protocol";

type Content = Omit<ApprovalView, "type" | "id" | "kind" | "files" | "details" | "problems"> &
  Partial<Pick<ApprovalView, "details" | "problems">>;

const TEST_WORDS = { passed: "Passed", failed: "Failed", "not run": "Not run in this run" } as const;

/** Money first, then who pays and what is sent. */
function deployDetails(request: Extract<ApprovalRequest, { kind: "deploy" }>): LabelValue[] {
  const { target, programId, isUpgrade, balanceLamports, costLamports } = request.estimate;
  return [
    { label: "Balance", value: formatSol(balanceLamports), kind: "amount" },
    { label: isUpgrade ? "Cost of the upgrade, about" : "Cost, about", value: formatSol(costLamports), kind: "amount" },
    { label: "Balance after, about", value: formatSol(Math.max(0, balanceLamports - costLamports)), kind: "total" },
    { label: "Network", value: target.cluster === "devnet" ? "Solana devnet, a public test network" : "Local validator on this computer" },
    { label: "Tests", value: TEST_WORDS[request.tests] },
    { label: "Wallet that pays", value: target.walletAddress, kind: "address" },
    { label: "Program address", value: programId, kind: "address" },
  ];
}

const NO_REAL_MONEY = "It costs test SOL, which is free and is not real money.";

/** Files that the build tools obey, so they matter more than the others. */
function runWarning(files: FileChange[]): string | undefined {
  const count = files.filter((file) => file.warning).length;
  if (count === 0) return undefined;
  return `${count === 1 ? "1 file decides" : `${count} files decide`} what runs on your computer. Look at ${count === 1 ? "it" : "them"} first.`;
}

const address = (label: string, value: string): LabelValue => ({ label, value, kind: "address" });

function describe(request: ApprovalRequest): Content {
  switch (request.kind) {
    case "write":
      return {
        title: request.files.length === 1 ? "Write 1 file to your folder?" : `Write ${request.files.length} files to your folder?`,
        text: "Nothing is written yet. Click a file to see its exact change.",
        warning: runWarning(request.files),
        approve: "Write files",
        decline: "Cancel",
      };
    case "fix":
      return {
        title: `Apply fix ${request.round} of ${request.maxRounds}?`,
        text: `This change should fix the ${request.errors.length === 1 ? "error" : "errors"} of the build above. Click a file to see it.`,
        warning: runWarning(request.files),
        approve: "Apply and build again",
        decline: "Do not apply",
      };
    case "tests":
      return {
        title: "Write and run these tests?",
        text: "They run on your computer, on a private test network with a throwaway wallet. Your own wallet is not used. The first time, npm downloads the test packages.",
        warning: runWarning(request.files),
        approve: "Write and run tests",
        decline: "Skip tests",
      };
    case "runCode":
      return {
        title: "Run AI-written code on this computer?",
        text: `Building and testing ${request.programName} runs code that an AI wrote. It can do everything on this computer that you can do. Go on only if you looked at the files. SolanaPilot asks this once.`,
        approve: "I understand, build it",
        decline: "Do not build",
      };
    case "override": {
      const problems = [
        ...request.findings.map((f) => `Serious: ${f.issue} (${f.location})`),
        ...request.failedTests.map((t) => `Test failed: ${t.title}`),
        ...(request.reviewMissing ? ["No AI has reviewed the code. Only the built-in checks ran."] : []),
      ];
      return {
        title: "Deploy even with these problems?",
        text: "SolanaPilot stopped before the deploy. The safe choice is to fix them first.",
        warning: request.findings.length > 0 ? "People could lose funds in a program with these problems." : undefined,
        problems,
        approve: "Deploy anyway",
        decline: "Do not deploy",
      };
    }
    case "airdrop":
      return {
        title: `Ask for ${request.sol} free test SOL?`,
        text: "Your wallet does not have enough test SOL for this deploy. Test SOL has no value.",
        details: [
          { label: "Balance", value: formatSol(request.estimate.balanceLamports), kind: "amount" },
          { label: "Needed", value: formatSol(request.estimate.neededLamports), kind: "amount" },
          { label: "Wallet", value: request.estimate.target.walletAddress, kind: "address" },
        ],
        approve: "Ask the faucet",
        decline: "Not now",
      };
    case "deploy":
      return {
        title: `${request.estimate.isUpgrade ? "Upgrade" : "Deploy"} ${request.estimate.programName} on ${request.estimate.target.cluster}?`,
        text: `${NO_REAL_MONEY} Your wallet signs the transactions, and everyone on the network can see the program.`,
        details: deployDetails(request),
        approve: request.estimate.isUpgrade ? "Upgrade" : "Deploy",
        decline: "Not now",
      };
    case "register": {
      const { offer } = request;
      return {
        title: offer.takesOverFrom
          ? "Take over the entry in the public registry?"
          : offer.isUpdate ? "Record this deployment in the public registry?" : "Add it to the public registry?",
        text: `${offer.takesOverFrom ? "Another wallet registered this program, but yours controls it. The entry becomes yours. " : ""}The registry is a public list on Solana. Everyone can see your wallet address, the name and the description. ${NO_REAL_MONEY} Your deploy is finished either way.`,
        details: [
          { label: "Name", value: offer.name },
          ...(offer.isUpdate ? [] : [{ label: "Description", value: offer.description }]),
          { label: "Cost, about", value: formatSol(offer.costLamports), kind: "amount" },
          ...(offer.takesOverFrom ? [address("Registered by now", offer.takesOverFrom)] : []),
          address(offer.takesOverFrom ? "Registered by after" : "Registered by", offer.target.walletAddress),
        ],
        approve: offer.takesOverFrom ? "Take it over" : offer.isUpdate ? "Record it" : "Add to registry",
        decline: "Not now",
      };
    }
  }
}

export function filesOf(request: ApprovalRequest): FileChange[] {
  return "files" in request ? request.files : [];
}

export function describeApproval(id: string, request: ApprovalRequest): ApprovalView {
  const files = filesOf(request).map((file) => ({
    path: file.path,
    isNew: file.before === undefined,
    ...countLineChanges(file.before ?? "", file.after),
    warning: file.warning,
  }));
  return { type: "approval", id, kind: request.kind, files, details: [], problems: [], ...describe(request) };
}
