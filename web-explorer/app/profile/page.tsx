import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageHeader } from "@/components/site/page-header";
import { getUserIdentities, prismaAccountLinkDb } from "@/lib/accounts";
import { displayName } from "@/lib/registry";
import { programsForUser } from "@/lib/registry/server";
import { NOINDEX } from "@/lib/site";
import { ProfileView } from "./profile-view";

export const metadata: Metadata = {
  title: "Profile",
  description: "The sign-in methods linked to your SolanaPilot account.",
  robots: NOINDEX,
};

// Rendered per request: the page depends on the session (F-07: it used to be prerendered).
export const dynamic = "force-dynamic";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Second gate after proxy.ts: never render the profile without a verified session.
  const session = await auth();
  if (!session?.user?.id) redirect("/?auth_required=true");
  const params = await searchParams;
  const linkError = typeof params.link_error === "string" ? params.link_error : null;
  const [rows, { registry }] = await Promise.all([getUserIdentities(prismaAccountLinkDb, session.user.id), programsForUser(session.user.id)]);
  const identities = rows.map((i) => ({ id: i.id, provider: i.provider, providerAccountId: i.providerAccountId }));
  const programs = registry.ok ? registry.entries.map((p) => ({ programId: p.programId, programName: displayName(p) })) : null;

  return (
    <div className="wrap">
      <PageHeader title="Profile">
        How you sign in, and what your wallets registered.
      </PageHeader>
      <ProfileView initialIdentities={identities} programs={programs} linkError={linkError} />
    </div>
  );
}
