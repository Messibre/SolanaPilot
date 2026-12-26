import { NETWORK } from "@/lib/format";

const FACTS = [
  {
    title: "No real money",
    text: `SolanaPilot works on ${NETWORK} only, Solana's free test network. It never uses mainnet, where SOL is worth money.`,
  },
  {
    title: "You approve every step",
    text: "It asks before it writes files, runs code, changes your program, deploys or registers. You can stop at any time.",
  },
  {
    title: "The AI provider sees your code",
    text: "You choose the provider. It gets your request and the code of your program. With Ollama, the AI runs on your own computer.",
  },
  {
    title: "AI makes mistakes",
    text: "Read the code before you trust it. The result is a good start for a hackathon, not a finished product for real money.",
  },
];

export function GoodToKnow() {
  return (
    <section aria-labelledby="know-title">
      <h2 id="know-title" className="text-xl">
        Good to know
      </h2>
      <dl className="mt-8 grid gap-x-12 gap-y-8 md:grid-cols-2">
        {FACTS.map((fact) => (
          <div key={fact.title}>
            <dt className="font-semibold">{fact.title}</dt>
            <dd className="mt-1 max-w-[60ch] text-text-muted">{fact.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
