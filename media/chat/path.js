// One run as a path: every step hangs on one line, in the order it happens. The step with news is
// open, finished steps are one line and can be opened again.
import { box, button, count, el, folded, list, mark, pathText, spoken, str } from "./dom.js";
import { log } from "./feed.js";
import { createOutput } from "./output.js";
import { announce, showDone, showWork } from "./status.js";

const NAMES = { plan: "Plan", files: "Files", build: "Build", tests: "Tests", review: "Review", deploy: "Deploy", register: "Register" };
const WORDS = { running: "in progress", waiting: "", done: "done", failed: "failed", skipped: "skipped", cancelled: "stopped" };
const TRIES = ["First", "Second", "Third", "Fourth", "Fifth"];
const SLOW_AFTER_MS = 20000;

let run;
let runs = 0;
let finished = "";

export const isStep = (name) => typeof name === "string" && Object.hasOwn(NAMES, name);
export const isStatus = (status) => typeof status === "string" && Object.hasOwn(WORDS, status) && status !== "waiting";

/** `steps` are the ones this run can reach, so the path can say what comes next. */
export function startRun(steps) {
  runs += 1;
  finished = "";
  const node = el("ol", "run");
  node.setAttribute("aria-label", "Steps");
  run = { id: runs, node, steps: new Map(), planned: list(steps).filter(isStep), ahead: el("li", "step ahead"), tries: undefined, current: undefined };
}

/** What a user should know while a tool works for minutes. */
function hintFor(name, text, elapsed) {
  if (name === "build" && /^Building with/.test(text)) return "The first build in a folder downloads and compiles Anchor, which can take several minutes. You can keep working in the editor.";
  if (name === "tests" && /^Running/.test(text)) return "The first time, this also downloads the test packages.";
  return elapsed > SLOW_AFTER_MS ? "Still working. An answer of the AI can take a few minutes." : "";
}

function showAhead() {
  const order = Object.keys(NAMES);
  const last = Math.max(...[...run.steps.keys()].map((name) => order.indexOf(name)));
  const next = run.planned.filter((name) => order.indexOf(name) > last).map((name) => NAMES[name]);
  run.ahead.replaceChildren(mark("todo"), el("p", "step-text", `Then: ${next.join(", ")}`));
  run.ahead.hidden = next.length === 0;
  run.node.append(run.ahead);
}

function stepOf(name) {
  if (!run) startRun([]);
  if (!run.node.isConnected) log.append(run.node);
  run.current = name;
  if (!run.steps.has(name)) {
    const step = {
      name, status: undefined, isPinned: false, toggle: undefined,
      item: el("li", "step"), mark: mark("running"), title: el("h3", "", NAMES[name]), text: el("span"), word: spoken(""),
      time: el("span", "time"), hint: el("p", "hint"), body: el("div", "step-body"),
    };
    step.time.setAttribute("aria-hidden", "true");
    step.body.id = `step-${run.id}-${name}`;
    step.body.hidden = true;
    const head = box("div", "step-head", step.title, box("p", "step-text", step.text, step.word), step.time);
    step.item.append(step.mark, head, step.hint, step.body);
    run.steps.set(name, step);
    run.node.append(step.item);
    showAhead();
  }
  return run.steps.get(name);
}

function setOpen(step, isOpen) {
  if (!step.toggle) return;
  step.body.hidden = !isOpen;
  step.toggle.setAttribute("aria-expanded", String(isOpen));
}

/** The place for what a step made. Opens the step and folds the others, except those the user opened. */
export function contentOf(name) {
  const step = stepOf(name);
  if (!step.toggle) {
    step.toggle = button(NAMES[name], "toggle", () => {
      step.isPinned = step.body.hidden;
      setOpen(step, step.body.hidden);
    });
    step.toggle.setAttribute("aria-controls", step.body.id);
    step.title.replaceChildren(step.toggle);
  }
  run.steps.forEach((other) => {
    if (other !== step && !other.isPinned) setOpen(other, false);
  });
  setOpen(step, true);
  return step.body;
}

