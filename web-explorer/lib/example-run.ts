/**
 * The example on the home page. It is the run of e2e-flow/ in this repository: one idea, a real build that
 * failed, one fix, three tests and a deploy on a local test network, with prepared answers in place of the AI.
 * test/home-content.test.ts compares it with those files. The number of lines and the amounts are what the
 * panel showed in that run.
 */
export const EXAMPLE_RUN = {
  idea: "A tip jar for my stream",
  files: [
    { path: "programs/tip_jar/src/lib.rs", lines: 60 },
    { path: "programs/tip_jar/Cargo.toml", lines: 26 },
    { path: "Cargo.toml", lines: 13 },
    { path: "Anchor.toml", lines: 16 },
    { path: ".gitignore", lines: 8 },
  ],
  build: {
    error: "error[E0308]: mismatched types",
    line: "jar.total = jar.total.checked_add(amount);",
    reason: "expected `u64`, found `Option<u64>`",
    fixed: "jar.total = jar.total.checked_add(amount).ok_or(TipError::TooMuch)?;",
    why: "checked_add returns an Option",
  },
  tests: ["opens an empty jar", "takes a tip", "refuses an empty tip"],
  review: { severity: "low", issue: "Tips cannot be taken out", suggestion: "Add a withdraw instruction for the owner" },
  deploy: { balance: "10 SOL", cost: "0.9039 SOL", after: "9.0961 SOL" },
} as const;

/** The same tools, versions and commands as README.md. The test compares them. */
export const START = {
  tools: [
    { name: "Node.js", version: "22 or newer" },
    { name: "Rust", version: "1.89 or newer" },
    { name: "Solana CLI (Agave)", version: "4.1 or newer" },
    { name: "Anchor", version: "1.2.2" },
  ],
  commands: [
    "git clone https://github.com/Messibre/SolanaPilot.git",
    "cd SolanaPilot",
    "npm ci",
    "npm run package",
    "code --install-extension solanapilot-1.0.0.vsix",
  ],
} as const;
