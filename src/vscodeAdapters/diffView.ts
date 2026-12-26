/** Shows a proposed change in VS Code's own diff editor. The file on disk is not touched. */

import * as vscode from "vscode";
import type { FileChange } from "../project/project";

const SCHEME = "solanapilot-preview";
const MAX_DOCUMENTS = 200;
const documents = new Map<string, string>();

export function registerDiffView(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
      provideTextDocumentContent: (uri) => documents.get(uri.toString()) ?? "",
    }),
  );
}

function virtualFile(id: string, side: "before" | "after", file: FileChange): vscode.Uri {
  const uri = vscode.Uri.from({ scheme: SCHEME, authority: side, path: `/${file.path}`, query: id });
  documents.set(uri.toString(), (side === "before" ? file.before : file.after) ?? "");
  for (const key of documents.keys()) {
    if (documents.size <= MAX_DOCUMENTS) break;
    documents.delete(key);
  }
  return uri;
}

export async function showDiff(id: string, file: FileChange): Promise<void> {
  const title = `${file.path} (${file.before === undefined ? "new file" : "proposed change"})`;
  await vscode.commands.executeCommand("vscode.diff", virtualFile(id, "before", file), virtualFile(id, "after", file), title, {
    preview: true,
    viewColumn: vscode.ViewColumn.One,
  });
}
