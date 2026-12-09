import type { WorkspaceFile } from "../fileWriter";

export type ChatMode = "ask" | "agent";

export interface ConversationEntry {
  role: "user" | "assistant";
  content: string;
  mode: ChatMode;
}

export interface WorkspaceUpdateResponse {
  summary?: string;
  files?: WorkspaceFile[];
}

export interface PendingWorkspacePreview {
  previewId: string;
  workspaceRoot: string;
  files: WorkspaceFile[];
  resolve: (confirmed: boolean) => void;
}

