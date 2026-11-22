import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { headers } from 'next/headers'
import { Analytics } from '@vercel/analytics/next'
import { ThemeProvider } from '@/components/theme-provider'
import { AuthProvider } from '@/components/auth/auth-provider'
import './globals.css'

// Fonts are committed under public/fonts (OFL-1.1, see docs/DESIGN.md) so builds work offline (F-11).
const inter = localFont({
  src: '../public/fonts/inter-latin-var.woff2',
  variable: '--font-inter',
  weight: '100 900',
  display: 'swap',
})

const jetbrainsMono = localFont({
  src: '../public/fonts/jetbrains-mono-latin-var.woff2',
  variable: '--font-jetbrains-mono',
  weight: '100 800',
  display: 'swap',
})

// Public site URL comes from env (F-19). Without it, no absolute URL is claimed in metadata.
const siteUrl = (() => {
  try {
    return process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL) : undefined
  } catch {
    return undefined
  }
})()

export const metadata: Metadata = {
  title: 'SolanaPilot Registry | Program Explorer',
  description:
    'Browse and explore Solana programs registered from the SolanaPilot VS Code extension on Solana devnet.',
  keywords: ['Solana', 'blockchain', 'smart contracts', 'programs', 'registry', 'devnet'],
  authors: [{ name: 'SolanaPilot' }],
  creator: 'SolanaPilot',
  ...(siteUrl ? { metadataBase: siteUrl } : {}),
  openGraph: {
    type: 'website',
    locale: 'en_US',
    ...(siteUrl ? { url: siteUrl.origin } : {}),
    siteName: 'SolanaPilot Registry',
    title: 'SolanaPilot Registry | Program Explorer',
    description: 'Browse and explore Solana programs registered from the SolanaPilot extension.',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F4F4F6' },
    { media: '(prefers-color-scheme: dark)', color: '#121214' },
  ],
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  // Per-request CSP nonce from proxy.ts. Reading headers() also makes every page dynamic, which a
  // nonce-based CSP requires (prerendered HTML could not carry a fresh nonce).
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-bg text-text antialiased font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          nonce={nonce}
        >
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
        {/* Vercel Analytics only exists on Vercel (or when explicitly enabled); elsewhere its script 404s (F-18). */}
        {(process.env.VERCEL === '1' || process.env.NEXT_PUBLIC_ENABLE_ANALYTICS === '1') && <Analytics />}
      </body>
    </html>
  )
}
