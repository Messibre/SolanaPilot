import { NETWORK } from "@/lib/format";
import { siteUrl, START_URL, REPOSITORY_URL } from "@/lib/site";

// llms.txt (https://llmstxt.org): a short, plain guide for AI agents reading this site.
export const dynamic = "force-static";

export function GET(): Response {
  const base = siteUrl();
  const link = (path: string) => (base ? `${base.origin}${path}` : path);
  const body = `# SolanaPilot Registry

> SolanaPilot is an extension for VS Code. A person describes a Solana program, an AI writes it, and the extension
> builds, tests and deploys it to ${NETWORK}. This website explains that and lists the programs people registered.
> It never uses mainnet and no real money. AI makes mistakes: read the code before you trust it.

## Pages
- [Home](${link("/")}): what SolanaPilot does, one example run, and how to start.
- [Explorer](${link("/explorer")}): all registered programs. ?search= looks in names, descriptions and addresses, ?sort=name sorts by name, ?page= turns pages.
- Program: ${link("/program/{programId}")} shows one registered program.
- [Activity](${link("/activity")}): the last change of each registry entry.

## Data
- [Programs JSON](${link("/api/programs")}): the registry as JSON (${NETWORK}, read-only, cached ~30 s). Parameters: search, sort, authority, offset, pageSize.

## What to believe
- The network proves the address, the wallet that registered an entry, and the dates.
- Names, descriptions, versions and numbers are written by the person who registered the program. Nobody has checked them.
- Only the wallet that controls a program can register it. Entries from before this rule were not checked. A program page says whether the registering wallet also controls the program.

## Not for crawling
- /profile, /programs and /api/account are per-user and require sign-in.

## Project
- [How to install and start](${START_URL})
- [Source code](${REPOSITORY_URL})
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
