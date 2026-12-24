/**
 * From an idea to the explorer, with the packaged extension in a clean VS Code profile. Real: files,
 * compiler, tests, network, transactions, registry, database, website. Prepared: only the AI's answers.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { startAiServer, type AiServer } from "./support/ai-server";
import { startExplorer } from "./support/explorer";
import { createWallet, startNetwork, type Network, type Wallet } from "./support/network";
import { DESCRIPTION, FIXED_LINE, TIP_JAR } from "./support/tip-jar";
import { openEditor, packageExtension, type Editor } from "./support/vscode";
import { installWallet } from "./support/web-wallet";
import { programDataAddress, parseProgramData } from "../src/deploy/chain";
import { PublicKey } from "@solana/web3.js";
import { RegistryClient } from "../src/registry/client";

const KEY = "flow-test-key-0123456789";
const SHOTS = path.resolve(__dirname, "..", "test-results", "flow-screens");
const LIB = "programs/tip_jar/src/lib.rs";

test.describe.configure({ mode: "serial" });

let folder: string;
let project: string;
let network: Network;
let wallet: Wallet;
let ai: AiServer;
let editor: Editor;
let explorer: Awaited<ReturnType<typeof startExplorer>>;
let programId: string;

const read = (file: string): string => fs.readFileSync(path.join(project, file), "utf8");
const shot = (page: Page, name: string): Promise<Buffer> => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

test.beforeAll(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solanapilot-flow-")));
  project = path.join(folder, "my project");
  fs.mkdirSync(project);
  wallet = createWallet(folder, "throwaway wallet");
  [ai, network] = await Promise.all([startAiServer(KEY, TIP_JAR), startNetwork(folder)]);
  await network.fund(wallet, 10);
  [explorer, editor] = await Promise.all([
    startExplorer(network.rpcUrl),
    openEditor({
      folder,
      project,
      vsix: packageExtension(folder),
      settings: {
        "solanaPilot.provider": "custom",
        "solanaPilot.customEndpoint.baseUrl": ai.url,
        "solanaPilot.customEndpoint.isLocal": true,
        "solanaPilot.retries.maxRetries": 0,
        "solanaPilot.deploy.cluster": "localnet",
        "solanaPilot.deploy.rpcUrl": network.rpcUrl,
        "solanaPilot.deploy.walletPath": wallet.path,
        "chat.disableAIFeatures": true,
        "workbench.secondarySideBar.defaultVisibility": "hidden",
        "window.titleBarStyle": "custom",
        "window.dialogStyle": "custom",
      },
    }),
  ]);
});

test.afterAll(async () => {
  await editor?.app.close();
  explorer?.stop();
  network?.stop();
  ai?.close();
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

test.afterEach(async ({ browserName }, info) => {
  if (info.status !== info.expectedStatus) await shot(editor.page, `failed-${browserName}-${info.title.replace(/\W+/g, "-")}`);
});

/** Waits for a question, checks it, and answers it. */
async function answer(panel: FrameLocator, title: RegExp, button: string, timeout = 30_000): Promise<void> {
  const card = panel.getByRole("region", { name: title }).last();
  await expect(card).toBeVisible({ timeout });
  await card.getByRole("button", { name: button, exact: true }).click();
}

