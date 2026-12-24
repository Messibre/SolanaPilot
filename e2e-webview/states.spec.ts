/** Every state of the panel in every theme and at two widths: screenshot, axe, and nothing scrolls sideways. */
import path from "node:path";
import { test, type ThemeName, type Webview } from "./fixtures";
import { expectAccessible, expectNoSidewaysScroll, MISSING, play, results, settings, tools, type Part } from "./story";

const SCREENS = path.resolve(__dirname, "..", "test-results", "screens");

const TO_FILES: Part[] = ["start", "planned", "files"];
const TO_BUILD: Part[] = [...TO_FILES, "written", "building"];
const TO_TESTS: Part[] = [...TO_BUILD, "buildFailed", "fixed", "built", "testsAsked", "tested"];
const TO_DEPLOY: Part[] = [...TO_TESTS, "goodTests", "deploy"];
const run = (...parts: Part[]) => (w: Webview) => play(w, ...parts);

const STATES: Array<[string, (w: Webview) => Promise<unknown>]> = [
  ["01-setup-provider", (w) => w.send(settings({ providerChosen: false, key: "missing", tools: MISSING }))],
  ["02-setup-key", (w) => w.send(settings({ key: "missing", tools: MISSING }))],
  ["03-setup-key-refused", (w) => w.send(settings({ keyProblem: "Google Gemini did not accept the API key. Check it, or create a new one.", tools: MISSING }))],
  ["04-setup-tools", (w) => w.send(settings({ provider: "ollama", key: "not needed", tools: MISSING }))],
  ["05-setup-old-anchor", (w) => w.send(settings({ tools: tools({ Anchor: "Anchor >= 1.0 is required (detected 0.31.0)" }), hasFolder: false }))],
  ["06-ready", async (w) => {
    await w.send(settings({ key: "missing" }));
    await w.send(settings());
  }],
  ["07-planned", run("start", "planned")],
  ["08-files", run(...TO_FILES)],
  ["09-run-code", run(...TO_FILES, "written")],
  ["10-building", async (w) => {
    await play(w, ...TO_BUILD);
    await w.page.getByText("Full output").click();
  }],
  ["11-build-failed", run(...TO_BUILD, "buildFailed")],
  ["12-build-again", run(...TO_BUILD, "buildFailed", "fixed")],
  ["13-problems", run(...TO_TESTS, "badTests")],
  ["14-deploy", run(...TO_DEPLOY)],
  ["15-deployed", async (w) => {
    await play(w, ...TO_DEPLOY, "deployed");
    await w.send({ type: "approvalClosed", id: "register", approved: false });
    await w.send({ type: "step", step: "register", status: "skipped", text: "Not registered. You chose not to" });
    await w.send(results.deployed);
    await w.send({ type: "runEnded", outcome: "done" });
  }],
  ["16-registered", run(...TO_DEPLOY, "deployed", "registered")],
  ["17-error", async (w) => {
    await play(w, ...TO_BUILD, "buildFailed", "fixed");
    await w.send({ type: "build", attempt: 2, status: "failed", problems: [{ message: "cannot find value `campaign` in this scope", where: "programs/crowdfunding_campaign/src/lib.rs:58" }] });
    await w.send({ type: "step", step: "build", status: "failed", text: "The program does not build after 3 fixes." });
    await w.send(results.noBuild);
    await w.send({ type: "runEnded", outcome: "failed" });
  }],
  ["18-answer", async (w) => {
    await w.page.getByText("Ask", { exact: true }).click();
    await w.page.getByLabel("Your message").fill("What is a PDA, and when do I need one?");
    await w.page.keyboard.press("Enter");
    await w.send({ type: "response", text: "A **PDA** (program derived address) is an address that only your program can sign for.\n\nUse one when:\n- your program keeps data for each user\n- your program holds SOL\n\n```rust\nseeds = [b\"campaign\", creator.key().as_ref(), campaign_id.to_le_bytes().as_ref()]\n```\nThe `seeds` decide the address." });
    await w.send({ type: "runEnded", outcome: "done" });
  }],
  ["19-ask-empty", (w) => w.page.getByText("Ask", { exact: true }).click()],
  ["21-demo-no-wallet", (w) => w.send(settings({ provider: "mock", model: "demo", key: "not needed", noWallet: true }))],
];

const VIEWS: Array<[ThemeName, number, string?]> = [
  ["dark", 300], ["dark", 500], ["light", 300], ["light", 500], ["highContrast", 300], ["highContrast", 500], ["highContrastLight", 300, "14-deploy"],
];
for (const [theme, width, only] of VIEWS) {
  test.describe(`${theme}, ${width}px`, () => {
    test.use({ theme, viewport: { width, height: 800 } });
    for (const [name, show] of STATES.filter(([state]) => !only || state === only)) {
      test(name, async ({ webview }) => {
        await webview.send(settings());
        await show(webview);
        await webview.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        await webview.page.screenshot({ path: path.join(SCREENS, `${name}-${theme}-${width}.png`) });
        await expectNoSidewaysScroll(webview);
        await expectAccessible(webview);
      });
    }
  });
}

test.describe("forced colors", () => {
  test.use({ theme: "dark", viewport: { width: 300, height: 800 }, colorScheme: "dark", contextOptions: { forcedColors: "active" } });
  test("the marks and the main button stay visible", async ({ webview }) => {
    await webview.send(settings());
    await play(webview, ...TO_DEPLOY);
    await webview.page.screenshot({ path: path.join(SCREENS, "20-forced-colors-300.png") });
    const width = await webview.page.locator(".step.done > .mark").first().evaluate((el) => getComputedStyle(el).borderTopWidth);
    test.expect(parseFloat(width)).toBeGreaterThan(4);
  });
});
