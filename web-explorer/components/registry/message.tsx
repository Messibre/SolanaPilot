import type { ReactNode } from "react";
import { NETWORK } from "@/lib/format";
import { REGISTRY_ERROR_TEXT, type RegistryErrorCode } from "@/lib/registry";
import { START_URL } from "@/lib/site";
import { buttonClass } from "@/components/ui/button";

/** Fills the place of a list that has nothing to show: why, and what to do next. */
export function Message({ title, children, role, action }: { title: string; children: ReactNode; role?: "alert" | "status"; action?: ReactNode }) {
  return (
    <div role={role} className="border-y border-border py-12">
      <h2 className="text-lg">{title}</h2>
      <div className="mt-2 max-w-[60ch] text-text-muted">{children}</div>
      {action && <div className="mt-6 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}

/** The registry was never read since the server started, so there is not even an old list. */
export function NoRegistry({ code, retryHref }: { code: RegistryErrorCode; retryHref: string }) {
  return (
    <Message
      role="alert"
      title={REGISTRY_ERROR_TEXT[code]}
      action={
        // A plain link: it must load the page again, also when it is the page we are on.
        <a href={retryHref} className={buttonClass("plain")}>
          Try again
        </a>
      }
    >
      {code === "rpc_unreachable"
        ? "The programs are stored on the network, so there is no list to show. It usually works again after a minute."
        : "This is a problem of this website, not of your browser. There is no list to show until it is fixed."}
    </Message>
  );
}

export function EmptyRegistry() {
  return (
    <Message
      title="No program is registered yet"
      action={
        <a href={START_URL} className={buttonClass("plain")}>
          How to build one
        </a>
      }
    >
      Programs appear here after someone deploys them to {NETWORK} with SolanaPilot and adds them to the registry. Yours can be the first.
    </Message>
  );
}
