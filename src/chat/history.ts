import type { LlmMessage } from "../ai/types";
import type { ChatMode } from "./protocol";

export interface ConversationEntry {
  role: "user" | "assistant";
  content: string;
  mode: ChatMode;
}

export const DEFAULT_MAX_HISTORY_MESSAGES = 10;

export class HistoryStore {
  private entries: ConversationEntry[] = [];
  private readonly maxEntriesProvider: () => number;

  constructor(maxEntries?: number | (() => number)) {
    if (typeof maxEntries === "function") {
      this.maxEntriesProvider = maxEntries;
    } else if (typeof maxEntries === "number" && maxEntries > 0) {
      this.maxEntriesProvider = () => maxEntries;
    } else {
      this.maxEntriesProvider = () => DEFAULT_MAX_HISTORY_MESSAGES;
    }
  }

  public push(entry: ConversationEntry): void {
    this.entries.push(entry);
    const limit = Math.max(1, this.maxEntriesProvider());
    if (this.entries.length > limit) {
      this.entries = this.entries.slice(-limit);
    }
  }

  public clear(): void {
    this.entries = [];
  }

  public getEntries(): readonly ConversationEntry[] {
    return this.entries;
  }

  /** The conversation so far as messages for the model, starting with a user message. */
  public toMessages(): LlmMessage[] {
    const recent = this.entries.slice(-Math.max(1, this.maxEntriesProvider()));
    const first = recent.findIndex((entry) => entry.role === "user");
    const messages: LlmMessage[] = [];
    for (const { role, content } of first === -1 ? [] : recent.slice(first)) {
      const last = messages.at(-1);
      // Some providers refuse two messages in a row from the same side.
      if (last?.role === role) last.content += `\n\n${content}`;
      else messages.push({ role, content });
    }
    return messages;
  }
}
