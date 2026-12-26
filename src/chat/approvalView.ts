/** Turns a question of the run into the words and numbers the user sees. */

import { formatSol } from "../agent/deployFlow";
import type { ApprovalRequest } from "../agent/host";
import type { FileChange } from "../project/project";
import { countLineChanges } from "./lineDiff";
import type { ApprovalView, LabelValue } from "./protocol";

type Content = Omit<ApprovalView, "type" | "id" | "kind" | "files" | "details" | "problems"> &
  Partial<Pick<ApprovalView, "details" | "problems">>;

function deployDetails(request: Extract<ApprovalRequest, { kind: "deploy" }>): LabelValue[] {
  const { target, programId, programName, isUpgrade, balanceLamports, costLamports } = request.estimate;
  return [
    { label: "Program", value: programName },
    { label: "Address", value: programId },
    { label: "Network", value: target.cluster === "devnet" ? "Solana devnet (test network, no real money)" : "Local validator on this computer" },
    { label: "Wallet", value: target.walletAddress },
    { label: "Balance", value: formatSol(balanceLamports) },
    { label: isUpgrade ? "Cost of the upgrade, about" : "Cost, about", value: formatSol(costLamports) },
    { label: "Balance after, about", value: formatSol(Math.max(0, balanceLamports - costLamports)) },
    { label: "Tests", value: request.tests },
  ];
}

function describe(request: ApprovalRequest): Content {
  switch (request.kind) {
    case "write":
      return {
        title: request.files.length === 1 ? "Write 1 file to your folder?" : `Write ${request.files.length} files to your folder?`,
        text: "Nothing is written yet. Open a file to see the exact change.",
        approve: "Write files",
        decline: "Cancel",
      };
    case "fix":
      return {
        title: `Apply fix ${request.round} of ${request.maxRounds}?`,
        text: "The program does not build yet. This change should fix these errors:",
        problems: request.errors,
        approve: "Apply and build again",
        decline: "Stop",
      };
    case "tests":
      return {
        title: "Write and run these tests?",
        text: "The tests run on your computer, on a private local network with a throwaway wallet. Your own wallet is not used. The first time, npm downloads the test packages.",
        approve: "Write and run tests",
        decline: "Skip tests",
      };
    case "runCode":
      return {
        title: "Run AI-written code on this computer?",
        text: `Building and testing ${request.programName} runs code that an AI wrote, with the same rights as you. Only go on if you looked at the files. SolanaPilot asks this once.`,
        approve: "I understand, build it",
        decline: "Do not build",
      };
    case "override": {
      const problems = [
        ...request.findings.map((f) => `Serious: ${f.issue} (${f.location})`),
        ...request.failedTests.map((t) => `Test failed: ${t.title}`),
        ...(request.reviewMissing ? ["No AI review was done, because no key is saved. Only the built-in checks ran."] : []),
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
          { label: "Wallet", value: request.estimate.target.walletAddress },
          { label: "Balance", value: formatSol(request.estimate.balanceLamports) },
          { label: "Needed", value: formatSol(request.estimate.neededLamports) },
        ],
        approve: "Ask the faucet",
        decline: "Not now",
      };
    case "deploy":
      return {
        title: `${request.estimate.isUpgrade ? "Upgrade" : "Deploy"} ${request.estimate.programName} on ${request.estimate.target.cluster}?`,
        text: "This sends transactions signed by your wallet. Anyone can see the program afterwards.",
        details: deployDetails(request),
        approve: request.estimate.isUpgrade ? "Upgrade" : "Deploy",
        decline: "Not now",
      };
    case "register": {
      const { offer } = request;
      return {
        title: offer.isUpdate ? "Record this deployment in the public registry?" : "Add it to the public registry?",
        text: "The registry is a public list on Solana. Your wallet address, the name and the description are visible to everyone. Your deploy is finished either way.",
        details: [
          { label: "Name", value: offer.name },
          ...(offer.isUpdate ? [] : [{ label: "Description", value: offer.description }]),
          { label: "Registered by", value: offer.target.walletAddress },
          { label: "Cost, about", value: formatSol(offer.costLamports) },
        ],
        approve: offer.isUpdate ? "Record it" : "Add to registry",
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
