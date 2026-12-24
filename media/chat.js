// The panel's page. Messages from the extension are checked before use, text is limited in length,
// and everything is shown with textContent, so generated text can never become HTML or script.
(function () {
  "use strict";
  const vscode = acquireVsCodeApi();

  const MAX_TEXT = 100000;
  const MAX_LOG = 200000;
  const STEPS = {
    plan: "Plan",
    files: "Files",
    build: "Build",
    tests: "Tests",
    review: "Review",
    deploy: "Deploy",
    register: "Registry",
  };
  const STATUS_WORD = { running: "in progress", done: "done", failed: "failed", skipped: "skipped", cancelled: "stopped" };
  const EXAMPLES = [
    "A counter that only I can increase",
    "A tip jar where only the owner can take out the money",
    "A vote with two options where each wallet votes once",
  ];

  const $ = (id) => document.getElementById(id);
  const feed = $("feed");
  const log = $("log");
  const input = $("input");
  const statusLine = $("status");

  let settings = null;
  let running = false;
  let run = null; // the list element and step elements of the current run
  const approvals = new Map();

  // ---------- small helpers ----------
  function str(value, max) {
    if (typeof value !== "string") return "";
    const limit = max || MAX_TEXT;
    return value.length > limit ? value.slice(0, limit) + "\n[cut]" : value;
  }
  const list = (value, max) => (Array.isArray(value) ? value.slice(0, max || 200) : []).filter((v) => v !== null && v !== undefined);
  const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(label, className, onClick) {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }
  function post(message) {
    vscode.postMessage(message);
  }
  function setStatus(text) {
    statusLine.textContent = text;
  }

  /** Adds content and keeps the newest text in view, unless the user has scrolled up to read. */
  function append(parent, node) {
    const atEnd = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
    parent.appendChild(node);
    if (atEnd) feed.scrollTop = feed.scrollHeight;
    return node;
  }

  function actionButtons(actions) {
    const row = el("div", "actions");
    list(actions, 6).forEach((item, i) => {
      if (typeof item.action !== "string" || !item.label) return;
      row.appendChild(button(str(item.label, 60), i === 0 ? "secondary" : "quiet", () => post({ type: "action", action: item.action })));
    });
    return row;
  }

  function definitions(items) {
    const dl = el("dl", "facts");
    list(items, 40).forEach((item) => {
      if (!item.label) return;
      dl.appendChild(el("dt", "", str(item.label, 100)));
      dl.appendChild(el("dd", "", str(item.value, 500)));
    });
    return dl;
  }

  // ---------- messages ----------
  function addUserMessage(text) {
    $("welcome").hidden = true;
    const node = el("div", "user-message");
    node.appendChild(el("span", "sr-only", "You: "));
    node.appendChild(el("p", "", text));
    log.appendChild(node);
    feed.scrollTop = feed.scrollHeight;
  }

  function codeBlock(code, language) {
    const figure = el("figure", "code");
    const bar = el("figcaption");
    bar.appendChild(el("span", "", language || "code"));
    const copy = button("Copy", "quiet", () => {
      navigator.clipboard.writeText(code).then(
        () => setStatus("Copied."),
        () => setStatus("Copying did not work. Select the text instead."),
      );
    });
    bar.appendChild(copy);
    bar.appendChild(button("Insert at cursor", "quiet", () => post({ type: "insertCode", code })));
    const pre = el("pre");
    pre.tabIndex = 0;
    pre.appendChild(el("code", "", code));
    figure.appendChild(bar);
    figure.appendChild(pre);
    return figure;
  }

  /** Shows paragraphs, "- " lists and ``` code. Everything else stays plain text. */
  function formatted(text) {
    const box = el("div", "answer");
    let code = null;
    let bullets = null;
    text.split("\n").forEach((line) => {
      if (/^\s*```/.test(line)) {
        if (code) box.appendChild(codeBlock(code.lines.join("\n"), code.language));
        code = code ? null : { language: line.replace(/^\s*```/, "").trim().slice(0, 30), lines: [] };
        bullets = null;
      } else if (code) {
        code.lines.push(line);
      } else if (/^\s*[-*] /.test(line)) {
        if (!bullets) bullets = box.appendChild(el("ul"));
        bullets.appendChild(el("li", "", line.replace(/^\s*[-*] /, "")));
      } else if (line.trim()) {
        bullets = null;
        box.appendChild(el("p", "", line));
      }
    });
    if (code) box.appendChild(codeBlock(code.lines.join("\n"), code.language));
    return box;
  }

  // ---------- one run ----------
  function startRun() {
    const node = el("ol", "run");
    node.setAttribute("aria-label", "Steps of this run");
    run = { node, steps: {}, wasAdded: false };
  }

  function stepOf(name) {
    if (!run) startRun();
    if (!run.wasAdded) {
      append(log, run.node);
      run.wasAdded = true;
    }
    if (!run.steps[name]) {
      const item = el("li", "step running");
      const head = el("div", "step-head");
      const state = el("span", "step-state");
      state.setAttribute("aria-hidden", "true");
      const text = el("span", "step-text");
      const spoken = el("span", "sr-only");
      head.append(state, el("h3", "", STEPS[name]), text, spoken);
      item.appendChild(head);
      const body = el("div", "step-body");
      item.appendChild(body);
      append(run.node, item);
      run.steps[name] = { item, text, spoken, body, log: null };
    }
    return run.steps[name];
  }

  function updateStep(name, status, text) {
    const step = stepOf(name);
    step.item.className = "step " + status;
    step.text.textContent = text;
    step.spoken.textContent = " (" + STATUS_WORD[status] + ")";
    setStatus(status === "running" ? text : "");
  }

  function addLog(name, text) {
    const step = stepOf(name);
    if (!step.log) {
      const details = el("details", "output");
      details.appendChild(el("summary", "", "Show output"));
      const pre = el("pre");
      pre.tabIndex = 0;
      details.appendChild(pre);
      append(step.body, details);
      step.log = pre;
    }
    const all = step.log.textContent + text;
    step.log.textContent = all.length > MAX_LOG ? all.slice(-MAX_LOG) : all;
  }

  function addPlan(plan) {
    if (!plan || typeof plan !== "object") return;
    const body = stepOf("plan").body;
    append(body, el("p", "", str(plan.description, 500)));
    const items = el("ul", "plan-items");
    list(plan.instructions, 50).forEach((entry) => {
      const name = typeof entry === "string" ? entry : str(entry.name, 100);
      const item = el("li");
      item.appendChild(el("code", "", name));
      if (entry.description) item.appendChild(document.createTextNode(" " + str(entry.description, 500)));
      items.appendChild(item);
    });
    append(body, items);
    const risks = list(plan.risks, 20).filter((risk) => typeof risk === "string");
    if (risks.length > 0) {
      const details = el("details");
      details.appendChild(el("summary", "", risks.length === 1 ? "1 risk to know" : risks.length + " risks to know"));
      const ul = el("ul");
      risks.forEach((risk) => ul.appendChild(el("li", "", str(risk, 1000))));
      details.appendChild(ul);
      append(body, details);
    }
    if (plan.uncertainty) append(body, el("p", "note", str(plan.uncertainty, 1000)));
  }

  function addTests(tests) {
    const ul = el("ul", "test-list");
    list(tests, 500).forEach((test) => {
      const item = el("li", test.passed === true ? "passed" : "failed");
      item.appendChild(el("span", "mark", test.passed === true ? "Passed" : "Failed"));
      item.appendChild(document.createTextNode(" " + str(test.title, 300)));
      if (test.error) item.appendChild(el("pre", "", str(test.error, 1000)));
      ul.appendChild(item);
    });
    append(stepOf("tests").body, ul);
  }

  function addFindings(summary, findings) {
    const body = stepOf("review").body;
    if (summary) append(body, el("p", "", str(summary, 2000)));
    const words = { high: "Serious", medium: "Medium", low: "Small" };
    const ul = el("ul", "findings");
    list(findings, 100).forEach((finding) => {
      const severity = words[finding.severity] ? finding.severity : "low";
      const item = el("li", "finding " + severity);
      item.appendChild(el("strong", "", words[severity] + ": " + str(finding.issue, 1000)));
      item.appendChild(el("p", "where", str(finding.location, 300)));
      if (finding.suggestion) item.appendChild(el("p", "", str(finding.suggestion, 2000)));
      ul.appendChild(item);
    });
    if (ul.childElementCount > 0) append(body, ul);
  }

  const APPROVAL_STEP = { write: "files", fix: "build", runCode: "build", tests: "tests", override: "review", airdrop: "deploy", deploy: "deploy", register: "register" };

  function addApproval(message) {
    const id = str(message.id, 100);
    const card = el("section", "approval");
    const heading = el("h4", "", str(message.title, 200));
    heading.id = "approval-" + id;
    heading.tabIndex = -1;
    card.setAttribute("aria-labelledby", heading.id);
    card.appendChild(heading);
    if (message.text) card.appendChild(el("p", "", str(message.text, 1000)));
    if (message.warning) card.appendChild(el("p", "warning", str(message.warning, 500)));

    const problems = list(message.problems, 50);
    if (problems.length > 0) {
      const ul = el("ul", "problems");
      problems.forEach((problem) => ul.appendChild(el("li", "", str(problem, 1000))));
      card.appendChild(ul);
    }
    const files = list(message.files, 200).filter((file) => typeof file.path === "string");
    if (files.length > 0) {
      const ul = el("ul", "file-list");
      files.forEach((file) => {
        const item = el("li");
        const open = button(str(file.path, 300), "file", () => post({ type: "viewDiff", id, path: file.path }));
        open.title = "Show the change";
        item.appendChild(open);
        const change = el("span", "change");
        if (file.isNew === true) change.appendChild(el("span", "", "new"));
        change.appendChild(el("span", "added", "+" + count(file.added)));
        change.appendChild(el("span", "removed", "\u2212" + count(file.removed)));
        item.appendChild(change);
        if (file.warning) item.appendChild(el("p", "file-warning", str(file.warning, 300)));
        ul.appendChild(item);
      });
      card.appendChild(ul);
    }
    if (list(message.details).length > 0) card.appendChild(definitions(message.details));

    const row = el("div", "actions");
    const answer = (approved) => post({ type: "approval", id, approved });
    // For problems and for running code the safe answer comes first.
    const isRisky = message.kind === "override";
    const yes = button(str(message.approve, 60), isRisky ? "danger" : "primary", () => answer(true));
    const no = button(str(message.decline, 60), isRisky ? "primary" : "secondary", () => answer(false));
    row.append(...(isRisky ? [no, yes] : [yes, no]));
    card.appendChild(row);

    approvals.set(id, { card, row });
    append(stepOf(APPROVAL_STEP[message.kind] || "files").body, card);
    card.scrollIntoView({ block: "nearest" });
    heading.focus({ preventScroll: true });
    setStatus("Your answer is needed: " + str(message.title, 200));
  }

  function closeApproval(id, approved) {
    const approval = approvals.get(id);
    if (!approval) return;
    approvals.delete(id);
    const hadFocus = approval.card.contains(document.activeElement);
    approval.row.replaceWith(el("p", "answered", approved ? "You approved this." : "Not approved."));
    approval.card.classList.add("closed");
    if (hadFocus) input.focus();
  }

  function addResult(message) {
    const card = el("section", "result");
    if (message.text) card.appendChild(el("p", "result-text", str(message.text, 2000)));
    if (list(message.items).length > 0) card.appendChild(definitions(message.items));
    card.appendChild(actionButtons(message.actions));
    append(log, card);
  }

  function addError(message) {
    const card = el("section", "error");
    card.setAttribute("role", "alert");
    card.appendChild(el("p", "", str(message.text, 3000) || "Something went wrong."));
    if (message.detail) {
      const details = el("details");
      details.appendChild(el("summary", "", "Technical details"));
      details.appendChild(el("pre", "", str(message.detail, 5000)));
      card.appendChild(details);
    }
    card.appendChild(actionButtons(message.actions));
    append(log, card);
  }

  // ---------- setup and settings ----------
  function setupItem(title, isDone, text, buttons) {
    const item = el("li", isDone ? "done" : "open");
    const heading = el("h3", "", title);
    heading.appendChild(el("span", "sr-only", isDone ? " (done)" : " (to do)"));
    item.appendChild(heading);
    if (text instanceof Node) item.appendChild(text);
    else if (text) item.appendChild(el("p", "", text));
    if (buttons.length > 0) {
      const row = el("div", "actions");
      row.append(...buttons);
      item.appendChild(row);
    }
    return item;
  }

  function toolList(tools) {
    const ul = el("ul", "tools");
    tools.forEach((tool) => {
      ul.appendChild(el("li", tool.ok ? "ok" : "missing", str(tool.name, 60) + ": " + str(tool.text, 400)));
    });
    return ul;
  }

  function isReady() {
    return Boolean(settings && settings.providerChosen && settings.key !== "missing" && settings.hasFolder && settings.tools && settings.tools.every((t) => t.ok));
  }

  function renderSetup() {
    const steps = $("setup-steps");
    const chosen = settings.providers.find((p) => p.id === settings.provider);
    const keyDone = settings.providerChosen && settings.key !== "missing";
    const missing = settings.tools ? settings.tools.filter((tool) => !tool.ok) : [];
    const toolsDone = Boolean(settings.tools) && missing.length === 0;
    steps.textContent = "";
    steps.appendChild(
      setupItem(
        "Choose an AI",
        settings.providerChosen,
        settings.providerChosen ? chosen.label : "The AI writes your program. The demo needs no key and always builds the same small counter.",
        settings.providers
          .filter((p) => p.id !== "custom")
          .map((p) => button(p.label, p.id === settings.provider && settings.providerChosen ? "choice chosen" : "choice", () => post({ type: "setProvider", provider: p.id, model: p.models[0] }))),
      ),
    );
    const keyText = settings.key === "not needed" ? chosen.label + " needs no key." : settings.key === "saved" ? "Saved on this computer." : "It is stored in your system's secret storage, and sent only to " + chosen.label + ".";
    steps.appendChild(setupItem("Add your key", keyDone, settings.providerChosen ? keyText : "After you choose an AI.", settings.providerChosen && settings.key === "missing" ? [button("Add key", "primary", () => post({ type: "action", action: "setKey" }))] : []));
    const toolButtons = toolsDone ? [] : [button("Check again", "secondary", () => post({ type: "action", action: "checkTools" }))];
    if (missing.length > 0) toolButtons.unshift(button("How to install", "primary", () => post({ type: "action", action: "installHelp" })));
    steps.appendChild(setupItem("Check your tools", toolsDone, !settings.tools ? "Checking" : toolsDone ? "Everything is installed." : toolList(missing), toolButtons));
    if (!settings.hasFolder) {
      steps.appendChild(setupItem("Open a folder", false, "Your program is written there.", [button("Open folder", "primary", () => post({ type: "action", action: "openFolder" }))]));
    }
    $("setup-title").textContent = settings.hasFolder ? "Set up in three steps" : "Set up in four steps";
    $("setup").hidden = isReady();
  }

  function fillSelect(select, values, selected) {
    select.textContent = "";
    values.forEach(([value, label]) => {
      const option = el("option", "", label);
      option.value = value;
      select.appendChild(option);
    });
    select.value = selected;
  }

  function applySettings(message) {
    const providers = list(message.providers, 20).filter((p) => typeof p.id === "string" && Array.isArray(p.models) && p.models.length > 0);
    const current = providers.find((p) => p.id === message.provider);
    if (!current) return;
    const tools = Array.isArray(message.tools) ? message.tools.filter((t) => t && typeof t.name === "string") : null;
    settings = { provider: current.id, providers, providerChosen: message.providerChosen === true, key: str(message.key, 20), tools, hasFolder: message.hasFolder === true };
    const model = str(message.model, 200) || current.models[0];
    const models = current.models.includes(model) ? current.models : [model, ...current.models];
    fillSelect($("provider"), providers.map((p) => [p.id, str(p.label, 60)]), current.id);
    fillSelect($("model"), models.map((m) => [m, m]), model);
    $("ai-summary").textContent = str(current.label, 60) + ", " + model;
    $("ai-key").hidden = settings.key === "not needed";
    renderSetup();
  }

  function setRunning(active) {
    running = active;
    $("stop").hidden = !active;
    $("clear").hidden = active;
    $("send").disabled = active;
  }

  function send() {
    const text = input.value.trim();
    if (!text || running) return;
    const mode = document.querySelector('input[name="mode"]:checked').value;
    addUserMessage(text);
    input.value = "";
    setRunning(true);
    setStatus(mode === "ask" ? "Thinking" : "Starting");
    post({ type: "ask", text, mode });
  }

  // ---------- events ----------
  $("form").addEventListener("submit", (event) => {
    event.preventDefault();
    send();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      send();
    }
  });
  document.querySelectorAll('input[name="mode"]').forEach((radio) =>
    radio.addEventListener("change", () => {
      input.placeholder = radio.value === "ask" ? "Ask about Solana or your code" : "Describe a program";
    }),
  );
  $("stop").addEventListener("click", () => {
    setStatus("Stopping");
    post({ type: "cancelRun" });
  });
  $("clear").addEventListener("click", () => {
    log.textContent = "";
    run = null;
    $("welcome").hidden = false;
    post({ type: "clearHistory" });
    input.focus();
  });
  $("provider").addEventListener("change", (event) => {
    const chosen = settings.providers.find((p) => p.id === event.target.value);
    post({ type: "setProvider", provider: chosen.id, model: chosen.models[0] });
  });
  $("model").addEventListener("change", (event) => post({ type: "setProvider", provider: settings.provider, model: event.target.value }));
  $("ai-key").addEventListener("click", () => post({ type: "action", action: "setKey" }));
  $("ai-tools").addEventListener("click", () => post({ type: "action", action: "checkTools" }));
  EXAMPLES.forEach((example) => {
    const item = el("li");
    item.appendChild(button(example, "example", () => {
      input.value = example;
      input.focus();
    }));
    $("examples").appendChild(item);
  });

  const handlers = {
    settings: applySettings,
    userMessage: (m) => addUserMessage(str(m.text)),
    runStarted: () => {
      setRunning(true);
      startRun();
    },
    response: (m) => append(log, formatted(str(m.text))),
    notice: (m) => {
      const node = el("div", "notice");
      node.appendChild(el("p", "", str(m.text, 2000)));
      if (m.actions) node.appendChild(actionButtons(m.actions));
      append(log, node);
    },
    error: addError,
    step: (m) => {
      if (STEPS[m.step] && STATUS_WORD[m.status]) updateStep(m.step, m.status, str(m.text, 500));
    },
    plan: (m) => addPlan(m.plan),
    approval: addApproval,
    approvalClosed: (m) => closeApproval(m.id, m.approved === true),
    log: (m) => {
      if (STEPS[m.step]) addLog(m.step, str(m.text));
    },
    tests: (m) => addTests(m.tests),
    findings: (m) => addFindings(m.summary, m.findings),
    result: addResult,
    insertCode: () => setStatus("Code inserted."),
    runEnded: (m) => {
      setRunning(false);
      approvals.forEach((_, id) => closeApproval(id, false));
      run = null;
      setStatus({ done: "Finished.", cancelled: "Stopped.", failed: "It did not work.", budget_exhausted: "The limit for this run is reached." }[m.outcome] || "");
    },
  };

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || typeof message !== "object" || !Object.hasOwn(handlers, message.type)) return;
    try {
      handlers[message.type](message);
    } catch (err) {
      console.warn("SolanaPilot: a message could not be shown.", err);
    }
  });

  post({ type: "ready" });
})();
