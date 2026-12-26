import type { ReactNode } from "react";

/** The title of a page and one sentence about what is on it. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="py-10 md:py-14">
      <h1 className="text-xl md:text-2xl">{title}</h1>
      {children && <p className="mt-3 max-w-[68ch] text-text-muted">{children}</p>}
    </div>
  );
}
