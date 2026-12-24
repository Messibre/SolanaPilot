import { writeFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawableText, ProgramCard, renderShareImage, SHARE_IMAGE_SIZE, SiteCard } from "./render";

const ID = "FR5pWwinRBn35GNhg7bsvw8Q13kRept2pm561DwZCQzT";
const card = (name: string) => <ProgramCard name={name} programId={ID} registeredBy="AKnL…RSZ9" network="devnet" />;

/** Renders with every request refused, and returns the PNG and the addresses that were asked for. */
async function render(element: React.ReactElement) {
  const asked: string[] = [];
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: unknown) => {
    if (String(input).startsWith("data:")) return realFetch(String(input)); // the renderer unpacks its own code this way
    asked.push(String(input));
    return Promise.reject(new Error("no network in this test"));
  });
  const png = Buffer.from(await (await renderShareImage(element)).arrayBuffer());
  return { asked, png };
}

afterEach(() => vi.unstubAllGlobals());

describe("share images", () => {
  const every = Array.from({ length: 0x100 }, (_, i) => String.fromCharCode(i)).filter((c) => drawableText(c)).join("");

  it.each([
    ["the site", <SiteCard key="s" network="devnet" />],
    ["a normal name", card("tip_jar")],
    ["Chinese and an emoji", card("Ünïcödé 程序 🚀")],
    ["only an emoji", card("🚀")],
    ["Arabic and a combined emoji", card("مرحبا 👩‍👩‍👧")],
    ["signs that can be emoji", card("© ® ™ 1️⃣ #️⃣")],
    ["markup", card("<img src=https://evil.example/x.png>")],
    ["no name", card("")],
    ["a long name", card("W".repeat(50))],
    ["every character that is drawn", card(every)],
  ])("draws %s without a request", async (_, element) => {
    const { asked, png } = await render(element);
    expect(asked).toEqual([]);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(SHARE_IMAGE_SIZE.width);
    if (process.env.SHARE_IMAGE_OUT) writeFileSync(`${process.env.SHARE_IMAGE_OUT}/${_.replace(/\W+/g, "-")}.png`, png);
  });

  it("does not draw a changed name", () => {
    expect(drawableText("Pay 程 now")).toBeUndefined();
    expect(drawableText("Café")).toBe("Café");
  });
});
