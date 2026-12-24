import "server-only";

/**
 * Wraps a slow or costly read so that many requests cause one: callers that arrive together share the
 * running read, and the result is reused for a while. A failure is reused too, for a shorter time, so a
 * broken service is not asked again by every visitor.
 */
export function shareLoad<T>(
  load: () => Promise<T>,
  options: { okMs: number; errorMs: number; now?: () => number },
): () => Promise<T> {
  const now = options.now ?? Date.now;
  let running: Promise<T> | undefined;
  let last: { result: Promise<T>; until: number } | undefined;

  return () => {
    if (running) return running;
    if (last && now() < last.until) return last.result;
    const result = load();
    running = result;
    const finish = (ms: number) => () => {
      running = undefined;
      last = { result, until: now() + ms };
    };
    result.then(finish(options.okMs), finish(options.errorMs));
    return result;
  };
}
