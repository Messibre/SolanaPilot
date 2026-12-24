// The panel's page: connects the messages of the extension with the parts in ./chat.
// Messages are checked before use and shown as text, so generated text can never become HTML or script.
import { action, box, button, byId, el, list, post, str } from "./chat/dom.js";
import { follow, log } from "./chat/feed.js";
import { actionButtons, answer, definePageAction } from "./chat/parts.js";
import { addOutput, currentContent, endRun, isStatus, isStep, setStep, showBuild, startRun } from "./chat/path.js";
import { ask, closeAllQuestions, closeQuestion } from "./chat/questions.js";
import { retireNextSteps, showError, showFindings, showPlan, showResult, showTests } from "./chat/results.js";
import { readSettings, renderSetup } from "./chat/setup.js";
import { announce, showDone, showWork } from "./chat/status.js";

const EXAMPLES = {
  agent: ["A counter that only I can increase", "A tip jar where only the owner can take out the money", "A vote with two options where each wallet votes once"],
  ask: ["What is a program on Solana?", "What is a PDA, and when do I need one?", "What does it cost to deploy a program?"],
};
const DEMO_EXAMPLES = ["A counter that only I can increase"];
const PLACEHOLDER = { agent: "Describe a program", ask: "Ask about Solana or your code" };
const ENDINGS = { done: "Finished.", cancelled: "Stopped.", failed: "It did not work.", budget_exhausted: "The limit for this run is reached." };

const input = byId("input");
let settings;
let isRunning = false;
let isCheckingTools = false;
let lastMessage = "";

const isDemo = () => settings?.provider === "mock";
const mode = () => document.querySelector('input[name="mode"]:checked').value;

function addUserMessage(text) {
  byId("welcome").hidden = true;
  retireNextSteps();
  log.append(box("div", "user-message", box("h2", "sr-only", "Your message"), el("p", "", text)));
  lastMessage = text;
  follow();
}

function showHint() {
  const isSetup = !byId("setup").hidden;
  input.placeholder = input.disabled ? "First finish the steps above" : isSetup ? "Ask a question, or finish the setup to build" : PLACEHOLDER[mode()];
  byId("input-hint").textContent = isRunning ? "You can send again when this run ends." : "Enter sends, Shift+Enter makes a new line.";
}

function setRunning(isActive) {
  isRunning = isActive;
  byId("stop").hidden = !isActive;
  byId("clear").hidden = isActive || log.childElementCount === 0;
  byId("send").disabled = isActive || input.disabled;
  byId("ai").hidden = isActive || !byId("setup").hidden;
  showHint();
}

function send() {
  const text = input.value.trim();
  if (!text || isRunning) return;
  const chosen = mode();
  addUserMessage(text);
  input.value = "";
  setRunning(true);
  showWork(chosen === "ask" ? "Thinking" : "Starting");
  post({ type: "ask", text, mode: chosen });
}

function fillInput(text) {
  input.value = text;
  input.focus();
  input.setSelectionRange(text.length, text.length);
}

const WELCOME = {
  ask: "Ask about Solana or the files in your folder. Ask never changes anything.",
  agent: "Say it in your own words, or start with an example:",
  demo: "The demo has no AI. It always builds the same small counter, whatever you write. Choose an AI below to build your own idea.",
};

function showMode() {
  const chosen = mode();
  showHint();
  byId("welcome-title").textContent = chosen === "ask" ? "What do you want to know?" : "What do you want to build?";
  byId("welcome-text").textContent = WELCOME[chosen === "agent" && isDemo() ? "demo" : chosen];
  byId("way").hidden = chosen === "ask";
  byId("examples").replaceChildren(...(chosen === "agent" && isDemo() ? DEMO_EXAMPLES : EXAMPLES[chosen]).map((example) => box("li", "", button(example, "link", () => fillInput(example)))));
}

function setMode(value) {
  document.querySelector(`input[name="mode"][value="${value}"]`).checked = true;
  showMode();
}

function fillSelect(select, values, selected) {
  select.replaceChildren(
    ...values.map(([value, label]) => {
      const option = el("option", "", label);
      option.value = value;
      return option;
    }),
  );
  select.value = selected;
}

