import "server-only";
import { InMemoryRateLimiter, type RateLimiter } from "@/lib/http";

/**
 * Keeps drawn share images. Drawing one blocks the server for a moment, and anyone can ask for them, with
 * any query. So each image is drawn once, one at a time, and `limiter` caps how many new ones are drawn.
 * Returns undefined when the limit is reached.
 */
export function createImageStore(options: { limiter: RateLimiter; maxImages?: number }) {
  const { limiter, maxImages = 200 } = options;
  const images = new Map<string, Promise<Buffer | undefined>>();
  let queue: Promise<unknown> = Promise.resolve();

  async function drawOnce(draw: () => Promise<Buffer>): Promise<Buffer | undefined> {
    if (!(await limiter.check("all")).isAllowed) return undefined;
    const drawn = queue.then(draw);
    queue = drawn.catch(() => undefined);
    return drawn;
  }

  return async (key: string, draw: () => Promise<Buffer>): Promise<Buffer | undefined> => {
    const image = images.get(key) ?? drawOnce(draw);
    images.delete(key); // set again, so the first key is always the one that was not used for longest
    images.set(key, image);
    const [oldest] = images.keys();
    if (images.size > maxImages && oldest !== undefined) images.delete(oldest);
    const forget = () => {
      if (images.get(key) === image) images.delete(key);
    };
    return image.then(
      (result) => {
        if (!result) forget();
        return result;
      },
      (error: unknown) => {
        forget();
        throw error;
      },
    );
  };
}

export const storedImage = createImageStore({ limiter: new InMemoryRateLimiter({ windowMs: 60_000, max: 60, maxKeys: 1 }) });
