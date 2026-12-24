// First use: choose an AI, add a key, check the tools. One thing at a time, each with its result.
import { action, box, button, byId, el, list, mark, post, spoken, str } from "./dom.js";
import { copyButton } from "./parts.js";
import { announce } from "./status.js";

const WORDS = { done: "done", waiting: "do this now", todo: "later", running: "in progress", failed: "needs attention", skipped: "not needed" };
const input = byId("input");

let isChoosing = false;
let wasOpen = false;

function row(title, state, text, ...content) {
  const heading = box("h3", "", title, spoken(` (${WORDS[state]})`));
  return box("li", `step ${state}`, mark(state), box("div", "step-head", heading, text && el("p", "step-text", text)), ...content);
}

/** "Demo (no AI, fixed example)" is a name and a note. */
function providerChoice(provider, isCurrent) {
  const [, name, note] = /^(.*?)(?: \((.*)\))?$/.exec(provider.label);
  const choice = button("", "choice", () => {
    isChoosing = false;
    post({ type: "setProvider", provider: provider.id, model: provider.models[0] });
  });
  choice.append(el("span", "choice-name", name), " ", el("span", "choice-note", note ?? ""));
  if (isCurrent) choice.setAttribute("aria-current", "true");
  return box("li", "", choice);
}

function providerStep(settings, provider) {
  if (settings.providerChosen && !isChoosing) {
    const change = button("Change", "link", () => {
      isChoosing = true;
      renderSetup(settings);
      byId("setup").querySelector(".choice").focus();
    });
    change.setAttribute("aria-label", "Change the AI");
    const node = row("Choose an AI", "done", provider.label);
    node.querySelector(".step-head").append(change);
    return node;
  }
  const choices = (needsKey) =>
    settings.providers
      .filter((item) => item.id !== "custom" && item.needsKey === needsKey)
      .map((item) => providerChoice(item, settings.providerChosen && item.id === provider.id));
  return row(
    "Choose an AI",
    "waiting",
    "It writes your program.",
    box(
      "div",
      "step-body",
      el("p", "list-title", "With your own key"),
      box("ul", "choices", ...choices(true)),
      el("p", "list-title", "Without a key"),
      box("ul", "choices", ...choices(false)),
      el("p", "hint", "Just looking? The demo always builds the same small counter, with a real build, real tests and a real deploy."),
    ),
  );
}

function keyStep(settings, provider) {
  const title = "Add your key";
  if (!settings.providerChosen || isChoosing) return row(title, "todo", "");
  if (settings.key === "not needed") {
    const text = provider.id === "ollama" ? "Not needed. Ollama has to be running on this computer." : "Not needed.";
    const test = provider.id === "ollama" && box("div", "step-body", settings.keyProblem && el("p", "problem", settings.keyProblem), button("Test the connection", "link", () => action("testConnection")));
    return row(title, settings.keyProblem ? "failed" : "skipped", text, test);
  }
  const add = (label) => button(label, "primary", () => action("setKey"));
  if (settings.key === "saved" && !settings.keyProblem) return row(title, "done", "Saved on this computer.");
  if (settings.key === "saved") {
    const problem = el("p", "problem", settings.keyProblem);
    return row(title, "failed", "The check did not work.", box("div", "step-body", problem, box("div", "answers", add("Change key"), button("Test again", "secondary", () => action("testConnection")))));
  }
  const text = `Create a key on the website of ${provider.label} and paste it here. It is kept in your system's secret storage and sent only to ${provider.label}.`;
  const get = provider.keyUrl && button("Create a key", "secondary", () => action("getKey"));
  return row(title, "waiting", "", box("div", "step-body", el("p", "", text), box("div", "answers", add("Add key"), get)));
}

function missingTool(tool) {
  const install = button("How to install", "link", () => post({ type: "toolHelp", tool: tool.name }));
  install.setAttribute("aria-label", `How to install ${tool.name}`);
  const command = tool.command && box("div", "command", el("code", "", tool.command), copyButton("Copy", tool.command));
  return box(
    "li",
    "failed",
    mark("failed"),
    box("p", "", el("strong", "", tool.name), `: ${tool.text}`),
    tool.help && el("p", "advice", tool.help),
    command,
    install,
  );
}

