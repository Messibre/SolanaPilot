import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthNotice } from "@/components/auth/auth-notice";
import { ExamplePath } from "@/components/home/example-path";
import { GoodToKnow } from "@/components/home/good-to-know";
import { LatestPrograms } from "@/components/home/latest-programs";
import { Start } from "@/components/home/start";
import { Late } from "@/components/late";
import { SearchForm } from "@/components/registry/search-form";
import { JsonLd } from "@/components/site/json-ld";
import { buttonClass } from "@/components/ui/button";
import { NETWORK } from "@/lib/format";
import { explorerHref, parseExplorerView } from "@/lib/registry/explorer-url";
import { loadRegistry } from "@/lib/registry/load";
import { pageMetadata, siteUrl } from "@/lib/site";
import { homeJsonLd } from "@/lib/site/json-ld";

const HOME = pageMetadata({
  title: `SolanaPilot: from an idea to a Solana program on ${NETWORK}`,
  description: `Describe a Solana program in your own words. The VS Code extension SolanaPilot writes, builds and tests it with an AI and puts it on ${NETWORK}. You approve every step.`,
  path: "/",
});

export const metadata: Metadata = { ...HOME, title: { absolute: String(HOME.title) } };

function Hero() {
  return (
    <div className="pb-16 pt-12 md:pb-20 md:pt-20">
      <h1 className="max-w-[18ch] text-2xl tracking-tight sm:max-w-[22ch]">Describe a Solana program. Get it running on {NETWORK}.</h1>
      <p className="mt-6 max-w-[58ch] text-base text-text-muted md:text-lg">
        SolanaPilot is an extension for VS Code. An AI writes the program, your computer builds and tests it, and you put it on {NETWORK},
        Solana&apos;s free test network. You see and approve every step.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <a href="#start" className={buttonClass("main")}>
          How to start
        </a>
        <Link href="/explorer" className={buttonClass()}>
          See what people built
        </Link>
      </div>
    </div>
  );
}

function Example() {
  return (
    <section aria-labelledby="example-title">
      <div className="mb-12 md:mb-16">
        <h2 id="example-title" className="text-xl">
          One example, step by step
        </h2>
        <p className="mt-3 max-w-[68ch] text-text-muted">
          This run is one of our own tests. The build, its error, the tests and the deploy are real. The answers of the AI were prepared, and
          it ran on a local test network. The program is not in the registry.
        </p>
      </div>
      <ExamplePath>
        <h3 className="text-lg">Now you: find a program</h3>
        <p className="mb-4 mt-1 max-w-[60ch] text-text-muted">This searches the real registry on {NETWORK}. No examples in there.</p>
        <div className="max-w-2xl">
          <SearchForm />
        </div>
        <h4 className="mt-10 font-semibold">Newest programs</h4>
        <Late work={loadRegistry()} placeholder={<p className="mt-2 text-text-muted">Reading the registry from the network…</p>} waitMs={300}>
          {(registry) => <LatestPrograms registry={registry} />}
        </Late>
      </ExamplePath>
    </section>
  );
}

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // The explorer was the home page before. A link with a search still finds it.
  if (params.search !== undefined) redirect(explorerHref(parseExplorerView(params)));
  const site = siteUrl();
  return (
    <div className="wrap">
      {site && <JsonLd data={homeJsonLd(site)} />}
      <AuthNotice params={params} />
      <Hero />
      <div className="space-y-20 md:space-y-28">
        <Example />
        <Start />
        <GoodToKnow />
      </div>
    </div>
  );
}
