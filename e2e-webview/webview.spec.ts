import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { PROVIDERS } from "../src/ai/models";
import { describeApproval } from "../src/chat/approvalView";
import type { PanelSettings } from "../src/chat/protocol";
import { test, expect, type ThemeName, type Webview } from "./fixtures";

const SCREENS = path.resolve(__dirname, "..", "docs", "release", "screens");

const providers = Object.entries(PROVIDERS).map(([id, p]) => ({ id, ...p })) as PanelSettings["providers"];
const settings = (part: Partial<PanelSettings> = {}): PanelSettings => ({
  type: "settings", provider: "gemini", model: providers[0].models[0], providers, providerChosen: true, key: "saved",
  tools: [{ name: "Anchor", ok: true, text: "1.2.2" }], hasFolder: true, running: false, ...part,
});
const ID = "4Nd1mBQtrMJVYVfKf2PJy9NZzqD3ChLQ8rGoUibpmwaZ";
const WALLET = "HfXCv2FSvCeNLBYug7X36gkCw2qTVpdeAUGngYEfH5M3";
const LIB = "programs/counter/src/lib.rs";
const estimate = {
  target: { cluster: "devnet" as const, rpcUrl: "https://api.devnet.solana.com/", walletPath: "/w.json", walletAddress: WALLET },
  programName: "counter", programId: ID, isUpgrade: false, balanceLamports: 4_200_000_000, costLamports: 1_290_000_000, neededLamports: 1_290_000_000,
};
const writeCard = describeApproval("w1", {
  kind: "write",
  files: [{ path: LIB, after: "a\nb\n" }, { path: "Anchor.toml", before: "x\n", after: "x\ny\n", warning: "Settings for the Anchor build tool." }],
});

