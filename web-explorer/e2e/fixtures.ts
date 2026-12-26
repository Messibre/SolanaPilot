/**
 * Shared Playwright fixtures for the web explorer E2E suite (T-080).
 *
 * - `db`            PrismaClient bound to DATABASE_URL_TEST; every scenario starts with empty tables.
 * - `mockRpc`       control the mock Solana RPC (mode ok|down|corrupt|slow|no-programs, stats, seed).
 * - `seededRegistry` registry entries served by the mock RPC (IDL-encoded by Anchor's coder).
 * - `fakeWallet`    injects `window.phantom.solana` backed by a real ed25519 keypair (tweetnacl in the page).
 * - `signedIn`      signs in through the UI with the fake wallet.
 * - `logGuard`      (auto) fails a scenario on unexpected console errors, page errors,
 *                   failed same-origin requests or server error log lines (Agent.md §18.9).
 */
import { test as base, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { APP_URL, RPC_URL, SERVER_LOG, WEB_ROOT, testDatabaseUrl } from "./support/env";

export type RpcMode = "ok" | "down" | "corrupt" | "slow" | "no-programs";

export interface SeedEntry {
  programId: string;
  pda: string;
  programName: string;
  description: string;
  instructionCount: number;
  creator: string;
  registeredAt: number;
  lastUpdated: number;
  generatorVersion: string;
  deploymentCount: number;
  bump?: number;
  /** What the network has at the program ID. Without it: a program that the creator can change. */
  chain?: { kind: "program"; authority: string } | { kind: "final" | "closed" | "missing" };
}

export interface SeedFile {
  wallets: Record<"A" | "B" | "C" | "Stranger", { seedByte: number; address: string }>;
  programId: string;
  entries: SeedEntry[];
}

export const SEED: SeedFile = JSON.parse(
  readFileSync(path.join(WEB_ROOT, "e2e", "fixtures", "registry-seed.json"), "utf8"),
) as SeedFile;

export interface MockRpc {
  url: string;
  setMode(mode: RpcMode): Promise<void>;
  stats(reset?: boolean): Promise<{ mode: RpcMode; rpcCalls: number; byMethod: Record<string, number> }>;
  seed(entries: SeedEntry[]): Promise<void>;
}

export interface FakeWallet {
  address: string;
  /** Next signMessage call returns a signature from a different key (verification must fail). */
  corruptNextSignature(): Promise<void>;
  /** Next signMessage call rejects as if the user pressed "Cancel". */
  rejectNextSignature(): Promise<void>;
  /** Switch the wallet's active account (persists for the current page only). */
  switchTo(seedByte: number): Promise<string>;
}

export interface LogGuard {
  /** Allow console/server/request errors matching this pattern in the current scenario. */
  allow(pattern: RegExp): void;
}

interface Fixtures {
  db: PrismaClient;
  cleanDb: void;
  mockRpc: MockRpc;
  seededRegistry: SeedEntry[];
  walletSeedByte: number;
  fakeWallet: FakeWallet;
  signedIn: { address: string };
  logGuard: LogGuard;
}

interface WorkerFixtures {
  workerDb: PrismaClient;
}

const NACL_SRC = readFileSync(path.join(WEB_ROOT, "node_modules", "tweetnacl", "nacl-fast.min.js"), "utf8");

async function rpcControl(pathname: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${RPC_URL}${pathname}`, init);
  if (!res.ok) throw new Error(`mock RPC control ${pathname} failed: HTTP ${res.status}`);
  return res.json();
}

function serverLogSize(): number {
  return existsSync(SERVER_LOG) ? statSync(SERVER_LOG).size : 0;
}

function readServerLogFrom(offset: number): string {
  if (!existsSync(SERVER_LOG)) return "";
  return readFileSync(SERVER_LOG).subarray(offset).toString("utf8");
}

/** Install the fake Phantom provider into every page of the context. */
async function installWallet(page: Page, seedByte: number): Promise<void> {
  await page.addInitScript(NACL_SRC);
  await page.addInitScript(
    ({ seedByte: sb }) => {
      type Nacl = {
        sign: {
          keyPair: { fromSeed(seed: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array } };
          detached(msg: Uint8Array, sk: Uint8Array): Uint8Array;
        };
      };
      const w = window as unknown as {
        nacl: Nacl;
        phantom?: unknown;
        solana?: unknown;
        __fakeWallet: { next: "ok" | "corrupt" | "reject"; address: string; useSeed(b: number): void };
      };
      let kp = w.nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(sb));
      const other = w.nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(250));
      const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
      const b58 = (bytes: Uint8Array): string => {
        const digits = [0];
        for (const byte of bytes) {
          let carry = byte;
          for (let j = 0; j < digits.length; j++) {
            carry += digits[j] << 8;
            digits[j] = carry % 58;
            carry = (carry / 58) | 0;
          }
          while (carry) {
            digits.push(carry % 58);
            carry = (carry / 58) | 0;
          }
        }
        let out = "";
        for (const byte of bytes) {
          if (byte !== 0) break;
          out += "1";
        }
        for (let k = digits.length - 1; k >= 0; k--) out += ALPHABET[digits[k]];
        return out;
      };
      let address = b58(kp.publicKey);
      const publicKey = {
        toBase58: () => address,
        toString: () => address,
        toBytes: () => kp.publicKey,
        equals: (o: { toBase58(): string }) => o?.toBase58?.() === address,
      };
      w.__fakeWallet = {
        next: "ok",
        address,
        // Simulates the user switching accounts inside the wallet extension.
        useSeed(b: number) {
          kp = w.nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(b));
          address = b58(kp.publicKey);
          w.__fakeWallet.address = address;
        },
      };
      const listeners: Record<string, Array<(...a: unknown[]) => void>> = {};
      const provider = {
        isPhantom: true,
        publicKey: null as typeof publicKey | null,
        isConnected: false,
        async connect() {
          provider.publicKey = publicKey;
          provider.isConnected = true;
          (listeners.connect ?? []).forEach((f) => f(publicKey));
          return { publicKey };
        },
        async disconnect() {
          provider.publicKey = null;
          provider.isConnected = false;
          (listeners.disconnect ?? []).forEach((f) => f());
        },
        async signMessage(message: Uint8Array) {
          const mode = w.__fakeWallet.next;
          w.__fakeWallet.next = "ok";
          if (mode === "reject") throw Object.assign(new Error("User rejected the request."), { code: 4001 });
          const key = mode === "corrupt" ? other.secretKey : kp.secretKey;
          return { signature: w.nacl.sign.detached(message, key), publicKey };
        },
        on(event: string, fn: (...a: unknown[]) => void) {
          (listeners[event] ??= []).push(fn);
        },
        off(event: string, fn: (...a: unknown[]) => void) {
          listeners[event] = (listeners[event] ?? []).filter((f) => f !== fn);
        },
        removeListener(event: string, fn: (...a: unknown[]) => void) {
          provider.off(event, fn);
        },
      };
      w.phantom = { solana: provider };
      w.solana = provider;
    },
    { seedByte },
  );
}

export function walletAddress(seedByte: number): string {
  return bs58.encode(nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(seedByte)).publicKey);
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  workerDb: [
    async ({}, use) => {
      const client = new PrismaClient({ datasourceUrl: testDatabaseUrl() });
      await use(client);
      await client.$disconnect();
    },
    { scope: "worker" },
  ],

  db: async ({ workerDb }, use) => {
    await use(workerDb);
  },

  cleanDb: [
    async ({ workerDb }, use) => {
      await workerDb.$executeRawUnsafe('TRUNCATE TABLE "identities", "wallet_nonces", "users" RESTART IDENTITY CASCADE');
      await use();
    },
    { auto: true },
  ],

  mockRpc: [
    async ({}, use) => {
      const api: MockRpc = {
        url: RPC_URL,
        async setMode(mode) {
          await rpcControl("/__mode", { method: "POST", body: JSON.stringify({ mode }) });
        },
        async stats(reset = false) {
          return (await rpcControl(`/__stats${reset ? "?reset=1" : ""}`)) as Awaited<ReturnType<MockRpc["stats"]>>;
        },
        async seed(entries) {
          await rpcControl("/__seed", { method: "POST", body: JSON.stringify({ entries }) });
        },
      };
      if (process.env.E2E_DISABLE_MOCK_RPC !== "1") {
        await api.setMode("ok");
        await api.seed(SEED.entries);
      }
      await use(api);
      if (process.env.E2E_DISABLE_MOCK_RPC !== "1") {
        await api.setMode("ok");
        await api.seed(SEED.entries);
      }
    },
    { auto: true },
  ],

  seededRegistry: async ({ mockRpc }, use) => {
    await mockRpc.seed(SEED.entries);
    await use(SEED.entries);
  },

  walletSeedByte: [SEED.wallets.A.seedByte, { option: true }],

  // Each scenario gets its own client IP (TRUST_PROXY=1 in the E2E env) so per-IP rate limits never
  // carry over from one scenario to the next.
  extraHTTPHeaders: async ({}, use, testInfo) => {
    let h = 0;
    for (const ch of testInfo.testId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    await use({ "x-forwarded-for": `10.${(h >>> 16) & 255}.${(h >>> 8) & 255}.${h & 255}` });
  },

  fakeWallet: async ({ page, walletSeedByte }, use) => {
    await installWallet(page, walletSeedByte);
    const address = walletAddress(walletSeedByte);
    await use({
      address,
      async corruptNextSignature() {
        await page.evaluate(() => {
          (window as unknown as { __fakeWallet: { next: string } }).__fakeWallet.next = "corrupt";
        });
      },
      async switchTo(seedByte: number) {
        await page.evaluate((b) => {
          (window as unknown as { __fakeWallet: { useSeed(x: number): void } }).__fakeWallet.useSeed(b);
        }, seedByte);
        return walletAddress(seedByte);
      },
      async rejectNextSignature() {
        await page.evaluate(() => {
          (window as unknown as { __fakeWallet: { next: string } }).__fakeWallet.next = "reject";
        });
      },
    });
  },

  signedIn: async ({ page, fakeWallet }, use) => {
    // Drives the real UI: Header "Sign in" → dialog → wallet option → signed-in menu.
    await page.goto("/");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /phantom|solana wallet/i }).click();
    await expect(page.getByRole("button", { name: /account menu/i })).toBeVisible();
    await use({ address: fakeWallet.address });
  },

  logGuard: [
    async ({ page }, use, testInfo) => {
      const allowed: RegExp[] = [];
      const problems: string[] = [];
      const isAllowed = (text: string) => allowed.some((r) => r.test(text));
      const appOrigin = new URL(APP_URL).origin;
      const logStart = serverLogSize();

      page.on("console", (msg) => {
        if (msg.type() === "error" && !isAllowed(msg.text())) problems.push(`console.error: ${msg.text()}`);
      });
      page.on("pageerror", (err) => {
        if (!isAllowed(err.message)) problems.push(`pageerror: ${err.message}`);
      });
      page.on("requestfailed", (req) => {
        const failure = req.failure()?.errorText ?? "failed";
        // Navigations aborted by the test itself (e.g. following a redirect off-site) are not app failures.
        if (failure.includes("ERR_ABORTED")) return;
        if (new URL(req.url()).origin === appOrigin && !isAllowed(req.url())) {
          problems.push(`request failed: ${req.method()} ${req.url()} (${failure})`);
        }
      });
      page.on("response", (res) => {
        const url = res.url();
        if (new URL(url).origin === appOrigin && res.status() >= 400 && !isAllowed(`${res.status()} ${url}`)) {
          problems.push(`HTTP ${res.status()} ${res.request().method()} ${url}`);
        }
      });

      await use({ allow: (p) => allowed.push(p) });

      const serverLines = readServerLogFrom(logStart)
        .split(/\r?\n/)
        .filter((l) => /\b(error|unhandled|⨯)\b|⨯/i.test(l) && !isAllowed(l));
      problems.push(...serverLines.map((l) => `server log: ${l.trim()}`));

      if (problems.length > 0 && testInfo.status === testInfo.expectedStatus) {
        await testInfo.attach("log-guard", { body: problems.join("\n"), contentType: "text/plain" });
        throw new Error(`Unexpected errors during scenario (Agent.md §18.9):\n${problems.join("\n")}`);
      }
    },
    { auto: true },
  ],
});

export { expect };
