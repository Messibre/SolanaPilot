// What the steps made, and how a run ended.
import { action, box, button, el, folded, list, mark, pathText, spoken, str } from "./dom.js";
import { log } from "./feed.js";
import { actionButtons, address, copyButton, facts } from "./parts.js";
import { contentOf } from "./path.js";

const SEVERITY = { high: "Serious", medium: "Medium", low: "Small" };

/** The first sentence says what happened, the rest explains it. */
function splitMessage(text) {
  const end = text.search(/[.!?]\s/);
  return end === -1 ? [text, ""] : [text.slice(0, end + 1), text.slice(end + 1).trim()];
}

export function showPlan(plan) {
  if (!plan || typeof plan !== "object") return;
  const instructions = list(plan.instructions, 50).map((entry) => {
    const name = typeof entry === "string" ? entry : str(entry.name, 100);
    return box("li", "", el("code", "", name), entry.description && el("p", "", str(entry.description, 500)));
  });
  const risks = list(plan.risks, 20).filter((risk) => typeof risk === "string").map((risk) => el("li", "", str(risk, 1000)));
  contentOf("plan").append(
    ...[
      el("p", "", str(plan.description, 500)),
      instructions.length > 0 && el("p", "list-title", "What people can do with it"),
      instructions.length > 0 && box("ul", "instructions", ...instructions),
      plan.uncertainty && el("p", "note", `The AI was not sure: ${str(plan.uncertainty, 1000)}`),
      risks.length > 0 && folded(risks.length === 1 ? "1 risk to know" : `${risks.length} risks to know`, "", box("ul", "plain-list", ...risks)),
    ].filter(Boolean),
  );
}

export function showTests(tests) {
  const items = list(tests, 500).map((test) => {
    const state = test.passed === true ? "done" : "failed";
    const title = box("p", "", spoken(state === "done" ? "Passed: " : ""), state === "failed" && el("strong", "", "Failed: "), str(test.title, 300));
    return box("li", state, mark(state), title, test.error && el("pre", "", str(test.error, 1000)));
  });
  // Failed tests first: they decide what happens next.
  items.sort((a, b) => Number(b.className === "failed") - Number(a.className === "failed"));
  if (items.length > 0) contentOf("tests").append(box("ul", "marked-list", ...items));
}

export function showFindings(summary, findings) {
  const items = list(findings, 100).map((finding) => {
    const severity = Object.hasOwn(SEVERITY, finding.severity) ? finding.severity : "low";
    const isSerious = severity === "high";
    const title = box("p", "", el("strong", "", `${SEVERITY[severity]}: `), str(finding.issue, 1000));
    const where = finding.location && pathText(str(finding.location, 300), "where");
    return box("li", isSerious ? "failed" : "", mark(isSerious ? "failed" : "point"), title, where, finding.suggestion && el("p", "advice", str(finding.suggestion, 2000)));
  });
  const parts = [summary && el("p", "", str(summary, 2000)), items.length > 0 && box("ul", "marked-list", ...items)].filter(Boolean);
  if (parts.length > 0) contentOf("review").append(...parts);
}

const ENDS = { done: "done", cancelled: "cancelled", failed: "failed", budget_exhausted: "failed" };

/** The end of the path: the address when there is one, and the next step. */
export function showResult(message) {
  const [title, rest] = splitMessage(str(message.text, 2000));
  const id = str(message.address, 100);
  const all = list(message.actions, 8);
  const explorer = all.find((item) => item.action === "openExplorer");
  const more = list(message.more);
  const plate = id && box(
    "div",
    "plate",
    el("p", "plate-title", "Program address"),
    address(id),
    box("div", "plate-actions links", copyButton("Copy address", id), explorer && button(str(explorer.label, 60), "link", () => action("openExplorer"))),
  );
  log.append(
    box(
      "section",
      "result",
      mark(ENDS[message.outcome] ?? "done"),
      el("h3", "", title),
      rest && el("p", "", rest),
      plate,
      list(message.items).length > 0 && facts(message.items),
      actionButtons(all.filter((item) => item !== explorer), str(message.programName, 100)),
      more.length > 0 && folded("Details of this run", "", facts(more)),
    ),
  );
}

export function showError(message) {
  const [title, rest] = splitMessage(str(message.text, 3000) || "Something went wrong.");
  const more = list(message.more);
  const words = box("div", "", el("h3", "", title), rest && el("p", "error-text", rest), message.changed && el("p", "changed", str(message.changed, 500)));
  words.setAttribute("role", "alert");
  log.append(
    box(
      "section",
      "result error",
      mark("failed"),
      words,
      actionButtons(message.actions),
      message.detail && folded("Technical details", "", el("pre", "", str(message.detail, 5000))),
      more.length > 0 && folded("Details of this run", "", facts(more)),
    ),
  );
}

/** Next steps of an earlier run may not fit any more, so only the newest result offers them. */
export function retireNextSteps() {
  log.querySelectorAll(".next-steps, .plate-actions .link + .link").forEach((node) => node.remove());
}
