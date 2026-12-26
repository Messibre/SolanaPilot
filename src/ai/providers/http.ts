/**
 * What the fetch-based providers share: one guarded request and one mapping from HTTP status to a
 * typed error with a message the user can act on. The provider's own text is redacted and shortened.
 * Zero vscode imports allowed.
 */

import {
  AuthError,
  classify,
  ConfigError,
  ContextOverflowError,
  ParseFailureError,
  ProviderError,
  ProviderRateLimitedError,
  ProviderTimeoutError,
  SolanaPilotError,
} from "../../core/errors";
import { redactString } from "../../security/redact";
import { guardedFetch } from "../../security/urlGuard";

/** Room for a whole program with tests. A smaller limit cuts the JSON off in the middle. */
export const DEFAULT_MAX_TOKENS = 32000;
const MAX_DETAIL_CHARS = 300;

export interface ProviderCall {
  /** Name shown to the user, for example "Anthropic Claude". */
  label: string;
  model: string;
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  isLocal?: boolean;
  fetchFn?: typeof fetch;
}

/** The provider's own explanation, taken out of the usual `{ error: { message } }` body. */
function detailOf(rawBody: string): string {
  let text = rawBody;
  try {
    const json = JSON.parse(rawBody) as { error?: { message?: unknown } | string; message?: unknown };
    const found = typeof json.error === "string" ? json.error : (json.error?.message ?? json.message);
    if (typeof found === "string") text = found;
  } catch {
    text = rawBody.replace(/<[^>]*>/g, " ");
  }
  const short = redactString(text).replace(/\s+/g, " ").trim().slice(0, MAX_DETAIL_CHARS);
  return short ? ` (${short})` : "";
}

export function httpError(label: string, model: string, status: number, rawBody: string): SolanaPilotError {
  const detail = detailOf(rawBody);
  if (status === 401 || status === 403) {
    return new AuthError(`${label} did not accept the API key.${detail}`);
  }
  if (status === 404) {
    return new ConfigError(`${label} does not know the model "${model}". Choose another model.${detail}`);
  }
  if (status === 402) {
    return new ConfigError(`Your ${label} account has no credit left.${detail}`);
  }
  if (status === 429) {
    return new ProviderRateLimitedError(`${label} is limiting requests. Wait a moment and try again.${detail}`);
  }
  if (status === 413) {
    return new ContextOverflowError(`The request is too long for ${label}.${detail}`);
  }
  if (status >= 500) {
    return new ProviderError(`${label} has a problem on its side (${status}). Try again.${detail}`, true);
  }
  return new ProviderError(`${label} refused the request (${status}).${detail}`, false);
}

export function toProviderError(label: string, err: unknown): SolanaPilotError {
  if (err instanceof SolanaPilotError) return err;
  const name = (err as Error)?.name;
  const message = String((err as Error)?.message ?? err);
  if (name === "AbortError" || name === "TimeoutError" || /abort|timed? ?out/i.test(message)) {
    return new ProviderTimeoutError(`${label} did not answer in time.`, err);
  }
  if (/fetch failed|network|ECONN|ENOTFOUND|EAI_AGAIN/i.test(message)) {
    return new ProviderError(`Could not reach ${label}. Check your internet connection.`, true, err);
  }
  return classify(err);
}

/** A server can quote the key it got in its error text. Keys of custom servers have no known format. */
function withoutKeys(text: string, headers: Record<string, string> = {}): string {
  const keys = Object.values(headers).map((value) => value.replace(/^Bearer /, "")).filter((value) => value.length >= 8);
  return keys.reduce((rest, key) => rest.replaceAll(key, "[REDACTED]"), redactString(text));
}

/** Sends one guarded request and returns the successful response. Throws typed errors only. */
export async function callProvider(call: ProviderCall): Promise<Response> {
  try {
    const response = await guardedFetch(
      call.url,
      {
        method: call.method ?? "POST",
        headers: call.headers,
        body: call.body === undefined ? undefined : JSON.stringify(call.body),
        signal: call.signal,
      },
      { allowLoopback: call.isLocal ?? false, fetchFn: call.fetchFn },
    );
    if (response.ok) return response;
    const rawBody = withoutKeys(await response.text(), call.headers);
    throw httpError(call.label, call.model, response.status, rawBody);
  } catch (err: unknown) {
    throw toProviderError(call.label, err);
  }
}

export async function readJson<T>(label: string, response: Response): Promise<T> {
  const raw = await response.text();
  try {
    return JSON.parse(raw) as T;
  } catch (err: unknown) {
    throw new ParseFailureError(`${label} sent an answer that is not JSON.`, err);
  }
}

export function requireText(label: string, text: string | null | undefined): string {
  if (!text || text.trim().length === 0) throw new ParseFailureError(`${label} sent an empty answer.`);
  return text;
}

export function cutOffError(label: string): ParseFailureError {
  return new ParseFailureError(
    `${label} reached its length limit and the answer was cut off. Ask for a smaller program or choose another model.`,
  );
}
