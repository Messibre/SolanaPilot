import type { Metadata } from "next";
import { Late, LoadingList } from "@/components/late";
import { ActivityList } from "@/components/registry/activity-list";
import { PageHeader } from "@/components/site/page-header";
import { NETWORK } from "@/lib/format";
import { loadRegistry } from "@/lib/registry/load";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Recent activity",
  description: `Programs that were registered or changed most recently in the SolanaPilot registry on Solana ${NETWORK}.`,
  path: "/activity",
});

export default function ActivityPage() {
  return (
    <div className="wrap">
      <PageHeader title="Recent activity">
        The last change of each entry in the registry, newest first. The registry keeps no history, so earlier changes are not shown. This is
        not a live event stream: load the page again to see what is new.
      </PageHeader>
      <Late work={loadRegistry()} placeholder={<LoadingList />}>
        {(registry) => <ActivityList registry={registry} />}
      </Late>
    </div>
  );
}
