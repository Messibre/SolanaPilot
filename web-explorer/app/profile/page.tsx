import { Metadata } from "next";
import { NOINDEX } from "@/lib/site";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { programsForUser } from "@/lib/registry/server";
import { getUserIdentities, prismaAccountLinkDb } from "@/lib/accounts";
import { Header, MobileNav } from "@/components/registry/header";
import { Footer } from "@/components/registry/footer";
import { ProfileView } from "./profile-view";

export const metadata: Metadata = {
  title: "Profile | SolanaPilot Registry",
  description: "View and manage your SolanaPilot developer profile and linked authentication identities.",
  robots: NOINDEX,
};

// Rendered per request: the page depends on the session (F-07: it used to be prerendered).
export const dynamic = "force-dynamic";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Second gate after proxy.ts: never render the profile without a verified session.
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/?auth_required=true");
  }
  const params = await searchParams;
  const linkError = typeof params.link_error === "string" ? params.link_error : null;
  const identities = (await getUserIdentities(prismaAccountLinkDb, session.user.id)).map((i) => ({
    id: i.id,
    provider: i.provider,
    providerAccountId: i.providerAccountId,
  }));
  const mine = await programsForUser(session.user.id);
  const programs = mine.ok ? mine.programs.map((x) => ({ programId: x.programId, programName: x.programName })) : null;

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="min-h-screen flex flex-col bg-bg text-text">
        <Header />

        <main
          id="main-content"
          className="flex-1 container mx-auto px-4 py-8"
          tabIndex={-1}
        >
          <ProfileView initialIdentities={identities} programs={programs} linkError={linkError} />
        </main>

        <Footer />
        <MobileNav />
      </div>
    </>
  );
}