function applySettings(message) {
  const next = readSettings(message);
  if (!next) return;
  const isOtherAi = settings?.provider !== next.provider;
  settings = next;
  if (isOtherAi) showMode();
  const { providers, provider, model } = settings;
  const current = providers.find((item) => item.id === provider);
  const models = current.models.includes(model) ? current.models : [model, ...current.models];
  fillSelect(byId("provider"), providers.map((item) => [item.id, str(item.label, 60)]), provider);
  fillSelect(byId("model"), models.map((name) => [name, name]), model);
  byId("ai-summary").textContent = `${str(current.label, 60)}, ${model}`;
  byId("ai-key").hidden = settings.key === "not needed";
  renderSetup(settings);
  if (isRunning) byId("ai").hidden = true;
  showHint();
  if (settings.tools && isCheckingTools) {
    isCheckingTools = false;
    const missing = settings.tools.filter((tool) => !tool.ok).map((tool) => tool.name);
    const text = missing.length === 0 ? "All tools are installed." : `Needs your attention: ${missing.join(", ")}.`;
    showDone(text);
    announce(text);
  }
}

function checkTools() {
  isCheckingTools = true;
  showWork("Checking your tools");
  action("checkTools");
}

function showNotice(message) {
  const node = box("div", "notice", el("p", "", str(message.text, 2000)), list(message.actions).length > 0 && actionButtons(message.actions));
  // While a run goes on, a notice belongs to the step it is about.
  (isRunning && currentContent() ? currentContent() : log).append(node);
}

function endOfRun(message) {
  closeAllQuestions();
  endRun(message.outcome);
  setRunning(false);
  const isAnswer = log.lastElementChild?.matches(".answer") === true;
  const text = isAnswer ? "The answer is here." : Object.hasOwn(ENDINGS, message.outcome) ? ENDINGS[message.outcome] : "";
  showDone(isAnswer ? "" : text);
  // An error announces itself.
  if (message.outcome !== "failed") announce(text);
}

const handlers = {
  settings: applySettings,
  userMessage: (m) => addUserMessage(str(m.text)),
  runStarted: (m) => {
    setRunning(true);
    startRun(m.steps);
  },
  response: (m) => log.append(answer(str(m.text))),
  notice: showNotice,
  error: showError,
  step: (m) => isStep(m.step) && isStatus(m.status) && setStep(m.step, m.status, str(m.text, 500)),
  plan: (m) => showPlan(m.plan),
  build: showBuild,
  approval: ask,
  approvalClosed: (m) => closeQuestion(m.id, m.approved === true),
  log: (m) => isStep(m.step) && addOutput(m.step, str(m.text)),
  tests: (m) => showTests(m.tests),
  findings: (m) => showFindings(m.summary, m.findings),
  result: showResult,
  insertCode: () => {
    showDone("Code inserted.");
    announce("Code inserted.");
  },
  runEnded: endOfRun,
};

function connectControls() {
  byId("form").addEventListener("submit", (event) => {
    event.preventDefault();
    send();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
  });
  document.querySelectorAll('input[name="mode"]').forEach((radio) => radio.addEventListener("change", showMode));
  byId("stop").addEventListener("click", () => {
    showWork("Stopping");
    announce("Stopping");
    post({ type: "cancelRun" });
  });
  byId("clear").addEventListener("click", () => {
    log.replaceChildren();
    byId("clear").hidden = true;
    byId("ready").hidden = true;
    byId("welcome").hidden = !byId("setup").hidden;
    showDone();
    post({ type: "clearHistory" });
    input.focus();
  });
  byId("provider").addEventListener("change", (event) => {
    const chosen = settings.providers.find((item) => item.id === event.target.value);
    post({ type: "setProvider", provider: chosen.id, model: chosen.models[0] });
  });
  byId("model").addEventListener("change", (event) => post({ type: "setProvider", provider: settings.provider, model: event.target.value }));
  byId("ai-key").addEventListener("click", () => action("setKey"));
  byId("ai-tools").addEventListener("click", checkTools);
}

definePageAction("change", (programName) => {
  setMode("agent");
  fillInput(`Change ${programName || "the program"}: `);
});
definePageAction("switchToBuild", () => {
  setMode("agent");
  fillInput(lastMessage);
});

window.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || typeof message !== "object" || !Object.hasOwn(handlers, message.type)) return;
  try {
    handlers[message.type](message);
  } catch (err) {
    console.warn("SolanaPilot: a message could not be shown.", err);
  }
});

connectControls();
showMode();
setRunning(false);
post({ type: "ready" });
