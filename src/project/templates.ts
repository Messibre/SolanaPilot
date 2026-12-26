/**
 * The project files that can run code or choose a network. They come from here, never from the AI:
 * the model writes only Rust sources, tests and the web app's own source.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { ANCHOR_TS_PACKAGE, ANCHOR_VERSION } from "../core/toolchain";

export const CARGO_WORKSPACE = `[workspace]
members = ["programs/*"]
resolver = "2"

[profile.release]
overflow-checks = true
lto = "fat"
codegen-units = 1

[profile.release.build-override]
opt-level = 3
incremental = false
codegen-units = 1
`;

/** JSON strings are valid TOML strings. */
const quote = (text: string): string => JSON.stringify(text);

export function programCargoToml(name: string, description: string, usesSpl: boolean): string {
  const spl = usesSpl ? `\nanchor-spl = "${ANCHOR_VERSION}"` : "";
  const splIdl = usesSpl ? `, "anchor-spl/idl-build"` : "";
  return `[package]
name = ${quote(name)}
version = "0.1.0"
description = ${quote(description)}
edition = "2021"

[lib]
crate-type = ["cdylib", "lib"]
name = ${quote(name)}

[features]
default = []
cpi = ["no-entrypoint"]
no-entrypoint = []
no-idl = []
no-log-ix-name = []
idl-build = ["anchor-lang/idl-build"${splIdl}]
anchor-debug = []
custom-heap = []
custom-panic = []

[dependencies]
anchor-lang = { version = "${ANCHOR_VERSION}", features = ["init-if-needed"] }${spl}

[lints.rust]
unexpected_cfgs = { level = "warn", check-cfg = ['cfg(target_os, values("solana"))'] }
`;
}

export function anchorToml(name: string, programId: string): string {
  return `[toolchain]
anchor_version = "${ANCHOR_VERSION}"

[features]
resolution = true
skip-lint = false

[programs.localnet]
${name} = ${quote(programId)}

[programs.devnet]
${name} = ${quote(programId)}

[provider]
cluster = "localnet"
wallet = "~/.config/solana/id.json"
`;
}

/** What the generated tests need. chai 4 and mocha 11 are the last versions ts-mocha can load. */
export const TEST_DEPENDENCIES: Readonly<Record<string, string>> = {
  [ANCHOR_TS_PACKAGE]: `^${ANCHOR_VERSION}`,
  "@types/chai": "^4.3.20",
  "@types/mocha": "^10.0.10",
  "@types/node": "^22.0.0",
  chai: "^4.5.0",
  mocha: "^11.0.0",
  "ts-mocha": "^11.1.0",
  "ts-node": "^10.9.2",
  "tsconfig-paths": "^4.2.0",
  typescript: "~5.9.0",
};

export function packageJson(name: string): string {
  const pkg = { name: name.replace(/_/g, "-"), version: "0.1.0", private: true, devDependencies: TEST_DEPENDENCIES };
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

export const TSCONFIG = `${JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "CommonJS",
      moduleResolution: "Node",
      lib: ["ES2022"],
      types: ["mocha", "chai", "node"],
      esModuleInterop: true,
      resolveJsonModule: true,
      skipLibCheck: true,
    },
    include: ["tests/**/*.ts"],
  },
  null,
  2,
)}\n`;

export const GITIGNORE = `target
node_modules
test-ledger
.anchor
.env
.env.*
!.env.example
*-keypair.json
`;
