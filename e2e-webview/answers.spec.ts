/** Questions, results, errors and the input: what the panel does, whatever it looks like. */
import { PROVIDERS } from "../src/ai/models";
import { describeApproval } from "../src/chat/approvalView";
import { expect, test } from "./fixtures";
import { ID, last, LIB, LONG, NAME, play, questions, results, sendPrompt, settings, story, WALLET } from "./story";

test.use({ viewport: { width: 300, height: 800 } });
const announced = (page: import("@playwright/test").Page) => page.getByRole("status");

test.describe("questions", () => {
  test("files: whole names, quiet folders, and a diff for each", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings());
    await play(webview, "start", "planned", "files");
    const question = page.getByRole("region", { name: "Write 6 files to your folder?" });
    await expect(question).toContainText("2 files decide what runs on your computer");
    for (const file of [LIB, LONG]) {
      const link = question.getByRole("button", { name: `Open diff of ${file}` });
      const isOneLine = await link.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length === 1;
      });
      expect(isOneLine, file).toBe(true);
      await link.click();
      expect(await last(webview, "viewDiff")).toEqual({ type: "viewDiff", id: "write", path: file });
    }
    await question.getByRole("button", { name: "Write files" }).click();
    expect(await last(webview, "approval")).toEqual({ type: "approval", id: "write", approved: true });
    await webview.send({ type: "approvalClosed", id: "write", approved: true });
    // The files can still be read, but their preview is gone.
    await expect(page.getByRole("button", { name: /Open diff of/ })).toHaveCount(0);
    await expect(page.getByText("withdraw_contribution.rs")).toBeVisible();
  });

  test("deploy: network, wallet, balance, cost and what is left, and that it is not real money", async ({ webview }) => {
    const { page } = webview;
    await webview.send(describeApproval("d1", { kind: "deploy", estimate: { target: { cluster: "devnet", rpcUrl: "", walletPath: "", walletAddress: WALLET }, programName: NAME, programId: ID, isUpgrade: false, balanceLamports: 4_200_000_000, costLamports: 1_290_000_000, neededLamports: 1 }, tests: "failed" }));
    const question = page.getByRole("region", { name: `Deploy ${NAME} on devnet?` });
    for (const text of [WALLET, ID, "4.2 SOL", "1.29 SOL", "2.91 SOL", "Failed", "not real money", "Solana devnet"]) await expect(question).toContainText(text);
  });

  test("with problems, the safe answer is the main button", async ({ webview }) => {
    await webview.send(questions.override);
    const buttons = webview.page.locator(".question .answers button");
    await expect(buttons.first()).toHaveText("Do not deploy");
    await expect(buttons.first()).toHaveClass("primary");
    await buttons.last().click();
    expect(await last(webview, "approval")).toEqual({ type: "approval", id: "override", approved: true });
  });

  test("take the focus and give it back", async ({ webview }) => {
    const { page } = webview;
    await sendPrompt(webview, "Build a counter");
    await webview.send(questions.write);
    await expect(page.getByRole("heading", { name: "Write 6 files to your folder?" })).toBeFocused();
    // The heading is read because it has the focus, so it is not announced as well.
    await expect(announced(page)).not.toContainText("Your answer is needed");
    for (let i = 0; i < 7; i++) await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    expect(await last(webview, "approval")).toEqual({ type: "approval", id: "write", approved: true });
    await webview.send({ type: "approvalClosed", id: "write", approved: true });
    await expect(page.getByLabel("Your message")).toBeFocused();
  });

  test("do not interrupt someone who types", async ({ webview }) => {
    const { page } = webview;
    await sendPrompt(webview, "Build a counter");
    await page.keyboard.type("and then a vot");
    await webview.send(questions.write);
    await page.keyboard.type("e");
    await expect(page.getByLabel("Your message")).toHaveValue("and then a vote");
    await expect(announced(page)).toHaveText("Your answer is needed: Write 6 files to your folder?");
  });
});

test.describe("the end of a run", () => {
  test("shows the address, copies it without gaps, and offers the next step", async ({ webview, context }) => {
    const { page } = webview;
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await webview.send(settings());
    await play(webview, "start");
    await webview.send(results.registered);
    await webview.send({ type: "runEnded", outcome: "done" });
    const result = page.locator(".result");
    await expect(result.getByRole("heading", { name: `${NAME} is on devnet and in the registry.` })).toBeVisible();
    await expect(result.getByText(ID, { exact: true })).toBeVisible();
    await expect(result.getByText("4 passed, 0 failed")).toBeVisible();
    await expect(result.getByText("Registry transaction")).toBeHidden();
    await result.getByRole("button", { name: "Copy address" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ID);
    await expect(result.locator(".plate .address")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await result.locator(".plate .address").click();
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(ID);
    await result.getByRole("button", { name: "Open in Solana Explorer" }).click();
    expect(await last(webview, "action")).toEqual({ type: "action", action: "openExplorer" });
    await result.getByRole("button", { name: "Change the program" }).click();
    await expect(page.getByLabel("Your message")).toHaveValue(`Change ${NAME}: `);
    // Buttons of an old result would act on the newest program, so they go away with the next message.
    await sendPrompt(webview, `Change ${NAME}: add a limit`);
    await expect(result.getByRole("button")).toHaveText(["Copy address"]);
  });

  test("an error says what happened, what changed, and offers the next action", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings());
    await webview.send({ ...results.noBuild, detail: "exit code 101" });
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("The program does not build after 3 fixes.");
    await expect(alert).toContainText("8 files were written and stay in your folder. Nothing was deployed.");
    await expect(page.getByText("exit code 101")).toBeHidden();
    await page.getByText("Technical details").click();
    await expect(page.getByText("exit code 101")).toBeVisible();
    await page.getByRole("button", { name: "Ask the AI to fix it" }).click();
    expect(await last(webview, "action")).toEqual({ type: "action", action: "fixBuild" });
  });
});

