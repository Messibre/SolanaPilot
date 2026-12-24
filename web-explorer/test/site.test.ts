import { describe, expect, it, vi, afterEach } from "vitest";
import type { ProgramRecord } from "@/lib/registry";
import { pageMetadata, siteUrl } from "@/lib/site";
import { programJsonLd, serializeJsonLd } from "@/lib/site/json-ld";

const readRegistry = vi.hoisted(() => vi.fn());
vi.mock("@/lib/solana", async (original) => ({ ...(await original<object>()), readRegistry }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("siteUrl", () => {
  it("is undefined when unset, invalid or not http(s)", () => {
    expect(siteUrl(undefined)).toBeUndefined();
    expect(siteUrl("")).toBeUndefined();
    expect(siteUrl("not a url")).toBeUndefined();
    expect(siteUrl("javascript:alert(1)")).toBeUndefined();
  });
  it("parses a valid URL", () => {
    expect(siteUrl("https://registry.example.com")?.origin).toBe("https://registry.example.com");
  });
});

const ID = "FR5pWwinRBn35GNhg7bsvw8Q13kRept2pm561DwZCQzT";
const PROGRAM: ProgramRecord = {
  programId: ID,
  programName: "</script><script>alert(1)</script>",
  description: "\u2028 & <!-- <b>",
  instructionCount: 1,
  deploymentCount: 0,
  creator: "AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9",
  registeredAt: "2025-11-13T03:13:20.000Z",
  version: "1.0.0",
  registryPda: "GC6ftgS1x6FktjrZ16Kx9wYhF76UcKKaqRbxQFL3Jec5",
  lastDeployed: "2025-11-14T03:13:20.000Z",
};

describe("robots and sitemap", () => {
  const PUBLIC = ["https://registry.example.com/", "https://registry.example.com/explorer", "https://registry.example.com/activity"];

  it("omit absolute URLs without a site URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    const robots = (await import("@/app/robots")).default();
    expect(robots.sitemap).toBeUndefined();
    expect(await (await import("@/app/sitemap")).default()).toEqual([]);
    expect(pageMetadata({ title: "t", description: "d", path: "/explorer" }).alternates).toBeUndefined();
  });

  it("block per-user pages and list the public pages and every program", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://registry.example.com");
    const robots = (await import("@/app/robots")).default();
    const rule = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules;
    expect(rule.disallow).toEqual(["/api/", "/profile", "/programs"]);
    expect(robots.sitemap).toBe("https://registry.example.com/sitemap.xml");
    readRegistry.mockResolvedValue({ entries: [PROGRAM], skipped: 0, readAt: PROGRAM.registeredAt, isStale: false });
    const pages = await (await import("@/app/sitemap")).default();
    expect(pages.map((e) => e.url)).toEqual([...PUBLIC, `https://registry.example.com/program/${ID}`]);
    expect(pages.at(-1)?.lastModified).toBe(PROGRAM.lastDeployed);
  });

  it("still lists the public pages when the network is down", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://registry.example.com");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    readRegistry.mockRejectedValue(new Error("down"));
    expect((await (await import("@/app/sitemap")).default()).map((e) => e.url)).toEqual(PUBLIC);
  });
});

describe("structured data", () => {
  it("cannot be left by a name or a description, and still says the same", () => {
    const text = serializeJsonLd(programJsonLd(new URL("https://registry.example.com"), PROGRAM, "devnet"));
    expect(text).not.toMatch(/[<>&\u2028\u2029]/);
    const page = (JSON.parse(text) as { "@graph": { name: string; mainEntity: { identifier: string; description: string } }[] })["@graph"][0];
    expect(page.name).toBe(PROGRAM.programName);
    expect(page.mainEntity.identifier).toBe(ID);
    expect(page.mainEntity.description).toMatch(/^Entry in the SolanaPilot registry on Solana devnet\. The person who registered it wrote: /);
  });
});
