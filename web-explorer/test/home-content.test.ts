import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLE_RUN, START } from "@/lib/example-run";
import { START_URL } from "@/lib/site";

const read = (file: string) => readFileSync(path.resolve(__dirname, "..", "..", file), "utf8");

describe("the home page says what the repository says", () => {
  const readme = read("README.md");

  it("starts like README.md: tools, versions, commands in the same order", () => {
    for (const tool of START.tools) expect(readme).toContain(`| ${tool.name} | ${tool.version} |`);
    expect(readme).toContain(`\`\`\`bash\n${START.commands.join("\n")}\n\`\`\``);
    expect(readme).toContain("`Ctrl+Alt+S`");
    expect(readme).toContain("It is not in the Marketplace yet");
  });

  it("links to a section that README.md has", () => {
    expect(START_URL).toBe("https://github.com/Messibre/SolanaPilot#start");
    expect(readme).toMatch(/^## Start$/m);
  });

  it("shows the example of e2e-flow", () => {
    const run = read("e2e-flow/support/tip-jar.ts");
    const flow = read("e2e-flow/flow.spec.ts");
    expect(flow).toContain(`fill("${EXAMPLE_RUN.idea}")`);
    expect(flow).toContain(`toContainText("${EXAMPLE_RUN.deploy.balance}")`);
    expect(flow).toContain(`${EXAMPLE_RUN.tests.length} passed, 0 failed`);
    expect(run).toContain(`"${EXAMPLE_RUN.files[0].path}"`);
    expect(run).toContain(`BROKEN = "${EXAMPLE_RUN.build.line}"`);
    expect(run).toContain(`FIXED = "${EXAMPLE_RUN.build.fixed}"`);
    expect(run).toContain(EXAMPLE_RUN.build.why);
    for (const name of EXAMPLE_RUN.tests) expect(run).toContain(`it("${name}"`);
    for (const text of Object.values(EXAMPLE_RUN.review)) expect(run).toContain(`"${text}"`);
  });
});
