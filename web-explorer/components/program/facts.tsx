import type { ReactNode } from "react";
import { ShortAddress } from "@/components/address";
import { CopyButton } from "@/components/copy-button";
import { StepMark, type StepState } from "@/components/path/path";
import { formatDateTime, formatVersion, NETWORK } from "@/lib/format";
import type { ProgramRecord } from "@/lib/registry";
import { describeState, judgeEntry, type StateReading, type Verdict } from "@/lib/registry/facts";

const MARK: Record<Verdict["tone"], StepState> = { good: "done", problem: "failed", open: "todo" };

/** The one thing to know before trusting the name of a program. */
export function VerdictNote({ reading, registeredBy }: { reading: StateReading; registeredBy: string }) {
  const { tone, title, text } = judgeEntry(reading.state, registeredBy);
  return (
    <section aria-labelledby="verdict" className="flex gap-4">
      <StepMark state={MARK[tone]} className="mt-1.5" />
      <div>
        <h2 id="verdict" className="text-lg">
          {title}
        </h2>
        <p className="mt-1 max-w-[62ch] text-text-muted">{text}</p>
      </div>
    </section>
  );
}

export function FactList({ title, id, note, children }: { title: string; id: string; note: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col">
      <h2 id={id} className="text-lg">
        {title}
      </h2>
      <p className="mt-1 text-sm text-text-muted">{note}</p>
      <dl className="mt-4 border-t border-border">{children}</dl>
    </section>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-6 border-b border-border py-2 text-sm">
      <dt className="text-text-muted">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function AddressValue({ address, label }: { address: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <ShortAddress address={address} />
      <CopyButton text={address} label={label} className="-my-2 -mr-3 md:-mr-2" />
    </span>
  );
}

const DateValue = ({ at }: { at: string }) => <time dateTime={at}>{formatDateTime(at)}</time>;

/** Read from the network: nobody can write these things by hand. */
export function NetworkFacts({ program, reading }: { program: ProgramRecord; reading: StateReading }) {
  const { state, readAt } = reading;
  const answers = describeState(state, program.creator);
  const controller = state.kind === "deployed" && state.control.kind === "address" ? state.control.address : null;
  return (
    <FactList
      title="What the network says"
      id="network-facts"
      note={readAt ? <>Read from Solana {NETWORK} on <DateValue at={readAt} />.</> : `Solana ${NETWORK} does not answer about the program itself. The rest is from the registry.`}
    >
      <Fact name="Program exists">{answers.exists}</Fact>
      <Fact name="Can still be changed">{answers.canChange}</Fact>
      {controller && (
        <Fact name="Who can change it">
          <AddressValue address={controller} label="address that can change the program" />
        </Fact>
      )}
      <Fact name="Registered by">
        <AddressValue address={program.creator} label="wallet that registered it" />
      </Fact>
      <Fact name="Same wallet controls the program">{answers.isRegistrant}</Fact>
      <Fact name="Registered">
        <DateValue at={program.registeredAt} />
      </Fact>
      {program.lastDeployed !== program.registeredAt && (
        <Fact name="Entry last changed">
          <DateValue at={program.lastDeployed} />
        </Fact>
      )}
    </FactList>
  );
}

/** Written by the person who registered the program. */
export function PersonClaims({ program }: { program: ProgramRecord }) {
  return (
    <FactList title="What the person who registered it says" id="person-claims" note="Nobody has checked this, nor the name and the description.">
      <Fact name="Made with SolanaPilot version">{formatVersion(program.version) || "Not given"}</Fact>
      <Fact name="Instructions">{program.instructionCount}</Fact>
      <Fact name="Deployments they logged">{program.deploymentCount}</Fact>
    </FactList>
  );
}
