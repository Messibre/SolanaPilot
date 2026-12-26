import { displayName, type ProgramRecord } from "@/lib/registry";
import { programHref } from "@/lib/registry/explorer-url";
import { REPOSITORY_URL } from "./index";

type JsonLd = Record<string, unknown>;

/**
 * Text for a <script type="application/ld+json">. Names and descriptions are written by strangers, so
 * everything that could end the script or start a tag is escaped. It is still the same JSON.
 */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify({ "@context": "https://schema.org", ...data }).replace(
    /[<>&\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export function homeJsonLd(site: URL): JsonLd {
  const url = new URL("/", site).toString();
  return {
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${url}#website`,
        url,
        name: "SolanaPilot",
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${new URL("/explorer", site)}?search={search_term_string}` },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "SoftwareSourceCode",
        name: "SolanaPilot",
        description: "An extension for VS Code that writes, builds, tests and deploys Solana programs to devnet with an AI.",
        codeRepository: REPOSITORY_URL,
        license: "https://opensource.org/license/mit",
        programmingLanguage: ["TypeScript", "Rust"],
      },
    ],
  };
}

/** States only what is known: there is a page about an entry, with this name and address. The description is marked as a quote. */
export function programJsonLd(site: URL, program: ProgramRecord, network: string): JsonLd {
  const url = new URL(programHref(program.programId), site).toString();
  const name = displayName(program);
  return {
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name,
        datePublished: program.registeredAt,
        dateModified: program.lastDeployed,
        mainEntity: {
          "@type": "Thing",
          name,
          identifier: program.programId,
          description: `Entry in the SolanaPilot registry on Solana ${network}. The person who registered it wrote: “${program.description}”`,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Explorer", item: new URL("/explorer", site).toString() },
          { "@type": "ListItem", position: 2, name, item: url },
        ],
      },
    ],
  };
}