const last = async (w: Webview, type: string) => (await w.posted()).filter((m) => m.type === type).at(-1);
async function sendPrompt(w: Webview, text: string) {
  await w.page.getByLabel("Your message").fill(text);
  await w.page.keyboard.press("Enter");
}
async function expectAccessible(w: Webview) {
  const { violations } = await new AxeBuilder({ page: w.page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.failureSummary}`).join(" | ")}`)).toEqual([]);
}
async function expectNoSidewaysScroll(w: Webview) {
  expect(await w.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await w.page.locator("#feed").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
}

for (const theme of ["dark", "light", "highContrast"] as ThemeName[]) {
  for (const width of [300, 500]) {
    test.describe(`panel, ${theme}, ${width}px`, () => {
      test.use({ theme, viewport: { width, height: 800 } });
      const shot = (w: Webview, name: string) => w.page.screenshot({ path: path.join(SCREENS, `panel-${name}-${theme}-${width}.png`) });

      test("first use: three steps, each with a working button", async ({ webview }) => {
        const { page } = webview;
        expect(await webview.posted()).toContainEqual({ type: "ready" });
        await webview.send(settings({ providerChosen: false, key: "missing", tools: [{ name: "Anchor", ok: false, text: "Not found." }] }));
        await expect(page.getByRole("heading", { name: "Set up in three steps" })).toBeVisible();
        await expectAccessible(webview);
        await expectNoSidewaysScroll(webview);
        await shot(webview, "setup");

        await page.getByRole("button", { name: PROVIDERS.anthropic.label }).click();
        expect(await last(webview, "setProvider")).toEqual({ type: "setProvider", provider: "anthropic", model: PROVIDERS.anthropic.models[0] });
        await webview.send(settings({ provider: "anthropic", key: "missing", tools: [{ name: "Anchor", ok: false, text: "Not found." }] }));
        await page.getByRole("button", { name: "Add key" }).click();
        expect(await last(webview, "action")).toEqual({ type: "action", action: "setKey" });
        await page.getByRole("button", { name: "How to install" }).click();
        expect(await last(webview, "action")).toEqual({ type: "action", action: "installHelp" });
        await page.getByRole("button", { name: "Check again" }).click();
        expect(await last(webview, "action")).toEqual({ type: "action", action: "checkTools" });

        await webview.send(settings());
        await expect(page.locator("#setup")).toBeHidden();
        await shot(webview, "ready");
        await expectAccessible(webview);
      });

      test("a run is one story in the order it happens", async ({ webview }) => {
        const { page } = webview;
        await webview.send(settings());
        await sendPrompt(webview, "Build a counter");
        expect(await last(webview, "ask")).toEqual({ type: "ask", text: "Build a counter", mode: "agent" });
        await webview.send({ type: "runStarted", mode: "agent" });
        await webview.send({ type: "step", step: "plan", status: "running", text: "Planning" });
        await webview.send({ type: "plan", plan: { programName: "counter", description: "Counts up.", accounts: ["Counter"], instructions: [{ name: "increment", description: "Adds one" }], risks: ["It can overflow"], needsHumanReview: false } });
        await webview.send({ type: "step", step: "plan", status: "done", text: "Planned counter" });
        await webview.send({ type: "step", step: "files", status: "running", text: "Writing the code" });
        await webview.send(writeCard);
        await expect(page.getByRole("heading", { name: "Write 2 files to your folder?" })).toBeFocused();
        await expect(page.getByText("Settings for the Anchor build tool.")).toBeVisible();
        await expectAccessible(webview);
        await expectNoSidewaysScroll(webview);
        await shot(webview, "files");
        await page.getByRole("button", { name: LIB }).click();
        expect(await last(webview, "viewDiff")).toEqual({ type: "viewDiff", id: "w1", path: LIB });
        await page.getByRole("button", { name: "Write files" }).click();
        expect(await last(webview, "approval")).toEqual({ type: "approval", id: "w1", approved: true });
        await webview.send({ type: "approvalClosed", id: "w1", approved: true });
        await expect(page.getByRole("button", { name: "Write files" })).toHaveCount(0);

        await webview.send({ type: "step", step: "files", status: "done", text: "2 files written" });
        await webview.send({ type: "step", step: "build", status: "running", text: "Building" });
        await webview.send({ type: "log", step: "build", text: "Compiling counter\n" });
        await webview.send({ type: "step", step: "build", status: "done", text: "The program builds" });
        await webview.send({ type: "tests", tests: [{ title: "adds one", passed: true }, { title: "refuses a stranger", passed: false, error: "expected an error" }] });
        await webview.send({ type: "step", step: "tests", status: "failed", text: "1 of 2 tests failed" });
        await webview.send({ type: "findings", summary: "One problem.", findings: [{ severity: "high", location: "increment", issue: "Anyone can call it", suggestion: "Check the owner" }] });
        await webview.send({ type: "step", step: "review", status: "failed", text: "1 finding, 1 serious" });
        await webview.send(describeApproval("d1", { kind: "deploy", estimate, tests: "failed" }));
        for (const text of [WALLET, "4.2 SOL", "1.29 SOL"]) await expect(page.getByText(text)).toBeVisible();
        await expect(page.getByText(/Solana devnet/)).toBeVisible();

        // The message of the user comes first, then the steps in order. Failed is not shown as done.
        expect(await page.locator("#log h3").allTextContents()).toEqual(["Plan", "Files", "Build", "Tests", "Review", "Deploy"]);
        const message = await page.locator(".user-message").boundingBox();
        const plan = await page.locator(".run").boundingBox();
        expect(message!.y).toBeLessThan(plan!.y);
        await expect(page.locator(".step.failed")).toHaveCount(2);
        await expect(page.locator(".step.failed").first()).toContainText("(failed)");
        await expectAccessible(webview);
        await expectNoSidewaysScroll(webview);
        await shot(webview, "deploy");

        await webview.send({ type: "approvalClosed", id: "d1", approved: false });
        await webview.send({ type: "result", text: "counter is ready in your folder. It is not deployed.", items: [{ label: "Program", value: "counter" }], actions: [{ action: "deploy", label: "Deploy" }] });
        await webview.send({ type: "runEnded", outcome: "done" });
        await expect(page.getByRole("status")).toHaveText("Finished.");
        await expect(page.getByRole("button", { name: "Stop" })).toBeHidden();
        await shot(webview, "result");
      });

      test("an error says what happened and offers the next action", async ({ webview }) => {
        const { page } = webview;
        await webview.send(settings());
        await webview.send({ type: "error", text: "The key was refused.", detail: "401 invalid x-api-key", actions: [{ action: "setKey", label: "Change the key" }] });
        const alert = page.getByRole("alert");
        await expect(alert).toContainText("The key was refused.");
        await expect(page.getByText("401 invalid x-api-key")).toBeHidden();
        await alert.getByText("Technical details").click();
        await expect(page.getByText("401 invalid x-api-key")).toBeVisible();
        await expectAccessible(webview);
        await shot(webview, "error");
        await alert.getByRole("button", { name: "Change the key" }).click();
        expect(await last(webview, "action")).toEqual({ type: "action", action: "setKey" });
      });
    });
  }
}

test.describe("behaviour", () => {
  test("loads with the real CSP and without inline scripts", async ({ webview }) => {
    const csp = await webview.page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toMatch(/script-src 'nonce-[^']+'/);
    expect(await webview.page.locator("script:not([src])").count()).toBe(0);
  });

  test("Ask mode asks a question and shows the answer", async ({ webview }) => {
    const { page } = webview;
    await page.getByText("Ask", { exact: true }).click();
    await sendPrompt(webview, "What is a PDA?");
    expect(await last(webview, "ask")).toEqual({ type: "ask", text: "What is a PDA?", mode: "ask" });
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await webview.send({ type: "response", text: "A program-derived address.\n```rust\nlet x = 1;\n```" });
    await webview.send({ type: "runEnded", outcome: "done" });
    await expect(page.getByText("A program-derived address.")).toBeVisible();
    await page.getByRole("button", { name: "Insert at cursor" }).click();
    await webview.send({ type: "insertCode" });
    await expect(page.getByRole("status")).toHaveText("Code inserted.");
    expect((await webview.posted()).filter((m) => m.type === "insertCode")).toEqual([{ type: "insertCode", code: "let x = 1;" }]);
  });

  test("Stop ends the run and closes open questions", async ({ webview }) => {
    const { page } = webview;
    await sendPrompt(webview, "Build a counter");
    await webview.send(writeCard);
    await page.getByRole("button", { name: "Stop" }).click();
    expect(await webview.posted()).toContainEqual({ type: "cancelRun" });
    await webview.send({ type: "runEnded", outcome: "cancelled" });
    await expect(page.getByRole("status")).toHaveText("Stopped.");
    await expect(page.getByRole("button", { name: "Write files" })).toHaveCount(0);
  });

  test("the safe answer is the main button when there are problems", async ({ webview }) => {
    const finding = { severity: "high" as const, location: "withdraw", issue: "Anyone can withdraw", suggestion: "Check" };
    await webview.send(describeApproval("o1", { kind: "override", findings: [finding], failedTests: [], reviewMissing: false }));
    const buttons = webview.page.locator(".approval .actions button");
    await expect(buttons.first()).toHaveText("Do not deploy");
    await expect(buttons.first()).toHaveClass("primary");
  });

  test("choosing a provider and model saves the settings", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings());
    await page.locator("#ai-summary").click();
    await page.getByLabel("Provider").selectOption("anthropic");
    expect(await last(webview, "setProvider")).toEqual({ type: "setProvider", provider: "anthropic", model: PROVIDERS.anthropic.models[0] });
    await webview.send(settings({ provider: "anthropic", model: PROVIDERS.anthropic.models[0] }));
    await page.getByLabel("Model").selectOption(PROVIDERS.anthropic.models[1]);
    expect(await last(webview, "setProvider")).toEqual({ type: "setProvider", provider: "anthropic", model: PROVIDERS.anthropic.models[1] });
  });

  test("a whole approval works with the keyboard", async ({ webview }) => {
    await webview.send(writeCard);
    await expect(webview.page.locator(".approval h4")).toBeFocused();
    for (let i = 0; i < 3; i++) await webview.page.keyboard.press("Tab");
    await webview.page.keyboard.press("Enter");
    expect(await last(webview, "approval")).toEqual({ type: "approval", id: "w1", approved: true });
  });

  test("wrong, huge or hostile messages change nothing", async ({ webview }) => {
    const { page } = webview;
    const send = webview.send as (message: Record<string, unknown>) => Promise<void>;
    await send({ type: "evilCommand", run: "rm -rf /" });
    await send({ type: "constructor" });
    await send({ type: "step", step: "<script>", status: "running" });
    await send({ type: "settings", provider: "x", providers: "no" });
    await send({ type: "approval", id: "x", title: "T", approve: "Y", decline: "N", files: [{ path: 1 }, null, { path: "ok.rs", added: "lots" }] });
    await send({ type: "response", text: '<img src=x onerror="window.__pwned=1">' });
    await send({ type: "response", text: "A".repeat(250_000) });
    await expect(page.getByText('<img src=x onerror="window.__pwned=1">')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(page.getByText("[cut]")).toBeVisible();
    await expect(page.getByRole("button", { name: "ok.rs" })).toBeVisible();
    await sendPrompt(webview, "still alive?");
    expect(await last(webview, "ask")).toMatchObject({ text: "still alive?" });
  });
});
