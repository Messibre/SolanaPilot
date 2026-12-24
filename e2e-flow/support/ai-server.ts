/**
 * A server that speaks the OpenAI chat format and gives prepared answers. It is the only thing in the
 * proof that is not real. It checks the key and records every request.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

const TASKS = [
  ["plan", "Plan the following Solana program"],
  ["generate", "Write the Rust source of this Anchor program"],
  ["fix", "The Anchor build failed."],
  ["tests", "Write complete Anchor TypeScript integration tests"],
] as const;

export type Task = (typeof TASKS)[number][0] | "review";

export interface AiServer {
  url: string;
  requests: Array<{ task: Task; authorization?: string; prompt: string }>;
  close(): void;
}

function taskOf(prompt: string): Task {
  return TASKS.find(([, start]) => prompt.includes(start))?.[0] ?? "review";
}

export async function startAiServer(key: string, answers: Record<Task, unknown>): Promise<AiServer> {
  const requests: AiServer["requests"] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const reply = (status: number, data: unknown): void => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.headers.authorization !== `Bearer ${key}`) return reply(401, { error: { message: "wrong key" } });
      if (req.method === "GET") return reply(200, { data: [{ id: "default" }] });
      const { messages } = JSON.parse(body) as { messages: Array<{ role: string; content: string }> };
      const prompt = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
      const task = taskOf(prompt);
      requests.push({ task, authorization: req.headers.authorization, prompt });
      reply(200, {
        choices: [{ message: { content: JSON.stringify(answers[task]) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requests, close: () => void server.close() };
}
