/** What the panel does, whatever it looks like. */
import { PROVIDERS } from "../src/ai/models";
import { expect, test } from "./fixtures";
import { last, MISSING, NAME, play, questions, sendPrompt, settings } from "./story";

test.use({ viewport: { width: 300, height: 800 } });
const announced = (page: import("@playwright/test").Page) => page.getByRole("status");

test.describe("first use", () => {
  test("AI, key and tools, one after the other, then a clear start", async ({ webview }) => {
    const { page } = webview;
    const steps = page.locator("#setup-steps > li");
    expect(await webview.posted()).toContainEqual({ type: "ready" });
    await webview.send(settings({ providerChosen: false, key: "missing", tools: MISSING }));
    await expect(page.getByRole("heading", { name: "Set up in three steps" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Choose an AI (do this now)" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Add your key (later)" })).toBeVisible();
    await expect(page.getByLabel("Your message")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add key" })).toHaveCount(0);
    await page.getByRole("button", { name: PROVIDERS.anthropic.label }).click();
    expect(await last(webview, "setProvider")).toEqual({ type: "setProvider", provider: "anthropic", model: PROVIDERS.anthropic.models[0] });

    await webview.send(settings({ provider: "anthropic", key: "missing", tools: MISSING }));
    await expect(steps.nth(0)).toContainText("Anthropic Claude");
    await page.getByRole("button", { name: "Create a key" }).click();
    expect(await last(webview, "action")).toEqual({ type: "action", action: "getKey" });
    await page.getByRole("button", { name: "Add key" }).click();
    expect(await last(webview, "action")).toEqual({ type: "action", action: "setKey" });

    await webview.send(settings({ keyProblem: "The key was refused.", tools: MISSING }));
    await expect(steps.nth(1)).toContainText("The key was refused.");
    await expect(page.getByRole("button", { name: "Change key" })).toBeVisible();

    await webview.send(settings({ tools: MISSING }));
    await expect(steps.nth(2)).toContainText("Anchor: not installed");
    await page.getByRole("button", { name: "How to install Anchor" }).click();
    expect(await last(webview, "toolHelp")).toEqual({ type: "toolHelp", tool: "Anchor" });
    await page.getByRole("button", { name: "Check again" }).click();
    expect(await last(webview, "action")).toEqual({ type: "action", action: "checkTools" });
    await webview.send(settings({ tools: undefined }));
    await expect(steps.nth(2)).toContainText("Checking what is installed");

    await webview.send(settings());
    await expect(page.locator("#setup")).toBeHidden();
    await expect(page.getByText("Setup is done.").first()).toBeVisible();
    await expect(announced(page)).toHaveText("Setup is done. Describe what you want to build.");
    await expect(page.getByLabel("Your message")).toBeFocused();
  });

  test("the demo needs no key, and the AI can be changed again", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings({ provider: "mock", model: "demo", key: "not needed", tools: MISSING }));
    await expect(page.getByRole("heading", { name: "Add your key (not needed)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add key" })).toHaveCount(0);
    await page.getByRole("button", { name: "Change the AI" }).click();
    await expect(page.getByRole("button", { name: PROVIDERS.openai.label })).toBeVisible();
  });

  test("the demo says that it always builds the same program", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings({ provider: "mock", model: "demo", key: "not needed" }));
    await expect(page.locator("#welcome")).toContainText("always builds the same small counter");
    await expect(page.locator("#examples button")).toHaveCount(1);
    await webview.send(settings());
    await expect(page.locator("#welcome")).not.toContainText("same small counter");
    await expect(page.locator("#examples button")).toHaveCount(3);
  });

  test("a missing wallet is mentioned before the first deploy, with the command", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings({ noWallet: true }));
    await expect(page.getByRole("region", { name: "Wallet" })).toContainText("solana-keygen new");
    await page.getByRole("region", { name: "Wallet" }).getByRole("button", { name: "Check again" }).click();
    expect(await last(webview, "action")).toEqual({ type: "action", action: "checkTools" });
    await webview.send(settings());
    await expect(page.getByRole("region", { name: "Wallet" })).toBeHidden();
  });

  test("a returning user sees no setup, also while the tools are checked", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings({ tools: undefined }));
    await expect(page.getByRole("heading", { name: "What do you want to build?" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Set up in/ })).toBeHidden();
    await webview.send(settings());
    await expect(page.getByText("Setup is done.")).toHaveCount(0);
    await page.getByRole("button", { name: "A counter that only I can increase" }).click();
    await expect(page.getByLabel("Your message")).toHaveValue("A counter that only I can increase");
  });
});