test.describe("the page", () => {
  test("loads with the real CSP and without inline scripts", async ({ webview }) => {
    const csp = await webview.page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toMatch(/script-src 'nonce-[^']+';/);
    expect(await webview.page.locator("script:not([src])").count()).toBe(0);
  });

  test("Enter sends, Shift+Enter makes a new line", async ({ webview }) => {
    const { page } = webview;
    await expect(page.getByLabel("Your message")).toHaveAccessibleDescription("Enter sends, Shift+Enter makes a new line.");
    await page.getByLabel("Your message").fill("one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("two");
    await page.keyboard.press("Enter");
    expect(await last(webview, "ask")).toEqual({ type: "ask", text: "one\ntwo", mode: "agent" });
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
    await expect(announced(page)).toHaveText("The answer is here.");
    await page.getByRole("button", { name: "Insert at cursor" }).click();
    await webview.send({ type: "insertCode" });
    await expect(announced(page)).toHaveText("Code inserted.");
    expect((await webview.posted()).filter((m) => m.type === "insertCode")).toEqual([{ type: "insertCode", code: "let x = 1;" }]);
  });

  test("a request for Build in Ask mode can be sent again in one click", async ({ webview }) => {
    const { page } = webview;
    await page.getByText("Ask", { exact: true }).click();
    await sendPrompt(webview, "Create a vault");
    await webview.send({ type: "notice", text: "Ask only answers questions.", actions: [{ action: "switchToBuild", label: "Switch to Build" }] });
    await webview.send({ type: "runEnded", outcome: "done" });
    await page.getByRole("button", { name: "Switch to Build" }).click();
    await page.keyboard.press("Enter");
    expect(await last(webview, "ask")).toEqual({ type: "ask", text: "Create a vault", mode: "agent" });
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
    await page.getByRole("button", { name: "Check tools" }).click();
    await webview.send(settings());
    await expect(announced(page)).toHaveText("All tools are installed.");
  });

  test("wrong, huge or hostile messages change nothing", async ({ webview }) => {
    const { page } = webview;
    const evil = '<img src=x onerror="window.__pwned=1">';
    const send = webview.send as (message: Record<string, unknown>) => Promise<void>;
    await send({ type: "evilCommand", run: "rm -rf /" });
    await send({ type: "constructor" });
    await send({ type: "step", step: "<script>", status: "running" });
    await send({ type: "step", step: "toString", status: "running" });
    await send({ type: "settings", provider: "x", providers: "no" });
    await send({ type: "approval", id: "x", title: "T", approve: "Y", decline: "N", files: [{ path: 1 }, null, { path: "ok.rs", added: "lots" }, { path: `${evil}/a.rs` }] });
    await expect(page.getByRole("button", { name: "Open diff of ok.rs" })).toBeVisible();
    await send({ type: "approvalClosed", id: "x", approved: false });
    await send({ type: "result", outcome: "constructor", text: evil, address: evil, items: [{ label: evil, value: evil, kind: "address" }], more: "no", actions: [{ action: 1, label: "x" }] });
    await send({ type: "build", attempt: "one", status: "running", problems: "no" });
    await send({ type: "build", attempt: 1, status: "failed", problems: [{ message: evil, where: evil }, null] });
    await send({ type: "response", text: evil });
    await send({ type: "response", text: `\`${evil}\` **${evil}**` });
    await send({ type: "response", text: "A".repeat(250_000) });
    await expect(page.locator(".answer").first()).toContainText(evil);
    expect(await page.locator("#log img").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(page.getByText("[cut]")).toBeVisible();
    await sendPrompt(webview, "still alive?");
    expect(await last(webview, "ask")).toMatchObject({ text: "still alive?" });
  });

  test("without motion, the running mark is a ring with a gap that stands still", async ({ webview }) => {
    const { page } = webview;
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const message of story.start) await webview.send(message);
    const style = await page.locator('#log .mark[data-state="running"]').evaluate((mark) => {
      const { animationName, borderRightColor, borderLeftColor } = getComputedStyle(mark);
      return { animationName, hasGap: borderRightColor !== borderLeftColor };
    });
    expect(style).toEqual({ animationName: "none", hasGap: true });
    await expect(page.locator("#log .step").first()).toContainText("(in progress)");
  });
});
