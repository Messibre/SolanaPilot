/**
 * Types for running external tools (cargo, anchor, solana, node, npm).
 * Boundary constraint: Zero vscode imports allowed.
 */

export interface ProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface RunProcessOptions {
  cwd: string;
  /** Hard limit. The whole process tree is stopped when it is reached. */
  timeoutMs?: number;
  /** Aborting it stops the whole process tree. */
  signal?: AbortSignal;
  /** Receives output as it is produced, already redacted. */
  onOutput?: (chunk: string) => void;
  /** Extra variables. The parent environment is NOT inherited, see childEnv.ts. */
  env?: Record<string, string>;
}

/** Runs one known command. Rejects with a typed error when it is not allowed, not found, stopped or timed out. */
export type ProcessRunner = (
  file: string,
  args: string[],
  options: RunProcessOptions
) => Promise<ProcessResult>;
