/**
 * Reads version numbers from tool output and checks the Anchor version.
 * Zero VS Code dependencies per Agent.md §6.
 */

import { ANCHOR_MIN_MAJOR, ANCHOR_VERSION } from "./toolchain";

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

export interface ParsedToolVersion {
  raw: string;
  version: string;
  semver: SemVer | null;
}

export interface AnchorVersionCheck {
  supported: boolean;
  version?: string;
  warning?: string;
}

/**
 * Parses a standard semver string (e.g. "1.18.26", "0.31.0-alpha.1").
 */
export function parseSemver(versionStr: string): SemVer | null {
  if (!versionStr) {
    return null;
  }
  const match = versionStr.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
  };
}

/**
 * Extracts and parses semver from CLI version output strings.
 * Examples:
 *   "solana-cli 1.18.26 (src:00000000; feat:123456789, client:Agave)"
 *   "anchor-cli 0.31.0"
 */
export function parseToolVersion(rawOutput: string): ParsedToolVersion | null {
  if (!rawOutput) {
    return null;
  }
  const match = rawOutput.match(/(?:solana-cli|anchor-cli|solana|anchor)?\s*(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?)/i);
  if (!match) {
    return null;
  }
  const version = match[1];
  const semver = parseSemver(version);
  return {
    raw: rawOutput,
    version,
    semver,
  };
}

/**
 * Checks whether an Anchor CLI version meets the minimum (Anchor 1.x). Older Anchor builds SBPF v0
 * programs, which devnet no longer accepts for deployment (see ./toolchain).
 */
export function checkAnchorVersion(rawOutput: string): AnchorVersionCheck {
  const parsed = parseToolVersion(rawOutput);
  if (!parsed || !parsed.semver) {
    return {
      supported: false,
      warning: `Unable to detect Anchor version. ${ANCHOR_REQUIREMENT}`,
    };
  }

  if (parsed.semver.major >= ANCHOR_MIN_MAJOR) {
    return {
      supported: true,
      version: parsed.version,
    };
  }

  return {
    supported: false,
    version: parsed.version,
    warning: `Anchor >= ${ANCHOR_MIN_MAJOR}.0 is required (detected ${parsed.version}): older Anchor builds SBPF v0 programs, which devnet no longer accepts. Install Anchor ${ANCHOR_VERSION} with avm.`,
  };
}

const ANCHOR_REQUIREMENT = `SolanaPilot requires Anchor >= ${ANCHOR_MIN_MAJOR}.0 (recommended ${ANCHOR_VERSION}).`;
