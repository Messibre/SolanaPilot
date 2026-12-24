import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const SECRET_PATTERNS = [
  {
    name: "Gemini API Key",
    regex: /AIza[0-9A-Za-z-_]{35}/,
  },
  {
    name: "Anthropic API Key",
    regex: /sk-ant-[a-zA-Z0-9_-]{20,}/,
  },
  {
    name: "OpenAI API Key",
    regex: /sk-[a-zA-Z0-9_-]{20,}/,
  },
  {
    name: "GitHub Token",
    regex: /ghp_[a-zA-Z0-9]{36}/,
  },
  {
    name: "Solana 64-byte Keypair Array",
    regex: /\[\s*(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\s*,\s*){63}(?:25[0-5]|2[0-4]\d|1?\d?\d)\s*\]/,
  },
  {
    name: "Base58 Key/Secret",
    regex: /(?:key|secret)\s*[:=]\s*["']?([1-9A-HJ-NP-Za-km-z]{80,90})["']?/i,
  },
  {
    name: "Bearer Token",
    regex: /Bearer\s+[a-zA-Z0-9_.\-~+/=]{20,}/,
  },
  {
    name: "Private Key Block",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
];

const PLACEHOLDER_SUBSTRINGS = [
  "your-",
  "your_",
  "your ",
  "<your",
  "placeholder",
  "dummy",
  "example",
  "mock",
  "fake",
  "test-",
  "xxxx",
  "...",
  "INSERT_",
  "CHANGE_ME",
];

export function isPlaceholder(text, filepath = "") {
  const normPath = filepath.replace(/\\/g, "/");
  if (normPath.endsWith(".env.example") || normPath.includes(".example")) {
    return true;
  }
  const lower = text.toLowerCase();
  return PLACEHOLDER_SUBSTRINGS.some((ph) => lower.includes(ph.toLowerCase()));
}

/** Tests need values that look like API keys. A wallet or a private key block is never fine, also there. */
const RULES_FOR_TESTS = new Set(["Solana 64-byte Keypair Array", "Private Key Block"]);

/** Looks at the whole text, so a key spread over several lines is found too. */
export function scanContent(content, filepath = "") {
  const isTest = /\.(test|spec)\.[cm]?[jt]sx?$/.test(filepath);
  const findings = [];
  for (const pattern of SECRET_PATTERNS) {
    if (isTest && !RULES_FOR_TESTS.has(pattern.name)) continue;
    for (const match of content.matchAll(new RegExp(pattern.regex, `${pattern.regex.flags}g`))) {
      if (isPlaceholder(match[0], filepath)) continue;
      findings.push({ file: filepath, line: content.slice(0, match.index).split("\n").length, rule: pattern.name });
    }
  }
  return findings.sort((a, b) => a.line - b.line);
}

/** Files git knows about, staged ones included. Fails when git fails: no list must not mean no secrets. */
export function getTrackedAndStagedFiles(cwd = process.cwd()) {
  return execFileSync("git", ["ls-files", "-z"], { cwd, encoding: "utf8" })
    .split("\0")
    .filter((file) => file && !imageOrBinaryExts.has(path.extname(file).toLowerCase()));
}

const imageOrBinaryExts = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".pdf",
  ".lock",
  ".vsix",
  ".wasm",
  ".so",
  ".dylib",
  ".dll",
  ".exe",
]);

export function runSecretScan(cwd = process.cwd()) {
  const files = getTrackedAndStagedFiles(cwd);
  const allFindings = [];

  for (const file of files) {
    const fullPath = path.resolve(cwd, file);
    if (!fs.existsSync(fullPath)) continue;
    let content;
    try {
      content = fs.readFileSync(fullPath, "utf8");
    } catch {
      continue;
    }
    const findings = scanContent(content, file);
    allFindings.push(...findings);
  }

  return allFindings;
}

if (process.argv[1] && (process.argv[1].endsWith("check-secrets.mjs") || process.argv[1].endsWith("check-secrets"))) {
  const findings = runSecretScan();
  if (findings.length > 0) {
    console.error(`Secret check FAILED: Found ${findings.length} potential secret(s):`);
    for (const f of findings) {
      // CRITICAL: print only file and line, never the matched text
      console.error(`  ${f.file}:${f.line} [${f.rule}]`);
    }
    process.exit(1);
  } else {
    console.log("Secret check: OK (no secrets detected)");
    process.exit(0);
  }
}
