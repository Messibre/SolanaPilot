import { Header, MobileNav } from "@/components/registry/header";
import { Footer } from "@/components/registry/footer";
import { RegistryExplorer } from "@/components/registry/registry-explorer";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const authRequired = params.auth_required === "true";
  const authError = params.auth_error === "true";
  const signedOut = params.signed_out === "unlinked";

  return (
    <>
      {/* Skip to main content link for accessibility */}
      <a 
        href="#main-content" 
        className="skip-link"
      >
        Skip to main content
      </a>
      
      <div className="min-h-screen flex flex-col">
        <Header />
        
        <main 
          id="main-content"
          className="flex-1 container mx-auto px-3 sm:px-4 py-4 sm:py-6 md:py-8"
          tabIndex={-1}
        >
          {(authRequired || authError || signedOut) && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-accent/40 bg-surface px-4 py-3 text-xs sm:text-sm text-foreground"
            >
              {authError
                ? "Sign-in did not complete. Please try again."
                : signedOut
                  ? "You removed the sign-in method you were signed in with, so you are signed out. Sign in with another one."
                  : "Please sign in to view that page."}
            </div>
          )}
          <RegistryExplorer />
        </main>
        
        <Footer />
        <MobileNav />
      </div>
    </>
  );
}
