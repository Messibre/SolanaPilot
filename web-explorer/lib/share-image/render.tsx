import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { ReactElement, ReactNode } from "react";
import { addressGroups } from "@/lib/format";
import { MARK_NEEDLE } from "@/lib/site/mark";

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

/** The dark theme of styles/tokens.css. The renderer does not know CSS variables. */
const COLOR = { bg: "#121214", surface: "#1A1A1E", border: "#2E2E35", text: "#ECECEF", muted: "#9A9AA5", line: "#74747F" };

const font = (file: string) => readFile(path.join(process.cwd(), "assets/fonts", file));

let fonts: Promise<[Buffer, Buffer, Buffer]> | undefined;

/**
 * Text that the committed fonts can draw. For any other character the renderer would ask Google Fonts or
 * an emoji server, so a name with one is not drawn at all: a name with holes would be a wrong name.
 */
export function drawableText(text: string): string | undefined {
  const normal = text.normalize("NFC");
  return /^[\x20-\x7e\u00a1-\u00a8\u00aa-\u00ac\u00af-\u00ff]+$/.test(normal) ? normal : undefined;
}

function Mark() {
  return (
    <svg width="56" height="56" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="8.75" fill="none" stroke={COLOR.text} strokeWidth="1.5" />
      <path fill={COLOR.text} fillRule="evenodd" d={MARK_NEEDLE} />
    </svg>
  );
}

/** The address plate. Groups of four, in one row. */
export function Plate({ address }: { address: string }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        width: "100%",
        padding: "28px 32px",
        border: `2px solid ${COLOR.border}`,
        borderRadius: 12,
        background: COLOR.surface,
        fontFamily: "JetBrains Mono",
        fontSize: 32,
      }}
    >
      {addressGroups(address).map((group, i) => (
        <div key={i}>{group}</div>
      ))}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        background: COLOR.bg,
        color: COLOR.text,
        fontFamily: "Inter",
        fontSize: 30,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontWeight: 600 }}>
        <Mark />
        SolanaPilot
      </div>
      {children}
    </div>
  );
}

export async function renderShareImage(content: ReactElement, headers?: Record<string, string>): Promise<ImageResponse> {
  fonts ??= Promise.all([font("inter-latin-400-normal.woff"), font("inter-latin-600-normal.woff"), font("jetbrains-mono-latin-400-normal.woff")]);
  const [regular, bold, mono] = await fonts;
  return new ImageResponse(<Frame>{content}</Frame>, {
    ...SHARE_IMAGE_SIZE,
    fonts: [
      { name: "Inter", data: regular, weight: 400, style: "normal" },
      { name: "Inter", data: bold, weight: 600, style: "normal" },
      { name: "JetBrains Mono", data: mono, weight: 400, style: "normal" },
    ],
    ...(headers ? { headers } : {}),
  });
}

const STEPS = ["Idea", "Files", "Build", "Tests", "Review", "Deploy", "Address"];

/** The site: the idea at one end of the path, an address at the other. */
export function SiteCard({ network }: { network: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 56 }}>
      <div style={{ fontSize: 76, fontWeight: 600, lineHeight: 1.1, letterSpacing: -2, maxWidth: 1000 }}>{`From an idea to a Solana program on ${network}`}</div>
      <div style={{ display: "flex" }}>
        {STEPS.map((step, i) => (
          <div key={step} style={{ display: "flex", flexDirection: "column", gap: 18, ...(i < STEPS.length - 1 ? { flexGrow: 1 } : {}) }}>
            <div style={{ display: "flex", alignItems: "center" }}>
              <div style={{ width: 24, height: 24, borderRadius: 12, background: COLOR.text }} />
              {i < STEPS.length - 1 && <div style={{ flexGrow: 1, height: 2, margin: "0 10px", background: COLOR.line }} />}
            </div>
            {step}
          </div>
        ))}
      </div>
      <div style={{ color: COLOR.muted }}>An extension for VS Code. You see and approve every step.</div>
    </div>
  );
}

/** One program. The name is a claim, so the wallet that made it stands next to it. */
export function ProgramCard({ name, programId, registeredBy, network }: { name: string; programId: string; registeredBy: string; network: string }) {
  const title = drawableText(name);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 44 }}>
      <div style={{ fontSize: title && title.length > 24 ? 56 : 76, fontWeight: 600, lineHeight: 1.1, letterSpacing: -2, wordBreak: "break-word" }}>
        {title ?? `A program on Solana ${network}`}
      </div>
      <Plate address={programId} />
      <div style={{ display: "flex", justifyContent: "space-between", color: COLOR.muted }}>
        <div>{`Registered by ${registeredBy}`}</div>
        <div>{`On Solana ${network}`}</div>
      </div>
    </div>
  );
}
