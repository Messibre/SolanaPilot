import Link from "next/link";
import { ShortAddress } from "@/components/address";
import { StaleNotice } from "@/components/notice";
import { formatRelativeTime, NETWORK } from "@/lib/format";
import { displayName, REGISTRY_ERROR_TEXT, sortPrograms } from "@/lib/registry";
import { programHref } from "@/lib/registry/explorer-url";
import type { RegistryLoad } from "@/lib/registry/load";

const SHOWN = 4;

/** The newest entries of the registry, or why there are none. Never an example. */
export function LatestPrograms({ registry }: { registry: RegistryLoad }) {
  if (!registry.ok) {
    return <p className="mt-2 text-text-muted">{REGISTRY_ERROR_TEXT[registry.code]}, so the newest programs cannot be shown. Try again in a minute.</p>;
  }
  if (registry.entries.length === 0) {
    return <p className="mt-2 text-text-muted">No program is registered on {NETWORK} yet. The first one will be shown here, and it can be yours.</p>;
  }
  return (
    <>
      {registry.isStale && (
        <div className="my-4">
          <StaleNotice readAt={registry.readAt} />
        </div>
      )}
      <ul aria-label="Newest programs" className="mt-2 border-t border-border">
        {sortPrograms(registry.entries, "recent").slice(0, SHOWN).map((program) => (
          <li key={program.registryPda} className="relative grid gap-x-8 gap-y-1 border-b border-border py-4 md:grid-cols-[1fr_auto]">
            <div className="min-w-0">
              <Link href={programHref(program.programId)} prefetch={false} className="font-semibold text-accent-text after:absolute after:inset-0 hover:underline">
                {displayName(program)}
              </Link>
              <p className="line-clamp-1 text-sm text-text-muted">{program.description}</p>
            </div>
            <p className="text-sm text-text-muted md:text-right">
              Registered by <ShortAddress address={program.creator} className="text-text" />
              <span className="md:hidden">, </span>
              <br className="max-md:hidden" />
              <time dateTime={program.registeredAt}>{formatRelativeTime(program.registeredAt)}</time>
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4">
        <Link href="/explorer" className="link inline-block py-1">
          {registry.entries.length === 1 ? "Open the explorer" : `Show all ${registry.entries.length} programs`}
        </Link>
      </p>
    </>
  );
}
