import path from "node:path";
import { test, expect, type ThemeName, type Webview } from "./fixtures";

const SCREENS = path.resolve(__dirname, "..", "docs", "release", "screens");

async function sendPrompt(w: Webview, text: string) {
  await w.page.getByLabel("Enter your prompt or command").fill(text);
  await w.page.keyboard.press("Enter");
}

const stage = (w: Webview, name: string) => w.page.locator(`#stage-list [data-stage="${name}"]`);

for (const theme of ["dark", "light"] as ThemeName[]) {
  test.describe(`chat webview — ${theme} theme (T-093)`, () => {
    test.use({ theme });

    test("loads with the real CSP, asks for settings, and shows the configured provider", async ({ webview }) => {
      const { page } = webview;
      const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
      expect(csp).toContain("default-src 'none'");
      expect(csp).toMatch(/script-src 'nonce-[^']+'/);
      // Only the nonce'd external script exists; no inline <script> bodies.
      expect(await page.locator("script:not([src])").count()).toBe(0);

      expect(await webview.posted()).toContainEqual({ type: "ready" });
      await webview.send({ type: "settings", provider: "anthropic", model: "claude-sonnet-4-5" });
      await expect(page.getByLabel("Select AI Provider")).toHaveValue("anthropic");
      await expect(page.getByLabel("Select Model")).toHaveValue("claude-sonnet-4-5");
      // No pipeline events yet: the pipeline panel stays hidden.
      await expect(page.getByLabel("Pipeline status")).toBeHidden();
      await page.screenshot({ path: path.join(SCREENS, `webview-${theme}-idle.png`) });
    });

    test("send a message, see the run, get the answer", async ({ webview }) => {
      const { page } = webview;
      await sendPrompt(webview, "What is a PDA?");
      await expect(page.locator(".message-item.user")).toContainText("What is a PDA?");
      expect(await webview.posted()).toContainEqual({ type: "ask", text: "What is a PDA?", mode: "ask" });
      await expect(page.getByRole("button", { name: "Cancel run" })).toBeVisible();

      await webview.send({ type: "response", text: "A PDA is a program-derived address.\n```rust\nlet x = 1;\n```", mode: "ask" });
      await webview.send({ type: "runEnded", outcome: "done" });
      await expect(page.locator(".message-item.assistant")).toContainText("program-derived address");
      await expect(page.getByRole("button", { name: "Cancel run" })).toBeHidden();
      await expect(page.getByRole("status").filter({ hasText: "Run finished." })).toBeVisible();
    });

    test("agent run replay: plan -> generate -> build error -> fix -> test -> review -> confirm deploy -> done", async ({ webview }) => {
      const { page } = webview;
      await page.getByRole("button", { name: "Agent" }).click();
      await expect(page.getByRole("button", { name: "Agent" })).toHaveAttribute("aria-pressed", "true");
      await sendPrompt(webview, "Build a counter program");
      expect(await webview.posted()).toContainEqual({ type: "ask", text: "Build a counter program", mode: "agent" });

      await webview.send({ type: "pipelineStage", stage: "PLAN", status: "running", text: "Planning…" });
      await expect(page.getByLabel("Pipeline status")).toBeVisible();
      await webview.send({
        type: "workspacePreview",
        previewId: "plan-1",
        files: [
          { path: "programs/counter/src/lib.rs", content: "use anchor_lang::prelude::*;" },
          { path: "tests/counter.ts", content: "describe('counter')" },
        ],
      });
      await expect(page.getByText("programs/counter/src/lib.rs (28 bytes)")).toBeVisible();
      await page.getByRole("button", { name: "Approve & Execute" }).click();
      expect(await webview.posted()).toContainEqual({ type: "workspacePreviewChoice", previewId: "plan-1", choice: "write" });

      const steps: Array<[string, string]> = [
        ["PLAN", "completed"],
        ["GENERATE", "running"],
        ["GENERATE", "completed"],
        ["BUILD", "failed"],
      ];
      for (const [s, st] of steps) await webview.send({ type: "pipelineStage", stage: s, status: st });
      await webview.send({ type: "buildLog", text: "error[E0425]: cannot find value `counter` in this scope" });
      await webview.send({ type: "budget", usedSteps: 6, maxSteps: 20 });
      for (const [s, st] of [["FIX", "running"], ["FIX", "completed"], ["BUILD", "completed"], ["TEST", "completed"], ["REVIEW", "completed"]] as const) {
        await webview.send({ type: "pipelineStage", stage: s, status: st });
      }
      await webview.send({ type: "reviewFindings", findings: [{ severity: "medium", title: "Missing signer check on increment" }] });

      // Confirm deploy is a second approval step.
      await webview.send({ type: "workspacePreview", previewId: "deploy-1", files: [{ path: "deploy: devnet", content: "anchor deploy" }] });
      await page.getByRole("button", { name: "Approve & Execute" }).click();
      expect(await webview.posted()).toContainEqual({ type: "workspacePreviewChoice", previewId: "deploy-1", choice: "write" });
      for (const s of ["DEPLOY", "REGISTER"]) await webview.send({ type: "pipelineStage", stage: s, status: "completed" });
      await webview.send({ type: "budget", usedSteps: 14, maxSteps: 20 });
      await webview.send({ type: "receipt", items: [{ label: "Program ID", value: "Cnt1111111111111111111111111111111111111111" }, { label: "Steps", value: "14" }] });
      await webview.send({ type: "runEnded", outcome: "done" });

      await expect(stage(webview, "FIX")).toHaveClass(/completed/);
      await expect(stage(webview, "BUILD")).toHaveClass(/completed/);
      await expect(stage(webview, "REGISTER")).toHaveClass(/completed/);
      await expect(page.locator("#budget-val")).toHaveText("14 / 20 steps");
      await expect(page.locator("#review-summary-badge")).toHaveText("1 Issue");
      await page.getByText("Build & Fix Compiler Diagnostic Log").click();
      await expect(page.locator("#build-log-content")).toContainText("E0425");
      await expect(page.locator("#receipt-grid")).toContainText("Cnt1111111111111111111111111111111111111111");
      await expect(page.getByRole("button", { name: "Cancel run" })).toBeHidden();
      await page.screenshot({ path: path.join(SCREENS, `webview-${theme}-agent-run.png`), fullPage: true });
    });

    test("cancel a run", async ({ webview }) => {
      const { page } = webview;
      await page.getByRole("button", { name: "Agent" }).click();
      await sendPrompt(webview, "Deploy everything");
      await webview.send({ type: "workspacePreview", previewId: "p-9", files: [{ path: "a.rs", content: "x" }] });
      await page.getByRole("button", { name: "Cancel run" }).click();
      expect(await webview.posted()).toContainEqual({ type: "cancelRun" });

      await webview.send({ type: "runEnded", outcome: "cancelled", text: "Run cancelled." });
      await expect(page.getByRole("status").filter({ hasText: "Run cancelled." })).toBeVisible();
      await expect(page.getByRole("button", { name: "Cancel run" })).toBeHidden();
      await expect(page.getByRole("button", { name: "Approve & Execute" })).toBeHidden();
    });

    test("error with details, and a budget-exhausted run", async ({ webview }) => {
      const { page } = webview;
      await webview.send({ type: "error", text: "Provider returned 401.", detail: "POST /v1/messages -> 401 invalid x-api-key" });
      const banner = page.getByRole("alert");
      await expect(banner).toContainText("Provider returned 401.");
      await expect(page.getByText("POST /v1/messages")).toBeHidden();
      await banner.getByText("Details").click();
      await expect(page.getByText("POST /v1/messages -> 401 invalid x-api-key")).toBeVisible();
      await page.screenshot({ path: path.join(SCREENS, `webview-${theme}-error.png`) });
      await page.getByRole("button", { name: "Dismiss error" }).click();
      await expect(banner).toBeHidden();

      await sendPrompt(webview, "Long task");
      await webview.send({ type: "pipelineStage", stage: "GENERATE", status: "running" });
      await webview.send({ type: "budget", usedSteps: 20, maxSteps: 20 });
      await webview.send({ type: "runEnded", outcome: "budget_exhausted", text: "Used all 20 steps." });
      await expect(page.locator("#budget-val")).toHaveText("20 / 20 steps");
      await expect(page.getByRole("alert")).toContainText("step budget exhausted");
      await expect(page.getByRole("button", { name: "Cancel run" })).toBeHidden();
    });

    test("switch provider and model writes the settings", async ({ webview }) => {
      const { page } = webview;
      await page.getByLabel("Select AI Provider").selectOption("anthropic");
      await expect.poll(async () => (await webview.posted()).filter((m) => m.type === "setProvider").at(-1)).toEqual({
        type: "setProvider",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      });
      await page.getByLabel("Select Model").selectOption("claude-opus-4-1");
      await expect.poll(async () => (await webview.posted()).filter((m) => m.type === "setProvider").at(-1)).toEqual({
        type: "setProvider",
        provider: "anthropic",
        model: "claude-opus-4-1",
      });
      // Only provider ids that solanaPilot.provider accepts are offered.
      const values = await page.getByLabel("Select AI Provider").locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
      expect(values).toEqual(["gemini", "anthropic", "openaiCompatible", "ollama", "mock"]);
    });

    test("Insert sends the code once; the extension's acknowledgement is not echoed back", async ({ webview }) => {
      const { page } = webview;
      await webview.send({ type: "response", text: "```ts\nconst a = 1;\n```", mode: "ask" });
      await page.getByRole("button", { name: "Insert" }).click();
      await webview.send({ type: "insertCode" });
      await expect(page.getByRole("status").filter({ hasText: "Code inserted into the editor." })).toBeVisible();
      const inserts = (await webview.posted()).filter((m) => m.type === "insertCode");
      expect(inserts).toEqual([{ type: "insertCode", code: "const a = 1;" }]);
    });

    test("untrusted messages (unknown type, oversize, malformed, HTML) are ignored safely", async ({ webview }) => {
      const { page } = webview;
      await webview.send({ type: "evilCommand", run: "rm -rf /" });
      await webview.send({ type: "pipelineStage", stage: "<script>", status: "running" });
      await webview.send({ type: "workspacePreview", previewId: "x", files: [{ path: 1 }, null, { path: "ok.rs", content: "y" }] });
      await webview.send({ type: "budget", usedSteps: "lots", maxSteps: -1 });
      await webview.send({ type: "response", text: '<img src=x onerror="window.__pwned=1">', mode: "ask" });
      await webview.send({ type: "response", text: "A".repeat(250_000), mode: "ask" });

      await expect(page.getByText('<img src=x onerror="window.__pwned=1">')).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
      await expect(page.getByText("… [truncated]")).toBeVisible();
      await expect(page.getByText("ok.rs (1 bytes)")).toBeVisible();
      await expect(page.getByLabel("Pipeline status")).toBeHidden(); // invalid stage/budget ignored

      // The UI still works afterwards.
      await sendPrompt(webview, "still alive?");
      expect(await webview.posted()).toContainEqual({ type: "ask", text: "still alive?", mode: "ask" });
    });
  });
}
