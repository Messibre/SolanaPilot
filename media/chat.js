// SolanaPilot Chat Webview Client Script
// Every message from the extension is treated as untrusted: types are allow-listed, fields are
// type-checked, text is length-capped and only ever rendered with textContent.
(function () {
  // @ts-ignore acquireVsCodeApi is injected by VS Code
  const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : { postMessage: function () {} };

  const MAX_TEXT = 100000;
  const STAGES = ["PLAN", "GENERATE", "BUILD", "FIX", "TEST", "REVIEW", "DEPLOY", "REGISTER"];
  const STATUSES = ["running", "completed", "failed"];
  const OUTCOME_TEXT = {
    done: "Run finished.",
    cancelled: "Run cancelled.",
    failed: "Run failed.",
    budget_exhausted: "Run stopped: step budget exhausted.",
  };
  const MODELS = {
    gemini: ["gemini-2.0-flash", "gemini-2.5-pro"],
    anthropic: ["claude-sonnet-4-5", "claude-opus-4-1"],
    openaiCompatible: ["gpt-4o", "gpt-4o-mini"],
    ollama: ["llama3.1", "qwen2.5-coder"],
    mock: ["mock"],
  };

  let currentMode = "ask";
  let activePreviewId = null;
  let runActive = false;

  const $ = (id) => document.getElementById(id);
  const chatForm = $("chat-form");
  const chatInput = $("chat-input");
  const clearBtn = $("clear-btn");
  const cancelRunBtn = $("cancel-run-btn");
  const chatFeed = $("chat-feed");
  const modeAskBtn = $("mode-ask");
  const modeAgentBtn = $("mode-agent");
  const providerSelect = $("provider-select");
  const modelSelect = $("model-select");
  const statusLine = $("status-line");

  const pipelineSection = $("pipeline-progress");
  const pipelineCurrentStep = $("pipeline-current-step");
  const stageList = $("stage-list");
  const budgetVal = $("budget-val");
  const budgetBarFill = $("budget-bar-fill");

  const errorBanner = $("error-banner");
  const errorCategory = $("error-category");
  const errorMessage = $("error-message");
  const errorDetails = $("error-details");
  const errorDetailText = $("error-detail-text");
  const errorDismiss = $("error-dismiss");

  const planPreview = $("plan-preview");
  const planDetails = $("plan-details");
  const planApproveBtn = $("plan-approve-btn");
  const planCancelBtn = $("plan-cancel-btn");

  const reviewFindings = $("review-findings");
  const findingsList = $("findings-list");
  const reviewSummaryBadge = $("review-summary-badge");
  const buildLog = $("build-log");
  const buildLogContent = $("build-log-content");
  const receiptSummary = $("receipt-summary");
  const receiptGrid = $("receipt-grid");

  // ---------- validation helpers ----------
  function str(v, max) {
    if (typeof v !== "string") return null;
    const limit = max || MAX_TEXT;
    return v.length > limit ? v.slice(0, limit) + "\n… [truncated]" : v;
  }
  function int(v) {
    return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
  }
  function oneOf(v, list) {
    return typeof v === "string" && list.indexOf(v) !== -1 ? v : null;
  }

  // ---------- UI state ----------
  function setStatus(text) {
    if (statusLine) statusLine.textContent = text || "";
  }

  function setMode(mode) {
    currentMode = mode;
    const ask = mode === "ask";
    modeAskBtn?.classList.toggle("active", ask);
    modeAgentBtn?.classList.toggle("active", !ask);
    modeAskBtn?.setAttribute("aria-pressed", String(ask));
    modeAgentBtn?.setAttribute("aria-pressed", String(!ask));
  }

  function setRunActive(active) {
    runActive = active;
    cancelRunBtn?.classList.toggle("hidden", !active);
  }

  function fillModels(provider, selected) {
    if (!modelSelect) return;
    const models = (MODELS[provider] || []).slice();
    if (selected && models.indexOf(selected) === -1) models.unshift(selected);
    modelSelect.textContent = "";
    models.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      modelSelect.appendChild(opt);
    });
    if (selected) modelSelect.value = selected;
  }

  function showError(text, detail) {
    if (!errorBanner) return;
    if (errorCategory) errorCategory.textContent = "[error]";
    if (errorMessage) errorMessage.textContent = text || "An unexpected error occurred.";
    const hasDetail = typeof detail === "string" && detail.length > 0;
    errorDetails?.classList.toggle("hidden", !hasDetail);
    if (errorDetails) errorDetails.open = false;
    if (errorDetailText) errorDetailText.textContent = hasDetail ? detail : "";
    errorBanner.classList.remove("hidden");
  }

  function hideError() {
    errorBanner?.classList.add("hidden");
  }

  function showPipeline() {
    pipelineSection?.classList.remove("hidden");
  }

  function updatePipelineStage(stage, status, text) {
    if (!stageList) return;
    showPipeline();
    const item = stageList.querySelector(`[data-stage="${stage}"]`);
    if (item) {
      item.classList.remove("running", "completed", "failed");
      item.classList.add(status);
      item.setAttribute("aria-label", `${stage}: ${status}`);
    }
    if (pipelineCurrentStep) pipelineCurrentStep.textContent = text || `${stage} ${status}`;
  }

  function updateBudget(used, max) {
    if (!budgetVal || !budgetBarFill) return;
    showPipeline();
    budgetVal.textContent = `${used} / ${max} steps`;
    // CSSOM writes are allowed by the CSP (inline style attributes are not).
    budgetBarFill.style.width = `${Math.min(100, Math.round((used / max) * 100))}%`;
  }

  function appendChatMessage(text, sender, mode) {
    if (!chatFeed) return;
    chatFeed.querySelector(".chat-welcome")?.remove();

    const msgItem = document.createElement("div");
    msgItem.className = `message-item ${sender}`;
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    renderFormattedText(bubble, text);

    const meta = document.createElement("div");
    meta.className = "message-meta";
    const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    meta.textContent = `${sender === "user" ? "You" : "SolanaPilot"} • ${timeStr}${mode ? ` [${mode}]` : ""}`;

    msgItem.appendChild(bubble);
    msgItem.appendChild(meta);
    chatFeed.appendChild(msgItem);
    chatFeed.scrollTop = chatFeed.scrollHeight;
  }

  function renderFormattedText(container, rawText) {
    const lines = (rawText || "").split("\n");
    let inCode = false;
    let codeLang = "";
    let codeBuffer = [];
    for (const line of lines) {
      if (line.startsWith("```")) {
        if (!inCode) {
          inCode = true;
          codeLang = line.slice(3).trim();
          codeBuffer = [];
        } else {
          inCode = false;
          appendCodeBlock(container, codeBuffer.join("\n"), codeLang);
        }
      } else if (inCode) {
        codeBuffer.push(line);
      } else {
        const p = document.createElement("p");
        p.textContent = line;
        container.appendChild(p);
      }
    }
    if (inCode && codeBuffer.length > 0) appendCodeBlock(container, codeBuffer.join("\n"), codeLang);
  }

  function appendCodeBlock(container, code, lang) {
    const wrapper = document.createElement("div");
    wrapper.className = "code-block-wrapper";
    const header = document.createElement("div");
    header.className = "code-header";
    const langSpan = document.createElement("span");
    langSpan.textContent = lang || "code";
    const actions = document.createElement("div");
    actions.className = "code-actions";

    const copyBtn = document.createElement("button");
    copyBtn.className = "code-btn";
    copyBtn.type = "button";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", function () {
      navigator.clipboard?.writeText(code).then(() => {
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1500);
      });
    });

    const insertBtn = document.createElement("button");
    insertBtn.className = "code-btn";
    insertBtn.type = "button";
    insertBtn.textContent = "Insert";
    insertBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "insertCode", code: code });
    });

    actions.appendChild(copyBtn);
    actions.appendChild(insertBtn);
    header.appendChild(langSpan);
    header.appendChild(actions);
    const pre = document.createElement("pre");
    pre.className = "code-content";
    const codeEl = document.createElement("code");
    codeEl.textContent = code;
    pre.appendChild(codeEl);
    wrapper.appendChild(header);
    wrapper.appendChild(pre);
    container.appendChild(wrapper);
  }

  function renderPlanPreview(previewId, files) {
    activePreviewId = previewId;
    if (!planPreview || !planDetails) return;
    planDetails.textContent = "";
    const valid = files.filter((f) => f && typeof f.path === "string" && typeof f.content === "string");
    if (valid.length) {
      const ul = document.createElement("ul");
      ul.className = "preview-files-list";
      valid.forEach((f) => {
        const li = document.createElement("li");
        li.textContent = `${f.path} (${f.content.length} bytes)`;
        ul.appendChild(li);
      });
      planDetails.appendChild(ul);
    } else {
      planDetails.textContent = "No specific files in this plan.";
    }
    planPreview.classList.remove("hidden");
    planApproveBtn?.focus();
  }

  function hidePlanPreview() {
    activePreviewId = null;
    planPreview?.classList.add("hidden");
  }

  function renderFindings(findings) {
    if (!reviewFindings || !findingsList) return;
    findingsList.textContent = "";
    let n = 0;
    findings.forEach((f) => {
      const severity = f && oneOf(f.severity, ["low", "medium", "high"]);
      const title = f && str(f.title, 500);
      if (!severity || !title) return;
      const li = document.createElement("li");
      li.className = `finding finding-${severity}`;
      li.textContent = `[${severity}] ${title}`;
      findingsList.appendChild(li);
      n++;
    });
    if (reviewSummaryBadge) reviewSummaryBadge.textContent = `${n} ${n === 1 ? "Issue" : "Issues"}`;
    reviewFindings.classList.remove("hidden");
  }

  function renderReceipt(items) {
    if (!receiptSummary || !receiptGrid) return;
    receiptGrid.textContent = "";
    items.forEach((it) => {
      const label = it && str(it.label, 100);
      const value = it && str(it.value, 500);
      if (!label || value === null) return;
      const dt = document.createElement("div");
      dt.className = "receipt-label";
      dt.textContent = label;
      const dd = document.createElement("div");
      dd.className = "receipt-value";
      dd.textContent = value;
      receiptGrid.appendChild(dt);
      receiptGrid.appendChild(dd);
    });
    receiptSummary.classList.remove("hidden");
  }

  function handleSend() {
    if (!chatInput) return;
    const text = chatInput.value.trim();
    if (!text) return;
    appendChatMessage(text, "user", currentMode);
    chatInput.value = "";
    chatInput.style.height = "auto";
    hideError();
    setRunActive(true);
    setStatus(currentMode === "agent" ? "Agent is working…" : "Thinking…");
    vscode.postMessage({ type: "ask", text: text, mode: currentMode });
  }

  // ---------- user events ----------
  modeAskBtn?.addEventListener("click", () => setMode("ask"));
  modeAgentBtn?.addEventListener("click", () => setMode("agent"));
  errorDismiss?.addEventListener("click", () => hideError());

  chatForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    handleSend();
  });

  clearBtn?.addEventListener("click", () => {
    if (chatFeed) {
      chatFeed.textContent = "";
      const welcome = document.createElement("div");
      welcome.className = "chat-welcome";
      const h = document.createElement("p");
      h.className = "welcome-heading";
      h.textContent = "Welcome to SolanaPilot";
      welcome.appendChild(h);
      chatFeed.appendChild(welcome);
    }
    vscode.postMessage({ type: "clearHistory" });
  });

  cancelRunBtn?.addEventListener("click", () => {
    if (runActive) vscode.postMessage({ type: "cancelRun" });
  });

  providerSelect?.addEventListener("change", () => {
    const provider = providerSelect.value;
    fillModels(provider, (MODELS[provider] || [])[0]);
    vscode.postMessage({ type: "setProvider", provider: provider, model: modelSelect ? modelSelect.value : "" });
  });

  modelSelect?.addEventListener("change", () => {
    vscode.postMessage({ type: "setProvider", provider: providerSelect ? providerSelect.value : "gemini", model: modelSelect.value });
  });

  chatInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  chatInput?.addEventListener("input", () => {
    chatInput.style.height = "auto";
    chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + "px";
  });

  planApproveBtn?.addEventListener("click", () => {
    if (!activePreviewId) return;
    vscode.postMessage({ type: "workspacePreviewChoice", previewId: activePreviewId, choice: "write" });
    hidePlanPreview();
    setStatus("Plan approved. Writing files…");
  });

  planCancelBtn?.addEventListener("click", () => {
    if (!activePreviewId) return;
    vscode.postMessage({ type: "workspacePreviewChoice", previewId: activePreviewId, choice: "cancel" });
    hidePlanPreview();
  });

  // ---------- messages from the extension (untrusted) ----------
  function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;
    switch (msg.type) {
      case "response": {
        const text = str(msg.text);
        if (text !== null) appendChatMessage(text, "assistant", oneOf(msg.mode, ["ask", "agent"]));
        break;
      }
      case "thinking":
        setStatus(str(msg.text, 500) || "Thinking…");
        if (pipelineCurrentStep && typeof msg.text === "string") pipelineCurrentStep.textContent = str(msg.text, 500);
        break;
      case "error":
        showError(str(msg.text, 2000) || "An unknown error occurred", str(msg.detail, 20000));
        break;
      case "workspacePreview": {
        const id = str(msg.previewId, 256);
        if (id) renderPlanPreview(id, Array.isArray(msg.files) ? msg.files.slice(0, 500) : []);
        break;
      }
      case "insertCode":
        // Acknowledgement that the extension inserted code. Never echo it back.
        setStatus("Code inserted into the editor.");
        break;
      case "modeSuggestion":
        if (oneOf(msg.mode, ["ask", "agent"])) setStatus(`Tip: this request may work better in ${msg.mode === "agent" ? "Agent" : "Ask"} mode.`);
        break;
      case "settings": {
        const provider = oneOf(msg.provider, Object.keys(MODELS));
        if (provider && providerSelect) providerSelect.value = provider;
        fillModels(provider || (providerSelect ? providerSelect.value : "gemini"), str(msg.model, 200));
        break;
      }
      case "runEnded": {
        const outcome = oneOf(msg.outcome, Object.keys(OUTCOME_TEXT));
        if (!outcome) break;
        setRunActive(false);
        hidePlanPreview();
        setStatus(str(msg.text, 500) || OUTCOME_TEXT[outcome]);
        if (pipelineCurrentStep && !pipelineSection?.classList.contains("hidden")) pipelineCurrentStep.textContent = OUTCOME_TEXT[outcome];
        if (outcome === "budget_exhausted") showError(OUTCOME_TEXT[outcome], str(msg.text, 2000));
        break;
      }
      case "pipelineStage": {
        const stage = oneOf(msg.stage, STAGES);
        const status = oneOf(msg.status, STATUSES);
        if (stage && status) {
          setRunActive(true);
          updatePipelineStage(stage, status, str(msg.text, 500));
        }
        break;
      }
      case "budget": {
        const used = int(msg.usedSteps);
        const max = int(msg.maxSteps);
        if (used !== null && max) updateBudget(used, max);
        break;
      }
      case "buildLog": {
        const text = str(msg.text, 50000);
        if (text !== null && buildLog && buildLogContent) {
          buildLogContent.textContent = text;
          buildLog.classList.remove("hidden");
        }
        break;
      }
      case "reviewFindings":
        if (Array.isArray(msg.findings)) renderFindings(msg.findings.slice(0, 200));
        break;
      case "receipt":
        if (Array.isArray(msg.items)) renderReceipt(msg.items.slice(0, 50));
        break;
      default:
        // Unknown message types are ignored.
        break;
    }
  }

  window.addEventListener("message", (event) => {
    try {
      handleMessage(event.data);
    } catch (err) {
      // A malformed message must never break the UI.
      console.warn("[SolanaPilot webview] ignored malformed message", err);
    }
  });

  fillModels(providerSelect ? providerSelect.value : "gemini");
  vscode.postMessage({ type: "ready" });
})();
