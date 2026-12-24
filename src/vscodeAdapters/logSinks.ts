import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import type { LogEvent, LogSink } from "../core/logger";
import { redact } from "../security/redact";

export interface OutputChannelLike {
  appendLine(value: string): void;
  show(preserveFocus?: boolean): void;
  dispose(): void;
}

export class OutputChannelSink implements LogSink {
  constructor(private readonly channel: OutputChannelLike) {}

  public emit(event: LogEvent): void {
    const dataStr = event.data ? ` ${JSON.stringify(redact(event.data))}` : "";
    const catStr = event.category ? ` [${event.category}]` : "";
    const line = `[${event.ts}] [${event.level.toUpperCase()}] [${event.component}:${event.phase}]${catStr} ${event.message}${dataStr}`;
    this.channel.appendLine(line);
  }

  public show(preserveFocus = true): void {
    this.channel.show(preserveFocus);
  }

  public dispose(): void {
    this.channel.dispose();
  }
}

export interface JsonlFileSinkOptions {
  storageDir: string;
  filename?: string;
  maxBytes?: number;
  maxRotatedFiles?: number;
}

export class JsonlFileSink implements LogSink {
  private readonly storageDir: string;
  private readonly filename: string;
  private readonly maxBytes: number;
  private readonly maxRotatedFiles: number;

  constructor(options: JsonlFileSinkOptions) {
    this.storageDir = options.storageDir;
    this.filename = options.filename ?? "solanapilot.log.jsonl";
    this.maxBytes = options.maxBytes ?? 512 * 1024;
    this.maxRotatedFiles = options.maxRotatedFiles ?? 3;
  }

  public getLogPath(): string {
    return path.join(this.storageDir, this.filename);
  }

  public emit(event: LogEvent): void {
    try {
      if (!fs.existsSync(this.storageDir)) {
        fs.mkdirSync(this.storageDir, { recursive: true });
      }

      // Defensive redaction ensures zero secrets land in logs
      const safeEvent = redact(event);
      const line = JSON.stringify(safeEvent) + "\n";
      const lineBytes = Buffer.byteLength(line, "utf8");
      const basePath = this.getLogPath();

      const currentSize = fs.existsSync(basePath)
        ? fs.statSync(basePath).size
        : 0;

      if (currentSize + lineBytes > this.maxBytes) {
        this.rotate(basePath);
      }

      fs.appendFileSync(basePath, line, "utf8");
    } catch {
      // Sinks must never throw or crash caller
    }
  }

  private rotate(basePath: string): void {
    try {
      // Rotate existing rotated files: .2 -> .3, .1 -> .2
      for (let i = this.maxRotatedFiles; i >= 1; i--) {
        const src = `${basePath}.${i}`;
        const dst = `${basePath}.${i + 1}`;
        if (fs.existsSync(src)) {
          if (i + 1 <= this.maxRotatedFiles) {
            fs.renameSync(src, dst);
          } else {
            fs.unlinkSync(src);
          }
        }
      }

      // Rotate active file: basePath -> basePath.1
      if (fs.existsSync(basePath)) {
        fs.renameSync(basePath, `${basePath}.1`);
      }
    } catch {
      // Rotation failures must not crash logging
    }
  }
}

/** Asks where to save the report of a run and writes it, with secrets removed. */
export async function exportRunReceipt(receipt: object, folder?: string): Promise<string | undefined> {
  const name = `solanapilot-report-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
  const uri = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(folder ? path.join(folder, name) : name),
    filters: { JSON: ["json"] },
    saveLabel: "Save report",
  });
  if (!uri) return undefined;
  fs.writeFileSync(uri.fsPath, `${JSON.stringify(redact(receipt), null, 2)}\n`, "utf8");
  return uri.fsPath;
}
