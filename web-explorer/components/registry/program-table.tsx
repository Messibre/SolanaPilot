import Link from "next/link";
import { ShortAddress } from "@/components/address";
import { CopyButton } from "@/components/copy-button";
import { formatDateTime, formatRelativeTime } from "@/lib/format";
import { displayName, type ProgramRecord } from "@/lib/registry";
import { programHref } from "@/lib/registry/explorer-url";

const HEAD = "border-b border-border whitespace-nowrap py-3 pr-8 text-left text-sm font-normal text-text-muted";
const CELL = "md:border-b md:border-border md:py-4 md:pr-8 md:align-baseline";
/** The name of a column, inside the cell where a phone shows no columns. */
const INLINE_LABEL = "text-text-muted md:hidden";

function ProgramRow({ program }: { program: ProgramRecord }) {
  const name = displayName(program);
  return (
    <tr role="row" className="relative border-b border-border py-4 text-sm md:border-0 md:py-0">
      <td role="cell" className={CELL}>
        <Link
          href={programHref(program.programId)}
          prefetch={false}
          className="py-0.5 text-base font-semibold text-accent-text hover:underline max-md:after:absolute max-md:after:inset-0"
        >
          {name}
        </Link>
        <p className="mt-0.5 line-clamp-2 max-w-[60ch] text-text-muted">{program.description}</p>
      </td>
      <td role="cell" className={`${CELL} mt-2 md:whitespace-nowrap`}>
        <span className="flex items-center gap-1">
          <span className={INLINE_LABEL}>Program ID</span>
          <ShortAddress address={program.programId} />
          <CopyButton text={program.programId} label={`program ID of ${name}`} className="max-md:-my-3" />
        </span>
      </td>
      <td role="cell" className={`${CELL} max-md:inline! md:whitespace-nowrap`}>
        <span className={INLINE_LABEL}>Registered by </span>
        <ShortAddress address={program.creator} />
      </td>
      <td role="cell" className={`${CELL} max-md:inline! md:whitespace-nowrap md:pr-0!`}>
        <span className={INLINE_LABEL}>, </span>
        <time dateTime={program.registeredAt} title={formatDateTime(program.registeredAt)} className="text-text-muted">
          {formatRelativeTime(program.registeredAt)}
        </time>
      </td>
    </tr>
  );
}

/** Registered programs: a table, and a list with the same facts on a phone. */
export function ProgramTable({ programs, label }: { programs: ProgramRecord[]; label: string }) {
  return (
    <table role="table" aria-label={label} className="programs w-full border-separate border-spacing-0 max-md:border-t max-md:border-border">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col" className={`${HEAD} w-full`}>Program</th>
          <th role="columnheader" scope="col" className={HEAD}>Program ID</th>
          <th role="columnheader" scope="col" className={HEAD}>Registered by</th>
          <th role="columnheader" scope="col" className={`${HEAD} pr-0!`}>Registered</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {programs.map((program) => (
          <ProgramRow key={program.registryPda} program={program} />
        ))}
      </tbody>
    </table>
  );
}
