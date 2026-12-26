/**
 * Types for deploying to devnet or a local validator.
 * Boundary constraint: Zero vscode imports allowed.
 */

export type Cluster = "devnet" | "localnet";

/** Where and as whom SolanaPilot sends transactions. Decided once per run and passed to every command. */
export interface DeployTarget {
  readonly cluster: Cluster;
  readonly rpcUrl: string;
  /** Path of the wallet file, or a hardware wallet URL such as usb://ledger. */
  readonly walletPath: string;
  readonly walletAddress: string;
}

/** The user's choice from the settings. */
export interface DeploySettings {
  cluster: Cluster;
  /** Empty = the default address of the cluster. */
  rpcUrl: string;
  /** Empty = the wallet the Solana CLI uses. */
  walletPath: string;
}

/** The few network calls deploying needs. Implemented by chain.ts, scripted in tests. */
export interface Chain {
  genesisHash(): Promise<string>;
  balanceLamports(address: string): Promise<number>;
  rentLamports(bytes: number): Promise<number>;
  /** Upgrade authority of a deployed program; undefined when nothing is deployed at the address. */
  programState(programId: string): Promise<ProgramState | undefined>;
}

export interface ProgramState {
  /** null = immutable: nobody can upgrade it. */
  upgradeAuthority: string | null;
}

/** What the user sees before a deploy. */
export interface DeployEstimate {
  target: DeployTarget;
  programName: string;
  programId: string;
  isUpgrade: boolean;
  balanceLamports: number;
  /** Rent for the program's storage plus transaction fees. An upgrade keeps the existing storage. */
  costLamports: number;
  /** Balance needed while the upload runs. For an upgrade part of it comes back. */
  neededLamports: number;
}

export interface DeployReceipt {
  programId: string;
  signature?: string;
}
