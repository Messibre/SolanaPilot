import type { ReactNode } from "react";
import { BlankPlate } from "@/components/address";
import { Code } from "@/components/code";
import { Path, PathItem, StepMark, type StepState } from "@/components/path/path";
import { EXAMPLE_RUN } from "@/lib/example-run";
import { NETWORK } from "@/lib/format";

interface StepProps {
  state?: StepState;
  title: string;
  children: ReactNode;
  /** What this step made. */
  made: ReactNode;
}

/** What happens on the left, what it made on the right. */
function Step({ state = "done", title, children, made }: StepProps) {
  return (
    <PathItem state={state}>
      <div className="grid gap-4 md:grid-cols-[17rem_1fr] md:gap-12">
        <div>
          <h3 className="text-lg">{title}</h3>
          <p className="mt-1 text-text-muted">{children}</p>
        </div>
        <div className="min-w-0 md:pt-0.5">{made}</div>
      </div>
    </PathItem>
  );
}

function Idea() {
  return (
    <Step
      title="You type an idea"
      made={<p className="text-xl font-semibold md:text-2xl">“{EXAMPLE_RUN.idea}”</p>}
    >
      Your own words are enough. The AI answers with a plan: accounts, instructions and risks.
    </Step>
  );
}

function Files() {
  return (
    <Step
      title="You see every file"
      made={
        <ul className="border-t border-border font-mono text-sm">
          {EXAMPLE_RUN.files.map((file) => (
            <li key={file.path} className="flex items-baseline justify-between gap-4 border-b border-border py-2">
              <span>{file.path}</span>
              <span className="shrink-0 text-text-muted">+{file.lines}</span>
            </li>
          ))}
        </ul>
      }
    >
      Nothing is written to your folder before you say so.
    </Step>
  );
}

function BrokenBuild() {
  const { error, line, reason } = EXAMPLE_RUN.build;
  return (
    <Step
      state="failed"
      title="The first build fails"
      made={
        <div className="space-y-1 font-mono text-sm">
          <p className="text-danger">{error}</p>
          <p className="pl-4 -indent-4">
            <Code>{line}</Code>
          </p>
          <p className="text-text-muted">{reason}</p>
        </div>
      }
    >
      That is normal, also for people. You see the real message of the compiler.
    </Step>
  );
}

function FixedBuild() {
  const { line, fixed, why } = EXAMPLE_RUN.build;
  return (
    <Step
      title="A fix, and it builds"
      made={
        <div className="space-y-3">
          <div className="space-y-1 font-mono text-sm">
            <p className="flex gap-3 text-text-muted">
              <span aria-hidden="true">−</span>
              <del className="no-underline">
                <Code>{line}</Code>
              </del>
            </p>
            <p className="flex gap-3">
              <span aria-hidden="true">+</span>
              <ins className="no-underline">
                <Code>{fixed}</Code>
              </ins>
            </p>
          </div>
          <p className="text-sm text-text-muted">Why: {why}.</p>
        </div>
      }
    >
      The AI suggests a change and says why. You apply it or not. It tries at most three times.
    </Step>
  );
}

function Tests() {
  return (
    <Step
      title="The tests run"
      made={
        <>
          <ul className="space-y-2">
            {EXAMPLE_RUN.tests.map((name) => (
              <li key={name} className="flex items-center gap-3">
                <StepMark state="done" className="size-3!" />
                {name}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-text-muted">{EXAMPLE_RUN.tests.length} passed, 0 failed</p>
        </>
      }
    >
      The AI writes them, you allow them, and they run on a private network on your computer.
    </Step>
  );
}

function Review() {
  const { severity, issue, suggestion } = EXAMPLE_RUN.review;
  return (
    <Step
      title="A review looks for problems"
      made={
        <>
          <p className="font-semibold">{issue}</p>
          <p className="mt-1">{suggestion}.</p>
          <p className="mt-1 text-sm text-text-muted">Severity: {severity}</p>
        </>
      }
    >
      Built-in checks and the AI read the code. This does not replace a person who knows Solana.
    </Step>
  );
}

function Deploy() {
  const { balance, cost, after } = EXAMPLE_RUN.deploy;
  const rows = [
    ["In your wallet", balance],
    ["Cost, about", cost],
    ["Left after it, about", after],
  ];
  return (
    <Step
      title="You see the cost first"
      made={
        <dl className="border-t border-border">
          {rows.map(([name, value]) => (
            <div key={name} className="flex justify-between gap-4 border-b border-border py-2">
              <dt className="text-text-muted">{name}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      }
    >
      Deploying costs SOL. On {NETWORK} it is free test money, and nothing is sent before you agree.
    </Step>
  );
}

function Address() {
  return (
    <Step title="Your program has an address" made={<BlankPlate label="Yours will be here. The example was only on a local test network, so its address is not shown." />}>
      Anyone can see and use it now. You can add it to the public registry with a name and a description.
    </Step>
  );
}

/** One idea, step by step, with what each step made. `children` is the last step, which is the visitor's. */
export function ExamplePath({ children }: { children: ReactNode }) {
  return (
    <Path label="From an idea to an address">
      <Idea />
      <Files />
      <BrokenBuild />
      <FixedBuild />
      <Tests />
      <Review />
      <Deploy />
      <Address />
      <PathItem state="yours">{children}</PathItem>
    </Path>
  );
}
