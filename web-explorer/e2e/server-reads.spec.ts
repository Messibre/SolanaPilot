import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { test, expect, SEED, type SeedEntry } from "./fixtures";
import { RPC_PORT, WEB_ROOT } from "./support/env";

function key(n: number): string {
  const seed = new Uint8Array(32);
  seed[0] = 7;
  seed[1] = n;
  return bs58.encode(nacl.sign.keyPair.fromSeed(seed).publicKey);
}

/** 25 IDL-encodable entries with distinct names, newest first by `registeredAt`. */
function manyEntries(): SeedEntry[] {
  return Array.from({ length: 25 }, (_, i) => ({
    programId: key(i),
    pda: key(100 + i),
    programName: `Paged Program ${String(i + 1).padStart(2, "0")}`,
    description: `Pagination fixture ${i + 1}`,
    instructionCount: 2,
    creator: SEED.wallets.C.address,
    registeredAt: 1_763_000_000 - i * 60,
    lastUpdated: 1_763_000_000 - i * 60,
    generatorVersion: "1.0.0",
    deploymentCount: i,
  }));
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test.describe("chain reads happen on the server (T-083)", () => {
  test("the browser never talks to the RPC; the server does", async ({ page, mockRpc, seededRegistry }) => {
    const browserRpcRequests: string[] = [];
    page.on("request", (req) => {
      if (new URL(req.url()).port === String(RPC_PORT)) browserRpcRequests.push(req.url());
    });
    await mockRpc.stats(true);

    await page.goto("/");
    await expect(page.getByText(seededRegistry[0].programName, { exact: true })).toBeVisible();

    expect(browserRpcRequests).toEqual([]);
    const stats = await mockRpc.stats();
    expect(stats.byMethod.getProgramAccounts ?? 0).toBeGreaterThan(0);
  });

  test("pagination via the UI: rows per page, next and previous", async ({ page, mockRpc }) => {
    await mockRpc.seed(manyEntries());
    await page.goto("/");

    const pager = page.getByRole("navigation", { name: "Pagination" });
    await expect(pager.getByText("Showing 1–20 of 25")).toBeVisible();

    await pager.getByLabel("Rows per page").selectOption("10");
    await expect(pager.getByText("Showing 1–10 of 25")).toBeVisible();
    await expect(page.getByText("Paged Program 01", { exact: true })).toBeVisible();
    await expect(page.getByText("Paged Program 11", { exact: true })).toHaveCount(0);
    await expect(pager.getByRole("button", { name: "Previous page" })).toBeDisabled();

    await pager.getByRole("button", { name: "Next page" }).click();
    await expect(pager.getByText("Showing 11–20 of 25")).toBeVisible();
    await expect(page.getByText("Paged Program 11", { exact: true })).toBeVisible();
    await expect(page.getByText("Paged Program 01", { exact: true })).toHaveCount(0);

    await pager.getByRole("button", { name: "Next page" }).click();
    await expect(pager.getByText("Showing 21–25 of 25")).toBeVisible();
    await expect(pager.getByRole("button", { name: "Next page" })).toBeDisabled();

    await pager.getByRole("button", { name: "Previous page" }).click();
    await expect(pager.getByText("Showing 11–20 of 25")).toBeVisible();
  });

  test("search runs on the server and resets to the first page", async ({ page, mockRpc }) => {
    await mockRpc.seed(manyEntries());
    await page.goto("/");
    const pager = page.getByRole("navigation", { name: "Pagination" });
    await pager.getByLabel("Rows per page").selectOption("10");
    await pager.getByRole("button", { name: "Next page" }).click();
    await expect(pager.getByText("Showing 11–20 of 25")).toBeVisible();

    await page.getByRole("searchbox").fill("Paged Program 2");
    await expect(pager.getByText("Showing 1–6 of 6")).toBeVisible();
    await expect(page.getByText("Paged Program 25", { exact: true })).toBeVisible();
  });

  test("client bundle contains no Anchor / RPC code", async () => {
    const files = walk(path.join(WEB_ROOT, ".next", "static")).filter((f) => f.endsWith(".js"));
    expect(files.length).toBeGreaterThan(0);
    const markers = ["coral-xyz", "@anchor-lang/core", "getProgramAccounts", "Account not found", "BorshAccountsCoder"];
    const hits = files.flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return markers.filter((m) => src.includes(m)).map((m) => `${path.basename(f)}: ${m}`);
    });
    expect(hits).toEqual([]);
  });
});

test("/api/programs is never reused from the browser cache (stale data after reload)", async ({ request }) => {
  const res = await request.get("/api/programs?pageSize=1");
  expect(res.ok()).toBe(true);
  expect(res.headers()["cache-control"]).toBe("no-store");
});
