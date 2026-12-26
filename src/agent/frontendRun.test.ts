import * as fs from "node:fs";
import * as path from "node:path";
import { expect, it } from "vitest";
import { ScriptedClient, tempFolder, writeProject } from "../test-support/fakeRun";
import { createFrontend } from "./frontendRun";

it("does not overwrite a file that changed while the user looked at the preview", async () => {
  const root = tempFolder();
  const page = "app/src/App.tsx";
  writeProject(root, {
    "programs/my_vault/Cargo.toml": "[package]\nname = \"my_vault\"\n",
    "programs/my_vault/src/lib.rs": "// program",
    "target/idl/my_vault.json": JSON.stringify({ address: "x", instructions: [] }),
    [page]: "// first",
  });
  const client = new ScriptedClient({ frontend: { files: [{ path: page, content: "// from the AI" }], needsHumanReview: false } });
  const run = createFrontend({
    root, client, prompt: "web app", network: { cluster: "devnet", rpcUrl: "https://api.devnet.solana.com" }, budgets: { maxSteps: 5, maxTokens: 100_000, maxWallClockSec: 60 },
    host: {
      emit: () => undefined,
      approve: async () => {
        fs.writeFileSync(path.join(root, page), "// edited by the user");
        return true;
      },
    },
  });
  await expect(run).rejects.toThrow(/changed while you were looking/);
  expect(fs.readFileSync(path.join(root, page), "utf8")).toBe("// edited by the user");
});
