import { ArrowUpRight, ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddressPlate, ShortAddress } from "@/components/address";
import { Late } from "@/components/late";
import { StaleNotice } from "@/components/notice";
import { NetworkFacts, PersonClaims, VerdictNote } from "@/components/program/facts";
import { NoRegistry } from "@/components/registry/message";
import { JsonLd } from "@/components/site/json-ld";
import { getSolanaExplorerUrl, NETWORK, shortAddress } from "@/lib/format";
import { readProgramState } from "@/lib/program-state";
import { displayName, type ProgramRecord } from "@/lib/registry";
import { programHref } from "@/lib/registry/explorer-url";
import type { StateReading } from "@/lib/registry/facts";
import { findProgram } from "@/lib/registry/find-program";
import { pageMetadata, siteUrl } from "@/lib/site";
import { programJsonLd } from "@/lib/site/json-ld";

type Props = { params: Promise<{ programId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { programId } = await params;
  const found = await findProgram(programId);
  if (found.kind === "not_found") return { title: "Program not found" };
  if (found.kind === "unreadable") return { title: `Program ${shortAddress(programId)}` };
  const { program } = found;
  return pageMetadata(
    {
      title: `${displayName(program)}, a program on Solana ${NETWORK}`,
      description: `Program ${shortAddress(programId)}, registered by ${shortAddress(program.creator)}. They say: “${program.description}”`,
      path: programHref(programId),
    },
    { hasOwnImage: true },
  );
}

function BackLink() {
  return (
    <p className="pt-6 md:pt-10">
      <Link href="/explorer" className="inline-flex min-h-11 items-center gap-1 text-sm text-accent-text hover:underline md:min-h-6">
        <ChevronLeft className="-ml-1 size-4" aria-hidden="true" />
        All programs
      </Link>
    </p>
  );
}

function Title({ program }: { program: ProgramRecord }) {
  return (
    <div className="pb-8 pt-4 md:pt-6">
      <h1 className="text-xl tracking-tight md:text-2xl">{displayName(program)}</h1>
      <p className="mt-4 max-w-[62ch] text-base md:text-lg">{program.description ? `“${program.description}”` : "No description."}</p>
      <p className="mt-2 text-sm text-text-muted">
        Registered by <ShortAddress address={program.creator} />, in their own words.
      </p>
    </div>
  );
}

function Facts({ program, reading }: { program: ProgramRecord; reading: StateReading }) {
  return (
    <>
      <VerdictNote reading={reading} registeredBy={program.creator} />
      <div className="mt-12 grid items-start gap-12 lg:grid-cols-2 lg:gap-16">
        <NetworkFacts program={program} reading={reading} />
        <PersonClaims program={program} />
      </div>
    </>
  );
}

export default async function ProgramPage({ params }: Props) {
  const { programId } = await params;
  const found = await findProgram(programId);
  if (found.kind === "not_found") notFound();
  if (found.kind === "unreadable") {
    return (
      <div className="wrap">
        <BackLink />
        <h1 className="pb-8 pt-4 text-xl">Program {shortAddress(programId)}</h1>
        <NoRegistry code={found.code} retryHref={programHref(programId)} />
      </div>
    );
  }
  const { program } = found;
  const site = siteUrl();
  // When the registry is old, the network just did not answer. Asking it again would only take time.
  const reading: Promise<StateReading> = found.isStale ? Promise.resolve({ state: { kind: "unknown" } }) : readProgramState(program.programId);
  return (
    <div className="wrap">
      {site && <JsonLd data={programJsonLd(site, program, NETWORK)} />}
      <BackLink />
      {found.isStale && (
        <div className="mt-4">
          <StaleNotice readAt={found.readAt} />
        </div>
      )}
      <Title program={program} />
      <AddressPlate address={program.programId} label="program ID" />
      <p className="mb-12 mt-3 text-sm">
        <a href={getSolanaExplorerUrl(program.programId)} className="link inline-flex min-h-11 items-center gap-1 md:min-h-6">
          Open in Solana Explorer
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </a>
      </p>
      <Late work={reading} placeholder={<p role="status" className="text-text-muted">Asking the network about this program…</p>}>
        {(value) => <Facts program={program} reading={value} />}
      </Late>
    </div>
  );
}
