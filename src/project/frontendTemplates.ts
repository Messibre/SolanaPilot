/**
 * The fixed part of a generated web app: build setup, wallet connection and network. The AI only
 * writes App.tsx, its components and the styles.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { ANCHOR_TS_PACKAGE, ANCHOR_VERSION } from "../core/toolchain";
import type { Cluster } from "../deploy/types";
import type { FileToWrite } from "../security/safeWrite";

const PACKAGE_JSON = {
  name: "app",
  version: "0.1.0",
  private: true,
  type: "module",
  scripts: { dev: "vite --host 127.0.0.1", build: "tsc --noEmit && vite build", preview: "vite preview --host 127.0.0.1" },
  dependencies: {
    [ANCHOR_TS_PACKAGE]: ANCHOR_VERSION,
    "@solana/wallet-adapter-react": "0.15.40",
    "@solana/wallet-adapter-react-ui": "0.9.40",
    "@solana/web3.js": "1.99.0",
    buffer: "6.0.3",
    react: "19.3.1",
    "react-dom": "19.3.1",
  },
  devDependencies: {
    "@types/react": "19.3.4",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "5.2.0",
    typescript: "5.9.3",
    vite: "7.3.8",
  },
};

const VITE_CONFIG = `import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The Solana packages expect these two names from Node.
  define: { global: "globalThis", "process.env": {} },
  resolve: { alias: { buffer: "buffer/" } },
});
`;

const TSCONFIG = {
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    lib: ["ES2022", "DOM", "DOM.Iterable"],
    jsx: "react-jsx",
    strict: true,
    noEmit: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    types: ["vite/client"],
  },
  include: ["src"],
};

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Solana app</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

const POLYFILLS = `import { Buffer } from "buffer";

// The Solana packages use Node's Buffer, which browsers do not have.
(globalThis as { Buffer?: typeof Buffer }).Buffer ??= Buffer;
`;

const MAIN = `import "./polyfills";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { RPC_URL } from "./config";

// An empty list: wallets such as Phantom and Solflare announce themselves.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={[]}>
        <WalletModalProvider>
          <App />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  </StrictMode>,
);
`;

const PROGRAM = `import { AnchorProvider, Program, type Idl } from "${ANCHOR_TS_PACKAGE}";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { useMemo } from "react";
import idl from "./idl.json";

/** The program, ready to call. undefined until a wallet is connected. */
export function useProgram(): Program | undefined {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  return useMemo(
    () => (wallet ? new Program(idl as Idl, new AnchorProvider(connection, wallet, { commitment: "confirmed" })) : undefined),
    [connection, wallet],
  );
}
`;

/** Files the AI cannot replace, relative to app/. */
export const FRONTEND_FIXED_FILES = [
  "package.json", "vite.config.ts", "tsconfig.json", "index.html",
  "src/polyfills.ts", "src/main.tsx", "src/program.ts", "src/config.ts", "src/idl.json",
] as const;

/** The network the web app talks to. */
export interface AppNetwork {
  cluster: Cluster;
  rpcUrl: string;
}

export function frontendFixedFiles(idl: string, { cluster, rpcUrl }: AppNetwork): FileToWrite[] {
  const content: Record<(typeof FRONTEND_FIXED_FILES)[number], string> = {
    "package.json": `${JSON.stringify(PACKAGE_JSON, null, 2)}\n`,
    "vite.config.ts": VITE_CONFIG,
    "tsconfig.json": `${JSON.stringify(TSCONFIG, null, 2)}\n`,
    "index.html": INDEX_HTML,
    "src/polyfills.ts": POLYFILLS,
    "src/main.tsx": MAIN,
    "src/program.ts": PROGRAM,
    "src/config.ts": `/** ${cluster === "devnet" ? "Solana devnet, the test network" : "The validator on your computer"}. Your wallet must use the same network. */\nexport const CLUSTER = "${cluster}";\nexport const RPC_URL = ${JSON.stringify(rpcUrl)};\n`,
    "src/idl.json": idl,
  };
  return FRONTEND_FIXED_FILES.map((file) => ({ path: `app/${file}`, content: content[file] }));
}
