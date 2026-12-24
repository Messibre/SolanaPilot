/**
 * The Solana/Anchor toolchain SolanaPilot generates for and checks against. One source of truth for
 * prompts, prerequisite checks and docs.
 *
 * Why Anchor 1.x: devnet activated `disable_sbpf_v0_v1_v2_deployment` (slot 528768000), so it only
 * accepts SBPF v3 programs. Anchor 0.x builds SBPF v0; Anchor 1.x builds v3 by default.
 */
export const ANCHOR_VERSION = "1.2.2";
export const ANCHOR_MIN_MAJOR = 1;
export const ANCHOR_TS_PACKAGE = "@anchor-lang/core";
/** Agave (Solana CLI) release Anchor 1.2.x is tested with. */
export const SOLANA_CLI_VERSION = "4.1.2";

/** The oldest versions that are accepted. The README lists the same ones. Anchor 1.2.2 itself asks for Rust 1.89. */
export const MIN_RUST = "1.89";
export const MIN_SOLANA_CLI = "4.1";
export const MIN_NODE = "22";

/** Rules every generated Anchor workspace must follow. Embedded in generation and fix prompts. */
export const ANCHOR_TOOLCHAIN_RULES = `TOOLCHAIN (Anchor ${ANCHOR_VERSION}, SBPF v3 — devnet rejects older builds):
- Cargo.toml: anchor-lang = "${ANCHOR_VERSION}" (and anchor-spl = "${ANCHOR_VERSION}" only if SPL is used). Do NOT add a solana-program dependency.
- Anchor.toml: [toolchain] anchor_version = "${ANCHOR_VERSION}". Never add a [registry] section (removed in Anchor 1.x).
- Rust: use anchor_lang::prelude::*; sysvar IDs via the SysvarId trait (Clock::id(), Rent::id()), not anchor_lang::solana_program::sysvar::clock::ID.
- Duplicate mutable accounts are rejected unless marked with the dup constraint. Prefer typed accounts over AccountInfo in #[derive(Accounts)].
- TypeScript client and tests: import * as anchor from "${ANCHOR_TS_PACKAGE}" (the package formerly named @coral-xyz/anchor).`;
