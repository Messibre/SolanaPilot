import { Metadata } from "next";
import { NOINDEX } from "@/lib/site";
import { FolderCode } from "lucide-react";
import { auth } from "@/auth";
import { Header, MobileNav } from "@/components/registry/header";
import { Footer } from "@/components/registry/footer";
import { StaleNotice } from "@/components/registry/stale-notice";
import { ProgramTable } from "@/components/registry/program-table";
import { SignInButton } from "@/components/auth/header-auth";
import { REGISTRY_ERROR_TEXT } from "@/lib/registry";
import { programsForUser } from "@/lib/registry/server";

export const metadata: Metadata = {
  title: "My Programs | SolanaPilot Registry",
  description: "Programs registered on the SolanaPilot registry by the wallets linked to your account.",
  robots: NOINDEX,
};

// Depends on the session: rendered per request.
export const dynamic = "force-dynamic";

const PRIMARY_BUTTON =
  "inline-flex h-11 items-center justify-center rounded-md bg-accent px-5 text-sm font-medium text-accent-fg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-surface px-4 py-16 text-center">
      <div className="mb-3 flex size-12 items-center justify-center rounded-lg border border-border bg-surface-2" aria-hidden="true">
        <FolderCode className="size-6 text-accent" />
      </div>
      <h1 className="mb-1 text-xl font-semibold text-foreground">{title}</h1>
      {children}
    </div>
  );
}

export default async function MyProgramsPage() {
  const session = await auth();
  const userId = session?.user?.id;
  const result = userId ? await programsForUser(userId) : null;

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="min-h-screen flex flex-col bg-bg text-text">
        <Header />

        <main id="main-content" className="flex-1 container mx-auto px-4 py-8 pb-24 md:pb-8" tabIndex={-1}>
          {!result ? (
            <Panel title="My Programs">
              <p className="mb-5 max-w-sm text-xs text-text-muted">
                Sign in with a Solana wallet to see the programs registered by that wallet.
              </p>
              <SignInButton label="Sign in" className={PRIMARY_BUTTON} />
            </Panel>
          ) : !result.ok ? (
            <Panel title="My Programs">
              <p role="alert" className="max-w-sm text-xs text-danger">
                {REGISTRY_ERROR_TEXT[result.code]}. Your programs cannot be listed right now.
              </p>
            </Panel>
          ) : result.wallets.length === 0 ? (
            <Panel title="My Programs">
              <p className="max-w-sm text-xs text-text-muted">
                No Solana wallet is linked to your account yet. Link one on your Profile page to see the
                programs it registered.
              </p>
            </Panel>
          ) : result.programs.length === 0 ? (
            <Panel title="My Programs">
              <p className="max-w-sm text-xs text-text-muted">
                No programs registered by your linked wallet{result.wallets.length > 1 ? "s" : ""} yet. Register one
                from the SolanaPilot VS Code extension.
              </p>
            </Panel>
          ) : (
            <div className="space-y-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-foreground">My Programs</h1>
                <p className="text-xs sm:text-sm text-text-muted">
                  {result.programs.length} program{result.programs.length === 1 ? "" : "s"} registered by your linked
                  wallet{result.wallets.length > 1 ? "s" : ""}.
                </p>
              </div>
              {result.isStale && result.readAt && <StaleNotice readAt={result.readAt} />}
              <ProgramTable programs={result.programs} />
            </div>
          )}
        </main>

        <Footer />
        <MobileNav />
      </div>
    </>
  );
}
