import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/lib/http";
import { createImageStore } from "./store";

const limiter = (max: number) => new InMemoryRateLimiter({ windowMs: 60_000, max, maxKeys: 1 });
const png = (text: string) => async () => Buffer.from(text);

describe("the store of share images", () => {
  it("draws an image once, however many visitors ask for it", async () => {
    const image = createImageStore({ limiter: limiter(100) });
    const draw = vi.fn(png("a"));
    const all = await Promise.all(Array.from({ length: 200 }, () => image("a", draw)));
    expect(new Set(all.map(String))).toEqual(new Set(["a"]));
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("draws one at a time", async () => {
    const image = createImageStore({ limiter: limiter(100) });
    let running = 0;
    let most = 0;
    const draw = async () => {
      most = Math.max(most, ++running);
      await new Promise((done) => setTimeout(done, 1));
      running--;
      return Buffer.from("x");
    };
    await Promise.all(["a", "b", "c", "d"].map((key) => image(key, draw)));
    expect(most).toBe(1);
  });

  it("stops drawing at the limit and still serves what it has", async () => {
    const image = createImageStore({ limiter: limiter(2) });
    await image("a", png("a"));
    await image("b", png("b"));
    expect(await image("c", png("c"))).toBeUndefined();
    expect(String(await image("a", png("new")))).toBe("a");
  });

  it("forgets the oldest image, and tries again after a failure", async () => {
    const image = createImageStore({ limiter: limiter(100), maxImages: 1 });
    await expect(image("a", () => Promise.reject(new Error("broken")))).rejects.toThrow("broken");
    expect(String(await image("a", png("1")))).toBe("1");
    await image("b", png("b"));
    expect(String(await image("a", png("2")))).toBe("2");
  });
});
