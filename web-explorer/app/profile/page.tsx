import { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { programsForUser } from "@/lib/registry/server";
import { Header, MobileNav } from "@/components/registry/header";
import { Footer } from "@/components/registry/footer";
import { ProfileView } from "./profile-view";

export const metadata: Metadata = {
  title: "Profile | SolanaPilot Registry",
  description: "View and manage your SolanaPilot developer profile and linked authentication identities.",
};

// Rendered per request: the page depends on the session (F-07: it used to be prerendered).
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  // Second gate after proxy.ts: never render the profile without a verified session.
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/?auth_required=true");
  }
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
          <ProfileView programs={programs} />
        </main>

        <Footer />
        <MobileNav />
      </div>
    </>
  );
}
