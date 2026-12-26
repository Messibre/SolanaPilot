import { Fragment } from "react";
import { addressGroups, shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CopyButton } from "./copy-button";

/** The short form for lists. Screen readers get the whole address. */
export function ShortAddress({ address, className }: { address: string; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap font-mono", className)}>
      <span aria-hidden="true">{shortAddress(address)}</span>
      <span className="sr-only select-none">{address}</span>
    </span>
  );
}

/** Groups of four with gaps that are only padding: a selection copies the plain address. Lines break between groups. */
function Groups({ groups }: { groups: string[] }) {
  return groups.map((group, i) => (
    <Fragment key={i}>
      <span className="plate-group">{group}</span>
      <wbr />
    </Fragment>
  ));
}

const PLATE = "rounded-lg border border-border bg-surface";

interface AddressPlateProps {
  address: string;
  /** What it is the address of, for the copy button: "program ID". */
  label: string;
  size?: "small" | "large";
}

/** A whole address, easy to compare with another one. */
export function AddressPlate({ address, label, size = "large" }: AddressPlateProps) {
  const isLarge = size === "large";
  return (
    <div className={cn(PLATE, "flex items-center gap-3", isLarge ? "py-3 pl-4 pr-3 sm:py-4 sm:pl-5 sm:pr-4" : "py-1 pl-3 pr-1")}>
      <p className={cn("min-w-0 flex-1 font-mono text-text", isLarge ? "text-base leading-7 sm:text-lg sm:leading-8" : "text-sm leading-6")}>
        <span aria-hidden="true">
          <Groups groups={addressGroups(address)} />
        </span>
        <span className="sr-only select-none">{address}</span>
      </p>
      <CopyButton text={address} label={label} hasText={isLarge} />
    </div>
  );
}

/** The place where an address will be. It is empty, because there is none to show. */
export function BlankPlate({ label }: { label: string }) {
  return (
    <div className={cn(PLATE, "border-dashed border-control-border bg-transparent px-4 py-3")}>
      <p className="font-mono text-base leading-7 text-text-muted" aria-hidden="true">
        <Groups groups={Array<string>(11).fill("····")} />
      </p>
      <p className="mt-1 text-sm text-text-muted">{label}</p>
    </div>
  );
}
