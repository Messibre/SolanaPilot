#!/usr/bin/env node
/**
 * Mock Solana JSON-RPC server for end-to-end tests.
 *
 * - Serves `getHealth`, `getProgramAccounts`, `getMultipleAccounts`, `getVersion`, `getSlot`, `getLatestBlockhash`.
 * - Program accounts are encoded with Anchor's real coder from `lib/idl.json`
 *   (never hand-built byte arrays), so the app has to decode real on-chain layout.
 * - Modes (switch with `POST /__mode {"mode":"ok|down|corrupt|slow|no-programs"}` or `GET /__mode?set=...`):
 *     ok      — seeded accounts
 *     down    — every JSON-RPC request gets its socket destroyed (connection reset)
 *     corrupt — seeded accounts plus one account with a valid discriminator and garbage body
 *     slow    — seeded accounts after SLOW_MS (default 2500 ms)
 *     no-programs — the registry answers, `getMultipleAccounts` fails
 * - `getMultipleAccounts` has the program of every seeded entry: one that `creator` can change, or what the
 *   entry's `chain` says: {"kind":"program","authority":"..."} | {"kind":"final"} | {"kind":"closed"} | {"kind":"missing"}.
 *   The bytes follow the layout of the upgradeable loader, checked against a real solana-test-validator.
 * - `POST /__seed` with `{ "entries": [...] }` replaces the seed; `GET /__stats` reports
 *   how many JSON-RPC calls were served (used to prove who talks to the RPC).
 * - CORS headers are always sent so browser-side calls are possible (and observable).
 *
 * Usage: node scripts/mock-rpc.mjs --port 8899 [--seed e2e/fixtures/registry-seed.json]
 */
import http from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import anchor from "@anchor-lang/core";
import web3 from "@solana/web3.js";
import bs58 from "bs58";

const { BorshAccountsCoder, BN } = anchor;
const { PublicKey } = web3;

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const PORT = Number(arg("port", process.env.MOCK_RPC_PORT ?? "8899"));
const SEED_PATH = path.resolve(root, arg("seed", "e2e/fixtures/registry-seed.json"));
const SLOW_MS = Number(process.env.MOCK_RPC_SLOW_MS ?? "2500");
const IDL = JSON.parse(readFileSync(path.join(root, "lib/idl.json"), "utf8"));
const PROGRAM_ID = IDL.address;
const ACCOUNT_NAME = IDL.accounts?.[0]?.name;
if (!ACCOUNT_NAME) throw new Error("IDL has no accounts");

const coder = new BorshAccountsCoder(IDL);
const MODES = new Set(["ok", "down", "corrupt", "slow", "no-programs"]);

let mode = "ok";
let seedEntries = JSON.parse(readFileSync(SEED_PATH, "utf8")).entries;
let encodedCache = null;
const stats = { rpcCalls: 0, byMethod: {} };

/** Encode one seed entry (camelCase JSON) into the raw account bytes with Anchor's coder. */
async function encodeEntry(e) {
  // The raw IDL uses snake_case field names; BorshAccountsCoder encodes by those names.
  const data = await coder.encode(ACCOUNT_NAME, {
    program_id: new PublicKey(e.programId),
    program_name: e.programName,
    description: e.description,
    instruction_count: e.instructionCount,
    creator: new PublicKey(e.creator),
    registered_at: new BN(e.registeredAt),
    last_updated: new BN(e.lastUpdated),
    generator_version: e.generatorVersion,
    deployment_count: new BN(e.deploymentCount),
    bump: e.bump ?? 255,
  });
  return data;
}

async function encodedAccounts() {
  if (encodedCache) return encodedCache;
  const out = [];
  for (const e of seedEntries) {
    out.push({ pubkey: e.pda, data: await encodeEntry(e) });
  }
  encodedCache = out;
  return out;
}

function corruptAccount() {
  const disc = Buffer.from(IDL.accounts[0].discriminator);
  // Valid discriminator, then a string length prefix that runs past the end of the buffer.
  const body = Buffer.from([0xff, 0xff, 0xff, 0x7f, 1, 2, 3]);
  return { pubkey: "Corrupt1111111111111111111111111111111111111", data: Buffer.concat([disc, body]) };
}

function matchesFilters(data, filters = []) {
  for (const f of filters) {
    if (f.dataSize !== undefined && data.length !== f.dataSize) return false;
    if (f.memcmp) {
      const want = f.memcmp.encoding === "base64"
        ? Buffer.from(f.memcmp.bytes, "base64")
        : Buffer.from(bs58.decode(f.memcmp.bytes));
      const got = data.subarray(f.memcmp.offset, f.memcmp.offset + want.length);
      if (!Buffer.from(got).equals(want)) return false;
    }
  }
  return true;
}

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const u32 = (n) => Buffer.from([n, 0, 0, 0]);