function paint(step, state, text) {
  step.item.className = `step ${state}`;
  step.mark.dataset.state = state;
  step.text.textContent = text;
  step.word.textContent = state === "waiting" ? "" : ` (${WORDS[state]})`;
  step.time.textContent = "";
  step.hint.textContent = "";
}

export function setStep(name, status, text) {
  const step = stepOf(name);
  Object.assign(step, { status, last: text });
  paint(step, status, text);
  if (status !== "running") {
    // Said together with the next step, so that a quick change does not swallow it.
    finished = `${NAMES[name]}: ${text}. `;
    showDone();
    return;
  }
  announce(`${finished}${text}`);
  finished = "";
  showWork(text, (time, elapsed) => {
    step.time.textContent = time;
    const hint = hintFor(name, text, elapsed);
    if (step.hint.textContent !== hint) step.hint.textContent = hint;
  });
}

/** Marks a step as waiting for the user. Returns how it goes on after the answer. */
export function waitOn(name) {
  const step = stepOf(name);
  paint(step, "waiting", "Needs your answer");
  return () => {
    if (step.item.isConnected) paint(step, step.status ?? "running", step.last ?? "Going on");
  };
}

/** One try to build, or the fix between two tries. */
export function addTry(title) {
  const body = contentOf("build");
  if (!run.tries?.isConnected) run.tries = body.appendChild(el("ol", "tries"));
  const node = box("li", "try", mark("waiting"));
  const heading = el("p", "try-title", title);
  node.append(heading);
  run.tries.append(node);
  return { node, set: (state, text) => ((node.firstChild.dataset.state = state), (heading.textContent = `${title}: ${text}`)) };
}

export function showBuild(message) {
  const problems = list(message.problems, 20).filter((problem) => typeof problem.message === "string");
  if (message.status === "running") {
    const entry = addTry(`${TRIES[count(message.attempt) - 1] ?? "Next"} build`);
    entry.set("running", "in progress");
    // The errors of the build before stay one click away.
    run.node.querySelectorAll("details.problems").forEach((details) => (details.open = false));
    run.build = { ...entry, output: undefined };
    return;
  }
  if (!run?.build || !isStatus(message.status)) return;
  const { node, set, output } = run.build;
  output?.end();
  set(message.status, message.status === "done" ? "worked" : `failed with ${problems.length} ${problems.length === 1 ? "error" : "errors"}`);
  const items = problems.map((problem) =>
    box("li", "", el("p", "", str(problem.message, 1000)), problem.where && pathText(str(problem.where, 300), "where")),
  );
  if (items.length === 0) return;
  const details = folded(items.length === 1 ? "The error" : "The errors", "problems", box("ul", "", ...items));
  details.open = true;
  node.firstChild.nextSibling.after(details);
}

/** Output belongs to the current try of the build, or to the step itself. */
export function addOutput(name, text) {
  const body = contentOf(name);
  const owner = name === "build" && run.build ? run.build : stepOf(name);
  owner.output ??= createOutput(owner === run.build ? owner.node : body, `Output of ${NAMES[name]}`);
  owner.output.add(text);
}

/** Notices during a run belong to the step they are about. */
export const currentContent = () => (run?.current ? contentOf(run.current) : undefined);

/** Nothing stays "in progress" after the end, and steps that were not reached disappear from the path. */
export function endRun(outcome) {
  if (!run) return;
  const isFailure = outcome === "failed" || outcome === "budget_exhausted";
  run.ahead.remove();
  run.steps.forEach((step) => {
    step.output?.end();
    if (!step.status || step.status === "running") {
      step.status = isFailure ? "failed" : "cancelled";
      paint(step, step.status, isFailure ? "Not finished" : "Stopped");
    }
    if (!step.isPinned) setOpen(step, false);
  });
  const state = run.build?.node.firstChild.dataset.state;
  if (state === "running") {
    run.build.output?.end();
    run.build.set(isFailure ? "failed" : "cancelled", isFailure ? "not finished" : "stopped");
  }
  run = undefined;
}
