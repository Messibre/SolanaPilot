import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "next-themes";
import localFont from "next/font/local";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth/auth-provider";
import { Footer } from "@/components/site/footer";
import { Header, MobileNav } from "@/components/site/header";
import { googleSiteVerification } from "@/lib/env";
import { siteUrl } from "@/lib/site";
import "./globals.css";

// Fonts are committed under public/fonts (OFL-1.1, see docs/DESIGN.md) so builds work offline (F-11).
const inter = localFont({
  src: "../public/fonts/inter-latin-var.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "../public/fonts/jetbrains-mono-latin-var.woff2",
  variable: "--font-jetbrains-mono",
  weight: "100 800",
  display: "swap",
});

/** What all pages share. Each public page adds its own text with pageMetadata (lib/site). */
export function generateMetadata(): Metadata {
  const site = siteUrl();
  const google = googleSiteVerification();
  return {
    title: { default: "SolanaPilot", template: "%s | SolanaPilot" },
    applicationName: "SolanaPilot",
    robots: { index: true, follow: true },
    // Without a site URL no absolute address is claimed (F-19).
    ...(site ? { metadataBase: site } : {}),
    ...(google ? { verification: { google } } : {}),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4F4F6" },
    { media: "(prefers-color-scheme: dark)", color: "#121214" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Per-request CSP nonce from proxy.ts. Reading headers() also makes every page dynamic, which a
  // nonce-based CSP requires (prerendered HTML could not carry a fresh nonce).
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange nonce={nonce}>
          <AuthProvider>
            <a href="#main-content" className="skip-link">
              Skip to main content
            </a>
            <div className="flex min-h-screen flex-col">
              <Header />
              <main id="main-content" tabIndex={-1} className="flex-1">
                {children}
              </main>
              <Footer />
              <MobileNav />
            </div>
          </AuthProvider>
        </ThemeProvider>
        {/* Vercel Analytics only exists on Vercel (or when explicitly enabled); elsewhere its script 404s (F-18). */}
        {(process.env.VERCEL === "1" || process.env.NEXT_PUBLIC_ENABLE_ANALYTICS === "1") && <Analytics />}
      </body>
    </html>
  );
}
