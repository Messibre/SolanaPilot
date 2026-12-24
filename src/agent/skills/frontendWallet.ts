/**
 * Frontend Wallet & UI skill for SolanaPilot.
 * Strictly adheres to Agent.md §10.
 * Boundary constraint: Zero vscode imports allowed.
 */

import type { Skill } from "./types";
import { ANCHOR_TS_PACKAGE, ANCHOR_VERSION } from "../../core/toolchain";

export const FRONTEND_PROMPT = `Write the React part of a web app for an Anchor program.

SolanaPilot already created everything around it, so do not send these files:
- app/package.json (React 18, TypeScript, Vite, ${ANCHOR_TS_PACKAGE} ${ANCHOR_VERSION}, @solana/web3.js, @solana/wallet-adapter-react, @solana/wallet-adapter-react-ui). No other packages are installed.
- app/src/main.tsx: renders <App /> inside the wallet and connection providers.
- app/src/program.ts: exports useProgram(), which returns the Anchor Program, or undefined until a wallet is connected.
- app/src/config.ts: exports CLUSTER and RPC_URL.
- app/src/idl.json: the program's IDL.

Your files:
- app/src/App.tsx with a default export. More components and one CSS file in app/src are fine.
- Show the wallet button (WalletMultiButton from @solana/wallet-adapter-react-ui) and which network is used.
- One clear form or button for each instruction, with its result or its error in simple words.
- Labels for all inputs, visible keyboard focus, and a layout that works on a phone.
- Never ask for a private key or seed phrase, never use dangerouslySetInnerHTML, and load nothing from other websites.
`;

export const frontendWalletSkill: Skill = {
  id: "frontend-wallet",
  name: "Frontend Wallet & UI Integration",
  description: "Vite + React 18 + Solana Wallet Adapter integration, instruction forms, devnet status badge, and IDL client decoding.",
  triggerKeywords: ["frontend", "wallet", "wallet-adapter", "react", "phantom", "ui", "vite"],
  relevantStages: ["PLAN", "GENERATE"],
  workflow: `1. Setup WalletContext with ConnectionProvider and WalletProvider (autoConnect = false)
2. Wrap app with WalletModalProvider and render WalletMultiButton
3. Instantiate Anchor Program client from IDL and connected wallet provider
4. Render interactive forms for IDL instructions with transaction status alerts`,
  expectedOutputSchema: "Complete Vite + React 18 frontend files with Anchor client hooks and transaction feedback.",
  failureRules: [
    "Never force autoConnect=true without user consent",
    "Never use dangerouslySetInnerHTML without sanitization",
    "Never expose private keys or mainnet RPC endpoints in client code",
  ],
  securityBoundary: [
    "Default RPC must target Solana devnet or localhost",
    "All client transaction requests must be explicitly signed by the connected wallet",
  ],
  content: `### Frontend Wallet Adapter Architecture
- Use @solana/wallet-adapter-react and ${ANCHOR_TS_PACKAGE}.
- Wrap application with ConnectionProvider, WalletProvider, and WalletModalProvider.
- Derive instruction accounts and submit transactions via program.methods.myInstruction(...).accounts(...).rpc().`,
};

