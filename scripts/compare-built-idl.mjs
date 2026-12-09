#!/usr/bin/env node
/**
 * compare-built-idl — CI check that the IDL produced by `anchor build` still matches the committed
 * idl/<name>.json that the extension and web explorer decode with.
 *
 * Usage: node scripts/compare-built-idl.mjs <built.json> <committed.json> <expected program id>
 *
 * Compares the parts clients rely on (address, instructions, accounts, events, errors, types).
 * `docs` (doc-comment text) is ignored: it never affects encoding and varies with toolchains.
 * On a mismatch every differing JSON path is printed (up to 60) so the cause is visible in the log.
 * Exit 0 = match, 1 = mismatch or unreadable input.
 */
import { readFileSync } from "node:fs";

const [builtPath, committedPath, programId] = process.argv.slice(2);
if (!builtPath || !committedPath || !programId) {
  console.error("usage: compare-built-idl.mjs <built.json> <committed.json> <program id>");
  process.exit(1);
}

const KEYS = ["address", "instructions", "accounts", "events", "errors", "types"];

function stripDocs(value) {
  if (Array.isArray(value)) return value.map(stripDocs);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => k !== "docs")
        .map(([k, v]) => [k, stripDocs(v)]),
    );
  }
  return value;
}

/** Lists differing paths between a and b. */
export function diffPaths(a, b, path = "", out = []) {
  if (Object.is(a, b)) return out;
  const isObj = (v) => v !== null && typeof v === "object";
  if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b)) {
    out.push(`${path || "(root)"}: built=${short(a)} committed=${short(b)}`);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const label = Array.isArray(a) ? `${path}[${k}]${nameOf(a[k] ?? b[k])}` : path ? `${path}.${k}` : k;
    diffPaths(a[k], b[k], label, out);
  }
  return out;
}

function nameOf(v) {
  return v && typeof v === "object" && typeof v.name === "string" ? `(${v.name})` : "";
}

function short(v) {
  if (v === undefined) return "(missing)";
  const s = JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}...` : s;
}

let built, committed;
try {
  built = JSON.parse(readFileSync(builtPath, "utf8"));
  committed = JSON.parse(readFileSync(committedPath, "utf8"));
} catch (err) {
  console.log(`::error::cannot read IDL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

if (built.address !== programId) {
  console.log(`::error::built IDL address ${built.address} != expected program id ${programId}`);
  process.exit(1);
}

const pick = (idl) => stripDocs(Object.fromEntries(KEYS.map((k) => [k, idl[k] ?? null])));
const diffs = diffPaths(pick(built), pick(committed));
if (diffs.length) {
  console.log(`::error::${committedPath} differs from the built IDL in ${diffs.length} place(s):`);
  for (const d of diffs.slice(0, 60)) console.log(`  ${d}`);
  if (diffs.length > 60) console.log(`  ... and ${diffs.length - 60} more`);
  console.log(`If the program changed on purpose, copy ${builtPath} to idl/ and web-explorer/lib/idl.json.`);
  process.exit(1);
}
console.log("built IDL matches the committed IDL (docs ignored)");
