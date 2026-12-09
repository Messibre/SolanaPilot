import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import type { PendingWorkspacePreview, WorkspaceUpdateResponse } from "../types";
import type { WebviewOutgoingMessage } from "../protocol";

/**
 * Shows generated files in the webview and waits for the user's write/cancel choice. It never
 * writes: the agent pipeline's WRITE stage writes the approved files (path-guarded).
 */
export class PreviewManager {
  private pending: PendingWorkspacePreview | undefined;

  /** Cancels a preview that is waiting for the user's choice (used by "Cancel run"). */
  public cancelPending(): boolean {
    const pending = this.pending;
    if (!pending) return false;
    this.pending = undefined;
    pending.resolve(false);
    return true;
  }

  /** Shows the files and resolves true when the user chooses "write", false on cancel. */
  public async requestWorkspacePreview(
    workspaceRoot: string,
    parsed: WorkspaceUpdateResponse,
    createNonce: () => string,
    sendMessage: (msg: WebviewOutgoingMessage) => void,
  ): Promise<boolean> {
    if (this.pending) {
      this.pending.resolve(false);
    }

    const previewId = createNonce();
    const files = parsed.files ?? [];

    sendMessage({
      type: "workspacePreview",
      previewId,
      mode: "agent",
      text:
        parsed.summary ||
        `Agent prepared ${files.length} file change(s). Review them below and choose whether to write them.`,
      files,
    });

    return new Promise<boolean>((resolve) => {
      this.pending = {
        previewId,
        workspaceRoot,
        files,
        resolve,
      };
    });
  }

  public handleChoice(previewId: string, choice: "write" | "cancel"): void {
    const pending = this.pending;
    if (!pending || pending.previewId !== previewId) {
      return;
    }
    this.pending = undefined;
    pending.resolve(choice === "write");
  }

  public async handleDiff(previewId: string): Promise<void> {
    const pending = this.pending;
    if (!pending || pending.previewId !== previewId) {
      return;
    }

    const previewDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "solanapilot-preview-"),
    );
    const maxPreviewFiles = Math.min(pending.files.length, 5);

    try {
      for (let index = 0; index < maxPreviewFiles; index++) {
        const file = pending.files[index];
        const originalPath = path.resolve(
          pending.workspaceRoot,
          path.normalize(file.path),
        );
        const originalContent = fs.existsSync(originalPath)
          ? fs.readFileSync(originalPath, "utf8")
          : "";

        const safePreviewName = file.path.replace(/[\\/:*?"<>|]/g, "_");
        const originalPreviewPath = path.join(
          previewDir,
          `${index}-original-${safePreviewName}`,
        );
        const updatedPreviewPath = path.join(
          previewDir,
          `${index}-updated-${safePreviewName}`,
        );

        fs.writeFileSync(originalPreviewPath, originalContent, "utf8");
        fs.writeFileSync(updatedPreviewPath, file.content, "utf8");

        await vscode.commands.executeCommand(
          "vscode.diff",
          vscode.Uri.file(originalPreviewPath),
          vscode.Uri.file(updatedPreviewPath),
          `SolanaPilot preview: ${file.path}`,
        );
      }

      if (pending.files.length > maxPreviewFiles) {
        void vscode.window.showInformationMessage(
          `Previewed the first ${maxPreviewFiles} file(s). ${pending.files.length - maxPreviewFiles} additional file(s) are ready to write.`,
        );
      }
    } finally {
      setTimeout(() => {
        try {
          fs.rmSync(previewDir, { recursive: true, force: true });
        } catch {
          // Ignore preview cleanup failures.
        }
      }, 10_000);
    }
  }
}

