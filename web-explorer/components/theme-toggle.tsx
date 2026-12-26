"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const THEMES = {
  system: { icon: Monitor, name: "system", next: "light" },
  light: { icon: Sun, name: "light", next: "dark" },
  dark: { icon: Moon, name: "dark", next: "system" },
} as const;

const isTheme = (value: string | undefined): value is keyof typeof THEMES => value !== undefined && Object.hasOwn(THEMES, value);

/** System, light, dark, and again. The chosen theme is only known in the browser. */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => setIsMounted(true), []);

  if (!isMounted) return <div className="size-11 md:size-10" aria-hidden="true" />;

  const { icon: Icon, name, next } = THEMES[isTheme(theme) ? theme : "system"];
  const label = `Theme: ${name}. Change to ${next}`;
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
      className="inline-flex size-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text md:size-10"
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}