function toolStep(settings, isTurn) {
  const title = "Check your tools";
  if (!settings.tools) return row(title, "running", "Checking what is installed");
  const missing = settings.tools.filter((tool) => !tool.ok);
  if (missing.length === 0) return row(title, "done", `All ${settings.tools.length} are installed.`);
  const text = missing.length === 1 ? "1 needs your attention." : `${missing.length} need your attention.`;
  if (!isTurn) return row(title, "todo", text);
  return row(
    title,
    "waiting",
    text,
    box(
      "div",
      "step-body",
      box("ul", "marked-list", ...missing.map(missingTool)),
      settings.toolNote && el("p", "hint", settings.toolNote),
      box("div", "answers", button("Check again", "primary", () => action("checkTools"))),
      el("p", "hint", "Questions work already: choose Ask below. Building needs all tools."),
    ),
  );
}

function folderStep(settings, isTurn) {
  const title = "Open a folder";
  if (!isTurn) return row(title, "todo", "");
  const open = button("Open folder", "primary", () => action("openFolder"));
  return row(title, "waiting", "", box("div", "step-body", el("p", "", "Your program is written there. An empty folder is best."), box("div", "answers", open)));
}

/** Building and testing work without a wallet, so this is a hint and not a setup step. */
function renderWallet(settings) {
  const section = byId("no-wallet");
  section.hidden = !settings.noWallet;
  if (section.hidden || section.childElementCount > 0) return;
  const command = "solana-keygen new";
  section.append(
    el("p", "", "You have no Solana wallet yet. You need one to deploy. Create it in a terminal:"),
    box("div", "command", el("code", "", command), copyButton("Copy", command)),
    button("Check again", "link", () => action("checkTools")),
  );
}

const hasAi = (settings) => settings.providerChosen && settings.key !== "missing" && !settings.keyProblem && !isChoosing;
const hasTools = (settings) => settings.tools?.every((tool) => tool.ok) === true;

/** While the tools are still being checked, a user who has set up everything else sees no setup. */
const isReady = (settings) => hasAi(settings) && settings.hasFolder && (hasTools(settings) || (!settings.tools && !wasOpen));

export function renderSetup(settings) {
  const section = byId("setup");
  const provider = settings.providers.find((item) => item.id === settings.provider);
  const hadFocus = section.contains(document.activeElement) || document.activeElement === document.body;
  const ready = isReady(settings);
  const steps = [providerStep(settings, provider), keyStep(settings, provider), toolStep(settings, hasAi(settings))];
  if (!settings.hasFolder) steps.push(folderStep(settings, hasAi(settings) && hasTools(settings)));
  byId("setup-steps").replaceChildren(...steps);
  byId("setup-title").textContent = settings.hasFolder ? "Set up in three steps" : "Set up in four steps";
  section.hidden = ready;
  renderWallet(settings);
  byId("welcome").hidden = !ready || byId("log").childElementCount > 0;
  if (ready && wasOpen) {
    byId("ready").hidden = false;
    byId("ready-text").textContent = `Setup is done. Your programs are written by ${str(provider.label, 60)}.`;
    announce("Setup is done. Describe what you want to build.");
  }
  // Questions need only the AI, so the input opens as soon as that works.
  input.disabled = !hasAi(settings);
  byId("ai").hidden = !ready;
  byId("send").disabled = input.disabled || settings.running;
  if (ready && wasOpen && hadFocus) input.focus();
  wasOpen = !ready;
}

/** Reads the settings message. Returns undefined when it does not make sense. */
export function readSettings(message) {
  const providers = list(message.providers, 20).filter((item) => typeof item.id === "string" && typeof item.label === "string" && Array.isArray(item.models) && item.models.length > 0);
  const current = providers.find((item) => item.id === message.provider);
  if (!current) return undefined;
  const tools = Array.isArray(message.tools) ? list(message.tools, 20).filter((tool) => typeof tool.name === "string") : undefined;
  return {
    provider: current.id,
    model: str(message.model, 200) || current.models[0],
    providers,
    providerChosen: message.providerChosen === true,
    key: str(message.key, 20),
    keyProblem: str(message.keyProblem, 500),
    tools: tools?.map((tool) => ({ ok: tool.ok === true, name: str(tool.name, 60), text: str(tool.text, 400), help: str(tool.help, 200), command: str(tool.command, 200) })),
    toolNote: str(message.toolNote, 400),
    hasFolder: message.hasFolder === true,
    noWallet: message.noWallet === true,
    running: message.running === true,
  };
}
