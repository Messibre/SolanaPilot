import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { appEnv, WEB_ROOT } from "./env";

/** Any text that looks like a tag of Google Search Console. */
export const GOOGLE_TAG = "e2e_google-tag_0123456789012345678901234567";

function freePort(): string {
  const script = "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})";
  return spawnSync(process.execPath, ["-e", script], { encoding: "utf8" }).stdout;
}

/**
 * A second copy of the built app that has never reached a Solana RPC, so it has no older registry to show.
 * The app of the other scenarios always has one after its first page.
 */
export async function startOfflineApp(): Promise<{ url: string; stop: () => void }> {
  const port = freePort();
  const url = `http://localhost:${port}`;
  const next = path.join(WEB_ROOT, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [next, "start", "-p", port], {
    cwd: WEB_ROOT,
    env: { ...process.env, ...appEnv(), AUTH_URL: url, SOLANA_RPC_URL: "http://127.0.0.1:1", GOOGLE_SITE_VERIFICATION: GOOGLE_TAG },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    const isUp = await fetch(`${url}/robots.txt`).then((r) => r.ok, () => false);
    if (isUp) return { url, stop: () => void child.kill() };
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  child.kill();
  throw new Error("the second app did not start");
}