test.describe("a run", () => {
  test("is one story: the message, then the steps in order, each with its state in words", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings());
    await play(webview, "start", "planned", "files", "written", "building", "buildFailed", "fixed", "built", "testsAsked", "tested", "badTests");
    expect(await page.locator("#log h3").allTextContents()).toEqual(["Plan", "Files", "Build", "Tests", "Review", "Deploy"]);
    const message = await page.locator(".user-message").boundingBox();
    const plan = await page.locator("#log .run").boundingBox();
    expect(message!.y).toBeLessThan(plan!.y);
    await expect(page.locator("#log .step.failed")).toHaveCount(2);
    await expect(page.locator("#log .step.failed").first()).toContainText("(failed)");
    // What comes next is named, but not as a step that happened.
    await expect(page.getByText("Then: Register")).toBeVisible();
    await expect(page.locator("#log")).toMatchAriaSnapshot(`
      - log "Conversation":
        - heading "Your message" [level=2]
        - paragraph
        - list "Steps":
          - listitem:
            - heading "Plan" [level=3]:
              - button "Plan"
            - paragraph: ${NAME} (done)
          - listitem:
            - heading "Files" [level=3]:
              - button "Files"
            - paragraph: 6 files written (done)
          - listitem:
            - heading "Build" [level=3]:
              - button "Build"
            - paragraph: Builds after 1 fix (done)
          - listitem:
            - heading "Tests" [level=3]:
              - button "Tests"
            - paragraph: 1 of 3 tests failed (failed)
          - listitem:
            - heading "Review" [level=3]:
              - button "Review"
            - paragraph: 2 findings, 1 serious (failed)
          - listitem:
            - heading "Deploy" [level=3]:
              - button "Deploy" [expanded]
            - paragraph: Needs your answer
            - region "Deploy even with these problems?":
              - heading "Deploy even with these problems?" [level=4]
              - button "Do not deploy"
              - button "Deploy anyway"
          - listitem:
            - paragraph: "Then: Register"
    `);
  });

  test("finished steps are one line and open again", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings());
    await play(webview, "start", "planned");
    await expect(page.getByText("Puts SOL into the campaign")).toBeVisible();
    await play(webview, "files");
    await expect(page.getByText("Puts SOL into the campaign")).toBeHidden();
    const plan = page.getByRole("button", { name: "Plan", exact: true });
    await expect(plan).toHaveAttribute("aria-expanded", "false");
    await plan.click();
    await expect(page.getByText("Puts SOL into the campaign")).toBeVisible();
    // A step the user opened stays open.
    await play(webview, "written");
    await expect(plan).toHaveAttribute("aria-expanded", "true");
  });

  test("a failed build, its fix and the second build can be told apart", async ({ webview }) => {
    const { page } = webview;
    await webview.send(settings());
    await play(webview, "start", "planned", "files", "written", "building", "buildFailed");
    const build = page.locator("#log .step", { has: page.getByRole("button", { name: "Build", exact: true }) });
    await expect(build).toContainText("First build: failed with 1 error");
    await expect(build.getByText(/the trait bound/)).toBeVisible();
    await play(webview, "fixed");
    await expect(build.getByText(/the trait bound/)).toBeHidden();
    await expect(build).toContainText("Fix: applied");
    await expect(build).toContainText("Second build: in progress");
    await play(webview, "built");
    await expect(build).toContainText("Second build: worked");
    await expect(build).toContainText("Builds after 1 fix (done)");
  });

  test("a stopped run leaves nothing in progress and nothing that looks done", async ({ webview }) => {
    const { page } = webview;
    await sendPrompt(webview, "Build a counter");
    await play(webview, "start", "planned", "files", "written", "building");
    await page.getByRole("button", { name: "Stop" }).click();
    expect(await webview.posted()).toContainEqual({ type: "cancelRun" });
    await webview.send({ type: "runEnded", outcome: "cancelled" });
    await expect(announced(page)).toHaveText("Stopped.");
    await expect(page.getByRole("button", { name: "Stop" })).toBeHidden();
    await expect(page.locator("#log .step.running, #log .step.waiting")).toHaveCount(0);
    await expect(page.locator("#log .step").last()).toContainText("Stopped (stopped)");
    await expect(page.getByText(/^Then:/)).toHaveCount(0);
  });

  test("Stop also closes an open question", async ({ webview }) => {
    const { page } = webview;
    await sendPrompt(webview, "Build a counter");
    await webview.send(questions.write);
    await webview.send({ type: "runEnded", outcome: "cancelled" });
    await expect(page.getByRole("button", { name: "Write files" })).toHaveCount(0);
  });
});

