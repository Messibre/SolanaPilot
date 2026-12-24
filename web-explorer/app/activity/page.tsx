import { Metadata } from "next";
import { Header, MobileNav } from "@/components/registry/header";
import { StaleNotice } from "@/components/registry/stale-notice";
import { Footer } from "@/components/registry/footer";
import { REGISTRY_ERROR_TEXT, recentActivity } from "@/lib/registry";
import { registryForActivity } from "@/lib/registry/server";
import { formatRelativeTime, truncateAddress } from "@/lib/format";

export const metadata: Metadata = {
  title: "Activity | SolanaPilot Registry",
  description: "Recent program registrations and updates in the SolanaPilot registry.",
};

// Reads the registry at request time (the server caches it briefly).
export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const result = await registryForActivity();
  const items = result.ok ? recentActivity(result.programs) : [];

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="min-h-screen flex flex-col bg-bg text-text">
        <Header />

        <main id="main-content" className="flex-1 container mx-auto px-4 py-8 pb-24 md:pb-8" tabIndex={-1}>
          <div className="space-y-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-foreground">Recent activity</h1>
              <p className="text-xs sm:text-sm text-text-muted">
                Latest registrations and updates, newest first. This is a snapshot of the registry, refreshed on each
                visit — not a live event stream.
              </p>
            </div>

            {result.ok && result.isStale && result.readAt && <StaleNotice readAt={result.readAt} />}

            {!result.ok ? (
              <p role="alert" className="rounded-lg border border-danger/40 bg-surface px-4 py-3 text-xs text-danger">
                {REGISTRY_ERROR_TEXT[result.code]}. Activity cannot be shown right now.
              </p>
            ) : items.length === 0 ? (
              <p className="rounded-lg border border-border bg-surface px-4 py-8 text-center text-xs text-text-muted">
                No programs have been registered yet.
              </p>
            ) : (
              <ol aria-label="Recent registry activity" className="divide-y divide-border rounded-lg border border-border bg-surface">
                {items.map((item) => (
                  <li key={item.program.registryPda} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{item.program.programName}</p>
                      <p className="font-mono text-[11px] text-text-muted">
                        registered by {truncateAddress(item.program.creator)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="rounded border border-border px-1.5 py-0.5 text-text-muted">
                        {item.kind === "updated" ? "Updated" : "Registered"}
                      </span>
                      <time dateTime={item.at} className="text-text-muted">
                        {formatRelativeTime(item.at)}
                      </time>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </main>

        <Footer />
        <MobileNav />
      </div>
    </>
  );
}
