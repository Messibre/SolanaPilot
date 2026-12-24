import type { ReactNode } from "react";
import { Code } from "@/components/code";
import { CopyButton } from "@/components/copy-button";
import { START } from "@/lib/example-run";
import { START_URL } from "@/lib/site";

function StartStep({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="grid gap-4 border-t border-border py-8 md:grid-cols-[19.25rem_1fr] md:gap-12">
      <h3 className="text-lg">{title}</h3>
      <div className="min-w-0 max-w-[68ch] space-y-4">{children}</div>
    </li>
  );
}

function Commands() {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-surface py-2 pl-4 pr-2">
      <ol aria-label="Commands" className="min-w-0 flex-1 space-y-1 py-1.5 font-mono text-sm">
        {START.commands.map((command) => (
          <li key={command} className="pl-4 -indent-4">
            <Code>{command}</Code>
          </li>
        ))}
      </ol>
      <CopyButton text={START.commands.join("\n")} label="the commands" />
    </div>
  );
}

/** The short form of "Start" in README.md, which has all steps. */
export function Start() {
  return (
    <section id="start" aria-labelledby="start-title" className="scroll-mt-20">
      <h2 id="start-title" className="text-xl">
        How to start
      </h2>
      <p className="mb-8 mt-3 max-w-[68ch] text-text-muted">
        SolanaPilot is not in the VS Code Marketplace yet, so you build the extension yourself.{" "}
        <a href={START_URL} className="link">
          The README on GitHub has every step
        </a>
        .
      </p>
      <ol className="border-b border-border">
        <StartStep title="Install the tools">
          <ul className="grid gap-x-12 gap-y-2 lg:grid-cols-2">
            {START.tools.map((tool) => (
              <li key={tool.name} className="flex justify-between gap-4">
                <span>{tool.name}</span>
                <span className="text-text-muted">{tool.version}</span>
              </li>
            ))}
          </ul>
          <p className="text-text-muted">On Windows, use WSL. The Solana tools need it. You also need a wallet for tests.</p>
        </StartStep>
        <StartStep title="Build and install the extension">
          <Commands />
        </StartStep>
        <StartStep title="Open an empty folder in VS Code">
          <p>
            Trust the folder and press <kbd className="font-mono text-sm">Ctrl+Alt+S</kbd> (<kbd className="font-mono text-sm">Cmd+Alt+S</kbd> on
            a Mac). Choose an AI and add your key. No key yet? Choose the demo. It uses no AI and builds a small counter, but the build,
            the tests and the deploy are real.
          </p>
        </StartStep>
      </ol>
    </section>
  );
}
