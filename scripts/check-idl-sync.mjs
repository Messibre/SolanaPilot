#!/usr/bin/env node
/**
 * check:idl-sync (T-095) — fails when the registry program and its client copies drift apart.
 *
 * Checks:
 * 1. idl/solanapilot_registry.json and web-explorer/lib/idl.json are identical (deep JSON equality).
 * 2. The IDL `address` equals `declare_id!` in programs/registry/src/lib.rs.
 * 3. The IDL `address` is the program ID of the most recent row in docs/deployments.md.
 * 4. Every account / instruction / event discriminator equals sha256("<kind>:<name>")[0..8].
 *
 * Exit code 0 = in sync; 1 = at least one problem (each printed on its own line).
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rel = (p) => path.join(root, p);
const problems = [];

function readJson(p) {
  try {
    return JSON.parse(readFileSync(rel(p), "utf8"));
  } catch (err) {
    problems.push(`${p}: cannot read/parse (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}

const canonical = readJson("idl/solanapilot_registry.json");
const webCopy = readJson("web-explorer/lib/idl.json");

if (canonical && webCopy && !isDeepStrictEqual(canonical, webCopy)) {
  problems.push("web-explorer/lib/idl.json differs from idl/solanapilot_registry.json (copy the canonical IDL over it)");
}

if (canonical) {
  const address = canonical.address;

  const lib = readFileSync(rel("programs/registry/src/lib.rs"), "utf8");
  const declared = /declare_id!\(\s*"([1-9A-HJ-NP-Za-km-z]{32,44})"\s*\)/.exec(lib)?.[1];
  if (!declared) problems.push("programs/registry/src/lib.rs: no declare_id!(...) found");
  else if (declared !== address) problems.push(`IDL address ${address} != declare_id! ${declared}`);

  const deployments = readFileSync(rel("docs/deployments.md"), "utf8");
  const rows = deployments.split(/\r?\n/).filter((l) => /^\|\s*\d{4}-\d{2}-\d{2}/.test(l));
  const latest = rows.at(-1);
  const deployedId = latest ? /`([1-9A-HJ-NP-Za-km-z]{32,44})`/.exec(latest)?.[1] : undefined;
  if (!deployedId) problems.push("docs/deployments.md: no deployment row with a program ID found");
  else if (deployedId !== address) problems.push(`IDL address ${address} != latest docs/deployments.md program ${deployedId}`);

  const disc = (kind, name) => [...createHash("sha256").update(`${kind}:${name}`).digest().subarray(0, 8)];
  const checkAll = (list, kind, label) => {
    for (const item of list ?? []) {
      const want = disc(kind, item.name);
      if (!isDeepStrictEqual(item.discriminator, want)) {
        problems.push(`${label} ${item.name}: discriminator ${JSON.stringify(item.discriminator)} != sha256("${kind}:${item.name}") ${JSON.stringify(want)}`);
      }
    }
  };
  checkAll(canonical.accounts, "account", "account");
  checkAll(canonical.instructions, "global", "instruction");
  checkAll(canonical.events, "event", "event");
}

if (problems.length > 0) {
  console.error("IDL sync check: FAILED");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("IDL sync check: OK (copies identical, address matches declare_id! and docs/deployments.md, discriminators valid)");
