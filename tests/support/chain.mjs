/**
 * Test support: runs the real Solana CLI and a real local validator.
 * Keypairs are created in a private temp directory and removed by `cleanup()`.
 */
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const REGISTRY_ID = new PublicKey("HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa");
export const LOADER_ID = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
/** SPL Memo. A local validator loads it with the old loader, BPFLoader2, which has no upgrades. */
export const NON_UPGRADEABLE_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const PROXY_SO = path.join(root, "target/test-programs/cpi_proxy.so");
export const programDataAddress = (programId) =>
  PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER_ID)[0];
export const entryAddress = (programId) =>
  PublicKey.findProgramAddressSync([Buffer.from("program"), programId.toBuffer()], REGISTRY_ID)[0];

/** Builds tests/programs/cpi-proxy, the small program that the tests deploy. */
export async function buildProxy() {
  const args = [
    "build-sbf", "--arch", "v3",
    "--manifest-path", path.join(root, "tests/programs/cpi-proxy/Cargo.toml"),
    "--sbf-out-dir", path.dirname(PROXY_SO),
    "--", "--target-dir", path.join(root, "target/test-programs/build"), "--locked",
  ];
  await run("cargo", args, { maxBuffer: 32 * 1024 * 1024 });
}

/** Wraps `solana program ...` for one cluster. `payer` pays for everything. */
export class ProgramCli {
  constructor(url, payer) {
    this.url = url;
    this.connection = new Connection(url, "confirmed");
    this.dir = mkdtempSync(path.join(os.tmpdir(), "registry-test-"));
    this.payerFile = this.keyFile(payer);
  }

  keyFile(keypair) {
    const file = path.join(this.dir, `${keypair.publicKey.toBase58()}.json`);
    writeFileSync(file, JSON.stringify([...keypair.secretKey]), { mode: 0o600 });
    return file;
  }

  async program(...args) {
    const { stdout } = await run("solana", [
      "program", ...args, "-u", this.url, "-k", this.payerFile, "--commitment", "confirmed",
    ]);
    return stdout;
  }

  /**
   * Deploys `so` with `authority` as the upgrade authority. Returns the program ID.
   * A program can be called only from the slot after its deployment, so this waits for that slot.
   */
  async deploy(authority, { so = PROXY_SO, programId = Keypair.generate(), final = false } = {}) {
    await this.program(
      "deploy", so,
      "--program-id", programId instanceof PublicKey ? programId.toBase58() : this.keyFile(programId),
      "--upgrade-authority", this.keyFile(authority),
      "--use-rpc",
      ...(final ? ["--final"] : []),
    );
    const deployedBy = await this.connection.getSlot("confirmed");
    while ((await this.connection.getSlot("confirmed")) <= deployedBy) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return programId instanceof PublicKey ? programId : programId.publicKey;
  }

  /** Hands the program to `next`, which can be a PDA. */
  async transfer(programId, from, next) {
    await this.program(
      "set-upgrade-authority", programId.toBase58(),
      "--upgrade-authority", this.keyFile(from),
      "--new-upgrade-authority", next.toBase58(),
      "--skip-new-upgrade-authority-signer-check",
    );
  }

  async makeImmutable(programId, authority) {
    await this.program(
      "set-upgrade-authority", programId.toBase58(), "--upgrade-authority", this.keyFile(authority), "--final",
    );
  }

  async close(programId, authority) {
    await this.program("close", programId.toBase58(), "--authority", this.keyFile(authority), "--bypass-warning");
  }

  /** Writes a loader buffer account controlled by `authority`. Returns its address. */
  async writeBuffer(authority) {
    const buffer = Keypair.generate();
    await this.program(
      "write-buffer", PROXY_SO,
      "--buffer", this.keyFile(buffer), "--buffer-authority", this.keyFile(authority), "--use-rpc",
    );
    return buffer.publicKey;
  }

  cleanup() {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

/**
 * Starts a private solana-test-validator on ports [port, port + 60) with `mint` funded.
 * `args` are extra flags, for example `--upgradeable-program` or `--account`.
 */
export async function startValidator({ port, mint, args = [] }) {
  const ledger = mkdtempSync(path.join(os.tmpdir(), "registry-ledger-"));
  const child = spawn(
    "solana-test-validator",
    [
      "--quiet", "--ledger", ledger, "--mint", mint.toBase58(),
      "--rpc-port", String(port), "--faucet-port", String(port + 5), "--gossip-port", String(port + 6),
      "--dynamic-port-range", `${port + 10}-${port + 59}`,
      ...args,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  let exited = false;
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const closed = new Promise((resolve) => {
    child.on("error", (err) => { output += String(err); exited = true; resolve(); });
    child.on("close", () => { exited = true; resolve(); });
  });
  const stop = async () => {
    if (!exited) child.kill("SIGTERM");
    await closed;
    rmSync(ledger, { recursive: true, force: true });
  };

  const url = `http://127.0.0.1:${port}`;
  const connection = new Connection(url, "confirmed");
  for (let i = 0; i < 120 && !exited; i++) {
    // A refused connection is expected until the RPC port opens.
    const slot = await connection.getSlot("confirmed").catch(() => 0);
    if (slot > 1) return { url, connection, stop };
    await new Promise((r) => setTimeout(r, 500));
  }
  await stop();
  throw new Error(`solana-test-validator did not start on port ${port}: ${output}`);
}
