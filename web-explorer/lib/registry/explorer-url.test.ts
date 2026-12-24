import { describe, expect, it } from "vitest";
import { explorerHref, parseExplorerView } from "./explorer-url";

describe("the address of the explorer", () => {
  it("brings back the same view", () => {
    const view = { search: "tip jar & co", sort: "name", page: 3 } as const;
    const params = Object.fromEntries(new URL(explorerHref(view), "https://x.example").searchParams);
    expect(parseExplorerView(params)).toEqual(view);
  });

  it("leaves out what is normal", () => {
    expect(explorerHref({})).toBe("/explorer");
    expect(explorerHref({ search: "  ", sort: "recent", page: 1 })).toBe("/explorer");
  });

  it.each([
    [{}, { search: "", sort: "recent", page: 1 }],
    [{ page: "0", sort: "x" }, { search: "", sort: "recent", page: 1 }],
    [{ page: "-2" }, { search: "", sort: "recent", page: 1 }],
    [{ page: "1e99" }, { search: "", sort: "recent", page: 1 }],
    [{ search: ["a", "b"], page: "2" }, { search: "a", sort: "recent", page: 2 }],
    [{ search: "x".repeat(500) }, { search: "x".repeat(100), sort: "recent", page: 1 }],
  ])("turns wrong values into the defaults: %j", (params, expected) => {
    expect(parseExplorerView(params)).toEqual(expected);
  });
});