/** Program { tag 2, address of ProgramData } and ProgramData { tag 3, slot, option of an address, code }. */
function programAccounts(entry) {
  const id = new PublicKey(entry.programId);
  const dataAddress = PublicKey.findProgramAddressSync([id.toBuffer()], LOADER)[0];
  const chain = entry.chain ?? { kind: "program", authority: entry.creator };
  if (chain.kind === "missing") return [];
  const program = { address: id.toBase58(), executable: true, data: Buffer.concat([u32(2), dataAddress.toBuffer()]) };
  if (chain.kind === "closed") return [program];
  const authority = chain.kind === "final" ? null : new PublicKey(chain.authority);
  const head = Buffer.concat([u32(3), Buffer.alloc(8, 7), Buffer.from([authority ? 1 : 0]), authority?.toBuffer() ?? Buffer.alloc(32)]);
  return [program, { address: dataAddress.toBase58(), executable: false, data: Buffer.concat([head, Buffer.alloc(1000, 0x7f)]) }];
}

function readAccount(address, dataSlice) {
  const found = seedEntries.flatMap(programAccounts).find((a) => a.address === address);
  if (!found) return null;
  const { offset, length } = dataSlice ?? { offset: 0, length: found.data.length };
  const data = found.data.subarray(offset, offset + length);
  return { data: [data.toString("base64"), "base64"], executable: found.executable, lamports: 1_000_000, owner: LOADER.toBase58(), rentEpoch: 0, space: found.data.length };
}

function toRpcAccount({ pubkey, data }) {
  return {
    pubkey,
    account: {
      data: [Buffer.from(data).toString("base64"), "base64"],
      executable: false,
      lamports: 2_000_000,
      owner: PROGRAM_ID,
      rentEpoch: 0,
      space: data.length,
    },
  };
}

async function handleRpc(req) {
  const { method, params = [], id } = req;
  stats.rpcCalls += 1;
  stats.byMethod[method] = (stats.byMethod[method] ?? 0) + 1;
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "getHealth":
      return ok("ok");
    case "getGenesisHash":
      return ok("MockGenesis11111111111111111111111111111111");
    case "getVersion":
      return ok({ "solana-core": "2.1.0-mock", "feature-set": 0 });
    case "getSlot":
      return ok(1000);
    case "getLatestBlockhash":
      return ok({ context: { slot: 1000 }, value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 2000 } });
    case "getProgramAccounts": {
      const [programId, config = {}] = params;
      if (programId !== PROGRAM_ID) return ok([]);
      let accounts = await encodedAccounts();
      if (mode === "corrupt") accounts = [...accounts, corruptAccount()];
      const filtered = accounts.filter((a) => matchesFilters(a.data, config.filters));
      const value = filtered.map(toRpcAccount);
      return config.withContext ? ok({ context: { slot: 1000 }, value }) : ok(value);
    }
    case "getMultipleAccounts": {
      const [addresses, config = {}] = params;
      if (mode === "no-programs") return { jsonrpc: "2.0", id, error: { code: -32005, message: "Node is behind" } };
      return ok({ context: { slot: 1000 }, value: addresses.map((address) => readAccount(address, config.dataSlice)) });
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
    if (req.method === "OPTIONS") return send(res, 204, {});

    if (url.pathname === "/__mode") {
      let next = url.searchParams.get("set");
      if (req.method === "POST") next = JSON.parse((await readBody(req)) || "{}").mode;
      if (next !== null && next !== undefined) {
        if (!MODES.has(next)) return send(res, 400, { error: `unknown mode ${next}` });
        mode = next;
      }
      return send(res, 200, { mode });
    }
    if (url.pathname === "/__seed" && req.method === "POST") {
      seedEntries = JSON.parse(await readBody(req)).entries;
      encodedCache = null;
      return send(res, 200, { count: seedEntries.length });
    }
    if (url.pathname === "/__stats") {
      if (url.searchParams.get("reset") === "1") {
        stats.rpcCalls = 0;
        stats.byMethod = {};
      }
      return send(res, 200, { mode, ...stats });
    }
    if (url.pathname === "/__ping") return send(res, 200, { ok: true, mode });

    if (req.method !== "POST") return send(res, 405, { error: "POST JSON-RPC only" });
    if (mode === "down") {
      req.socket.destroy();
      return;
    }
    const body = JSON.parse(await readBody(req));
    if (mode === "slow") await new Promise((r) => setTimeout(r, SLOW_MS));
    const result = Array.isArray(body) ? await Promise.all(body.map(handleRpc)) : await handleRpc(body);
    return send(res, 200, result);
  } catch (err) {
    process.stderr.write(`[mock-rpc] error: ${err instanceof Error ? err.message : String(err)}\n`);
    return send(res, 500, { error: "mock-rpc internal error" });
  }
});

// Fail fast if the seed cannot be encoded with the real IDL.
await encodedAccounts();
server.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`[mock-rpc] listening on http://127.0.0.1:${PORT} program=${PROGRAM_ID} accounts=${seedEntries.length}\n`);
});
