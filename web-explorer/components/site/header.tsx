"use client";

import { Activity, Compass, FolderCode, House } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HeaderAuth } from "@/components/auth/header-auth";
import { ThemeToggle } from "@/components/theme-toggle";
import { NETWORK } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Mark } from "./mark";

const PAGES = [
  { href: "/explorer", label: "Explorer", icon: Compass, also: "/program/" },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/programs", label: "My Programs", icon: FolderCode },
];

/** "page" for this page, "true" when this page belongs to it: a program belongs to the explorer. */
function useCurrent(): (page: { href: string; also?: string }) => "page" | "true" | undefined {
  const pathname = usePathname();
  return ({ href, also }) => {
    if (pathname === href) return "page";
    return also && pathname.startsWith(also) ? "true" : undefined;
  };
}

export function Header() {
  const current = useCurrent();
  return (
    <header className="z-40 border-b border-border bg-bg md:sticky md:top-0">
      <div className="wrap flex min-h-16 flex-wrap items-center gap-x-2 gap-y-1 py-2 md:gap-x-6">
        <div className="mr-auto flex items-center gap-2 md:mr-0">
          <Link href="/" aria-label="SolanaPilot home" className="flex min-h-11 items-center gap-2">
            <Mark className="size-7" />
            <span className="font-semibold">SolanaPilot</span>
          </Link>
          <span className="hidden text-sm text-text-muted sm:inline">{NETWORK}</span>
        </div>
        <nav aria-label="Main navigation" className="hidden md:mr-auto md:block">
          <ul className="flex gap-1">
            {PAGES.map((page) => (
              <li key={page.href}>
                <Link
                  href={page.href}
                  aria-current={current(page)}
                  className={cn(
                    "flex min-h-10 items-center rounded-lg px-3 text-sm",
                    current(page) ? "bg-surface-2 font-semibold" : "text-text-muted hover:text-text",
                  )}
                >
                  {page.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <HeaderAuth />
        </div>
      </div>
    </header>
  );
}

/** The pages again at the bottom edge of a phone, where the thumb is. */
export function MobileNav() {
  const current = useCurrent();
  return (
    <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="flex">
        {[{ href: "/", label: "Home", icon: House }, ...PAGES].map((page) => (
          <li key={page.href} className="flex-1">
            <Link
              href={page.href}
              aria-current={current(page)}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center gap-1 text-center text-xs -outline-offset-2",
                current(page) ? "font-semibold text-text" : "text-text-muted",
              )}
            >
              <page.icon className="size-5" strokeWidth={current(page) ? 2.25 : 1.75} aria-hidden="true" />
              {page.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