test("the packaged extension stays off until the folder is trusted", async () => {
  const { page } = editor;
  const banner = page.getByRole("banner", { name: /Restricted Mode/ });
  await expect(banner).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.locator(".quick-input-widget input").first().fill(">SolanaPilot");
  await expect(page.locator(".quick-input-list")).toContainText("No matching commands");
  await page.keyboard.press("Escape");
  await banner.getByRole("button", { name: "Manage" }).click();
  await page.getByRole("button", { name: "Trust", exact: true }).click();
  await expect(page.getByText("You trust this folder").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(banner).toBeHidden();
  await editor.command("SolanaPilot: Open Panel");
  await expect(editor.panel.getByRole("heading", { name: "What do you want to build?" })).toBeVisible();
  // The tool check has to find everything, or the setup stays open.
  await expect(editor.panel.getByRole("heading", { name: /^Set up in/ })).toBeHidden({ timeout: 60_000 });
  await shot(page, "1-panel");
});

test("a wrong key is refused with a way to change it, the right key works", async () => {
  const { page, command } = editor;
  const type = async (key: string): Promise<void> => {
    await command("SolanaPilot: Set API Key");
    await page.locator(".quick-input-list .monaco-list-row", { hasText: "Custom" }).click();
    const box = page.locator(".quick-input-widget input[type=password]");
    await box.fill(key);
    await box.press("Enter");
  };
  await type("a-wrong-key-000000");
  await expect(page.locator(".notification-toast", { hasText: /key/i }).first()).toBeVisible();
  await shot(page, "2-wrong-key");
  await page.locator(".notification-toast").first().hover();
  await command("Notifications: Clear All Notifications");
  await type(KEY);
  await expect(page.getByText("accepted the key and the model").first()).toBeVisible();
});

test("one idea becomes a deployed and registered program", async () => {
  const { panel, page } = editor;
  await panel.getByLabel("Your message").fill("A tip jar for my stream");
  await panel.getByRole("button", { name: "Send" }).click();

  const write = panel.getByRole("region", { name: /Write \d+ files/ });
  await expect(write).toBeVisible({ timeout: 60_000 });
  expect(fs.readdirSync(project)).toEqual([]);
  await write.getByRole("button", { name: LIB }).click();
  await expect(page.locator(".tab", { hasText: "lib.rs" }).first()).toBeVisible();
  await shot(page, "3-files");
  await write.getByRole("button", { name: "Write files" }).click();

  await answer(panel, /Run AI-written code/, "I understand, build it");
  await answer(panel, /Apply fix 1 of 3/, "Apply and build again", 10 * 60_000);
  await answer(panel, /Write and run these tests/, "Write and run tests", 10 * 60_000);
  const deploy = panel.getByRole("region", { name: /Deploy tip_jar on localnet/ });
  await expect(deploy).toBeVisible({ timeout: 10 * 60_000 });
  await expect(deploy).toContainText(wallet.address);
  await expect(deploy).toContainText("10 SOL");
  await shot(page, "4-deploy");
  await deploy.getByRole("button", { name: "Deploy", exact: true }).click();
  await answer(panel, /Add it to the public registry/, "Add to registry", 3 * 60_000);
  await expect(panel.getByText("tip_jar is on localnet and in the registry.")).toBeVisible({ timeout: 90_000 });
  await expect(panel.getByText("3 passed, 0 failed")).toBeVisible();
  await shot(page, "5-result");
});

test("what the panel says is true", async () => {
  programId = /declare_id!\("(\w+)"\)/.exec(read(LIB))?.[1] ?? "";
  expect(read("Anchor.toml")).toContain(programId);
  expect(read(LIB)).toContain(FIXED_LINE);

  const data = await network.connection.getAccountInfo(programDataAddress(new PublicKey(programId)));
  expect(parseProgramData(data?.data ?? new Uint8Array())?.upgradeAuthority).toBe(wallet.address);
  const onChain = data?.data.subarray(45) ?? Buffer.alloc(0);
  const built = fs.readFileSync(path.join(project, "target/deploy/tip_jar.so"));
  expect(onChain.subarray(0, built.length).equals(built)).toBe(true);

  const target = { cluster: "localnet" as const, rpcUrl: network.rpcUrl, walletPath: wallet.path, walletAddress: wallet.address };
  const entry = await new RegistryClient({ target, version: "0" }).find(programId);
  expect(entry).toMatchObject({ name: "tip_jar", description: DESCRIPTION, registeredBy: wallet.address });

  // One request per task, each with the user's key; tests and review saw the fixed code.
  expect(ai.requests.map((r) => r.task)).toEqual(["plan", "generate", "fix", "tests", "review"]);
  expect(ai.requests.every((r) => r.authorization === `Bearer ${KEY}`)).toBe(true);
  for (const task of ["tests", "review"]) expect(ai.requests.find((r) => r.task === task)?.prompt).toContain(FIXED_LINE);
});

test("the program is in the explorer and in My Programs", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await installWallet(page, wallet.keypair.secretKey);
  // The home page shows a tip jar as its example, so only the list and the program's own page count.
  await page.goto(`${explorer.url}/explorer?search=${programId}`);
  await page.getByRole("link", { name: "tip_jar" }).click();
  await page.waitForURL(`**/program/${programId}`);
  await expect(page.getByRole("heading", { name: "tip_jar" })).toBeVisible();
  await expect(page.getByText(DESCRIPTION)).toBeVisible();
  // Read from the network, not from the registry: the wallet of this run controls the program.
  await expect(page.getByText("Registered by the wallet that controls it")).toBeVisible();
  await shot(page, "6-explorer");

  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.getByRole("button", { name: /Phantom/ }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
  await page.goto(`${explorer.url}/programs`);
  await expect(page.getByRole("link", { name: "tip_jar" }).first()).toBeVisible();
  await expect(page.getByText(programId.slice(0, 4)).first()).toBeVisible();
  await expect(page.getByText(DESCRIPTION)).toBeVisible();
  await shot(page, "7-my-programs");
  await context.close();
});
