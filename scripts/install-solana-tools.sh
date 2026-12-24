#!/usr/bin/env bash
# Installs the Solana (Agave) and Anchor command line tools for CI into the folder $1.
# Downloads come from the projects' GitHub releases and must match the hashes below, so a changed
# download can never run next to a key. Keep the versions in sync with src/core/toolchain.ts.
# Anchor 1.x builds SBPF v3, the only version that devnet still accepts.
set -euo pipefail

AGAVE_VERSION=v4.1.2
AGAVE_SHA256=5991d027a686eb419a709a479178b33eb83501e8a2bfbf599a81a286bfcbf770
ANCHOR_VERSION=1.2.2
ANCHOR_SHA256=e2c35a973bcfe476f3a89b120e99820f917229faf33d3e71f6625bd94199e741

DIR="${1:?usage: install-solana-tools.sh <folder>}"
mkdir -p "$DIR/bin"

fetch() { # url sha256 file
  curl -sSfL --retry 3 "$1" -o "$3"
  echo "$2  $3" | sha256sum --check --strict --quiet
}

fetch "https://github.com/anza-xyz/agave/releases/download/${AGAVE_VERSION}/solana-release-x86_64-unknown-linux-gnu.tar.bz2" "$AGAVE_SHA256" "$DIR/agave.tar.bz2"
tar -xjf "$DIR/agave.tar.bz2" -C "$DIR"
rm "$DIR/agave.tar.bz2"
fetch "https://github.com/solana-foundation/anchor/releases/download/v${ANCHOR_VERSION}/anchor-${ANCHOR_VERSION}-x86_64-unknown-linux-gnu" "$ANCHOR_SHA256" "$DIR/bin/anchor"
chmod +x "$DIR/bin/anchor"

export PATH="$DIR/bin:$DIR/solana-release/bin:$PATH"
solana --version
anchor --version
if [ -n "${GITHUB_PATH:-}" ]; then
  echo "$DIR/bin" >> "$GITHUB_PATH"
  echo "$DIR/solana-release/bin" >> "$GITHUB_PATH"
fi
