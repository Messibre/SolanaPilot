import Link from "next/link";
import { ShortAddress } from "@/components/address";
import { StaleNotice } from "@/components/notice";
import { Path, PathItem } from "@/components/path/path";
import { formatDateTime, formatRelativeTime } from "@/lib/format";
import { displayName, recentActivity, type ActivityItem } from "@/lib/registry";
import { programHref } from "@/lib/registry/explorer-url";
import type { RegistryLoad } from "@/lib/registry/load";
import { EmptyRegistry, NoRegistry } from "./message";

/** The registry stores two times for an entry. More than this cannot be said. */
function Change({ item: { program, kind, at } }: { item: ActivityItem }) {
  return (
    <PathItem state="done" className="pb-8!">
      <p>
        <Link href={programHref(program.programId)} prefetch={false} className="inline-block py-1 font-semibold text-accent-text hover:underline">
          {displayName(program)}
        </Link>
      </p>
      <p className="text-sm text-text-muted">
        {kind === "registered" ? "Registered" : "Entry changed"}{" "}
        <time dateTime={at} title={formatDateTime(at)}>
          {formatRelativeTime(at)}
        </time>{" "}
        by <ShortAddress address={program.creator} />
      </p>
    </PathItem>
  );
}

const SHOWN = 50;

export function ActivityList({ registry }: { registry: RegistryLoad }) {
  if (!registry.ok) return <NoRegistry code={registry.code} retryHref="/activity" />;
  if (registry.entries.length === 0) return <EmptyRegistry />;
  return (
    <>
      {registry.isStale && (
        <div className="mb-8">
          <StaleNotice readAt={registry.readAt} />
        </div>
      )}
      <Path label="Recent registry activity">
        {recentActivity(registry.entries, SHOWN).map((item) => (
          <Change key={item.program.registryPda} item={item} />
        ))}
      </Path>
      {registry.entries.length > SHOWN && (
        <p className="mt-8 text-sm text-text-muted">
          These are the latest {SHOWN}.{" "}
          <Link href="/explorer" className="link inline-block py-1">
            Show all programs
          </Link>
        </p>
      )}
    </>
  );
}
