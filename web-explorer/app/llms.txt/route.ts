import { siteUrl } from "@/lib/site";

// llms.txt (https://llmstxt.org): a short, plain guide for AI agents reading this site.
export const dynamic = "force-static";

export function GET(): Response {
  const base = siteUrl();
  const link = (path: string) => (base ? new URL(path, base).toString() : path);
  const body = `# SolanaPilot Registry

> Public explorer for Solana programs registered on devnet from the SolanaPilot VS Code extension.
> Read-only for visitors; signing in (GitHub or a Solana wallet) only shows your own programs.

## Pages
- [Explorer](${link("/")}): all registered programs, searchable by name or program ID.
- [Activity](${link("/activity")}): recent registrations and updates.

## Data
- [Programs JSON](${link("/api/programs")}): the registry as JSON (devnet, read-only, cached ~30 s).

## Not for crawling
- /profile, /programs and /api/account are per-user and require sign-in.

## Project
- [Source code](https://github.com/Messibre/SolanaPilot)
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