test.describe("long output", () => {
  test("shows the newest line and the time, and is never announced", async ({ webview }) => {
    const { page } = webview;
    await page.clock.install();
    await webview.send(settings());
    await play(webview, "start", "planned", "files", "written", "building");
    await expect(page.locator(".last-line")).toHaveText("Compiling anchor-attribute-program v1.2.2");
    await expect(page.getByText(/can take several minutes/).last()).toBeVisible();
    const said = await page.evaluateHandle(() => {
      const texts: string[] = [];
      new MutationObserver(() => texts.push(document.getElementById("status")?.textContent ?? "")).observe(document.getElementById("status")!, { childList: true, characterData: true, subtree: true });
      return texts;
    });
    for (let i = 0; i < 30; i++) await webview.send({ type: "log", step: "build", text: `   Compiling crate-${i} v1.0.0\n` });
    await page.clock.runFor(75_000);
    await expect(page.locator(".last-line")).toHaveText("Compiling crate-29 v1.0.0");
    await expect(page.locator("#activity-time")).toHaveText(/^1:1\d$/);
    expect(await said.jsonValue()).toEqual([]);
    await expect(page.getByRole("log")).toHaveAttribute("aria-live", "off");
    await page.getByText("Full output").click();
    await expect(page.getByRole("region", { name: "Output of Build" })).toContainText("crate-0 v1.0.0");
  });

  test("Stop stays in view in a small panel, and the focus ring covers no text", async ({ webview }) => {
    const { page } = webview;
    await page.setViewportSize({ width: 300, height: 420 });
    await webview.send(settings());
    await play(webview, "start", "planned", "files", "written", "building");
    await expect(page.getByRole("button", { name: "Stop" })).toBeInViewport({ ratio: 1 });
    await page.getByLabel("Your message").focus();
    const gap = await page.evaluate(() => {
      const input = document.getElementById("input")!;
      const style = getComputedStyle(input);
      const ring = input.getBoundingClientRect().top - parseFloat(style.outlineOffset) - parseFloat(style.outlineWidth);
      return ring - document.getElementById("activity")!.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(4);
  });

  test("does not pull the page down while the user reads further up", async ({ webview }) => {
    const { page } = webview;
    await page.setViewportSize({ width: 300, height: 420 });
    await webview.send(settings());
    await play(webview, "start", "planned", "files", "written", "building", "buildFailed", "fixed");
    await page.mouse.move(150, 100);
    await page.mouse.wheel(0, -5000);
    await expect.poll(() => page.locator("#feed").evaluate((feed) => feed.scrollTop)).toBe(0);
    await play(webview, "built", "testsAsked");
    expect(await page.locator("#feed").evaluate((feed) => feed.scrollTop)).toBe(0);
    await expect(announced(page)).toHaveText("Your answer is needed: Write and run these tests?");
    await page.getByRole("button", { name: "Show question" }).click();
    await expect(page.getByRole("heading", { name: "Write and run these tests?" })).toBeInViewport();
    await expect(page.getByRole("heading", { name: "Write and run these tests?" })).toBeFocused();
    await expect(page.getByRole("button", { name: "Show question" })).toBeHidden();
  });
});

test("only the conversation scrolls, never the page around it", async ({ webview }) => {
  await webview.send(settings());
  for (let i = 0; i < 3; i++) await play(webview, "start", "planned", "files", "written", "building", "buildFailed", "fixed", "built", "goodTests", "deploy", "deployed", "registered");
  const extra = await webview.page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(extra).toBe(0);
});
