import { z } from "zod";

const FORBIDDEN_PUBLIC_PREFIX_SECRETS = [
  "NEXT_PUBLIC_DATABASE_URL",
  "NEXT_PUBLIC_AUTH_SECRET",
  "NEXT_PUBLIC_AUTH_GITHUB_SECRET",
];

type RawEnv = Record<string, string | undefined>;

/** Whoever knows AUTH_SECRET can sign in as anybody, so the example value and short values are refused. */
const authSecret = z
  .string()
  .min(32, "AUTH_SECRET must have at least 32 characters")
  .refine((value) => !/^your-/.test(value), "AUTH_SECRET is still the example value");

export const serverEnvSchema = z.object({
  DATABASE_URL: z.url("DATABASE_URL must be a valid URL"),
  AUTH_SECRET: authSecret,
  AUTH_GITHUB_ID: z.string().min(1, "AUTH_GITHUB_ID is required"),
  AUTH_GITHUB_SECRET: z.string().min(1, "AUTH_GITHUB_SECRET is required"),
  AUTH_URL: z.url("AUTH_URL must be a valid URL").optional(),
  SOLANA_RPC_URL: z.url("SOLANA_RPC_URL must be a valid URL").default("https://api.devnet.solana.com"),
  TRUST_PROXY: z.enum(["0", "1"]).default("0"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

/** The registry only exists on devnet; localnet is for development and tests. */
export const clientEnvSchema = z.object({
  NEXT_PUBLIC_SOLANA_NETWORK: z.enum(["devnet", "localnet"]).default("devnet"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;
export type SolanaNetwork = ClientEnv["NEXT_PUBLIC_SOLANA_NETWORK"];

/** An error that names the variables and never their values. */
function envError(error: z.ZodError, scope: "server" | "client", raw: RawEnv): Error {
  const names = [...new Set(error.issues.map((issue) => String(issue.path[0] ?? "unknown")))];
  const missing = names.filter((name) => raw[name] === undefined);
  return missing.length > 0
    ? new Error(`Missing ${scope} environment variable(s): ${missing.join(", ")}`)
    : new Error(`Invalid ${scope} environment variable(s): ${names.join(", ")}`);
}

export function validateServerEnv(raw: RawEnv = process.env): ServerEnv {
  for (const key of FORBIDDEN_PUBLIC_PREFIX_SECRETS) {
    if (raw[key]) throw new Error(`Forbidden public secret detected: ${key}`);
  }
  const result = serverEnvSchema.safeParse(raw);
  if (!result.success) throw envError(result.error, "server", raw);
  return result.data;
}

export function validateClientEnv(raw: RawEnv = process.env): ClientEnv {
  const result = clientEnvSchema.safeParse(raw);
  if (!result.success) throw envError(result.error, "client", raw);
  return result.data;
}

export interface SetupReport {
  /** Unsafe: the server must not start in production. */
  errors: string[];
  /** Something does not work or is weaker than it should be. */
  warnings: string[];
}

/** What is wrong with the settings of this server. Names variables, never values. */
export function checkSetup(raw: RawEnv = process.env): SetupReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const key of FORBIDDEN_PUBLIC_PREFIX_SECRETS) {
    if (raw[key]) errors.push(`${key} would send a secret to every visitor. Remove it.`);
  }
  if (raw.AUTH_SECRET) {
    const secret = authSecret.safeParse(raw.AUTH_SECRET);
    if (!secret.success) errors.push(`${secret.error.issues[0].message}. Create one with: openssl rand -base64 33`);
  }
  if (!clientEnvSchema.safeParse(raw).success) errors.push("NEXT_PUBLIC_SOLANA_NETWORK must be devnet or localnet.");

  const missing = ["DATABASE_URL", "AUTH_SECRET", "AUTH_URL"].filter((key) => !raw[key]);
  if (missing.length > 0) warnings.push(`Sign-in does not work. Not set: ${missing.join(", ")}.`);
  if (!raw.AUTH_GITHUB_ID || !raw.AUTH_GITHUB_SECRET) {
    warnings.push("Sign-in with GitHub does not work. Set AUTH_GITHUB_ID and AUTH_GITHUB_SECRET.");
  }
  if (!trustsProxy(raw)) {
    warnings.push("TRUST_PROXY is not 1. Behind a proxy or load balancer, all visitors then share one rate limit.");
  }
  if (!raw.NEXT_PUBLIC_SITE_URL) {
    warnings.push("NEXT_PUBLIC_SITE_URL is not set. The sitemap is empty and shared links have no preview image.");
  }
  return { errors, warnings };
}

/** Vercel always overwrites x-forwarded-for, so it is trusted there without a setting. */
export function trustsProxy(raw: RawEnv = process.env): boolean {
  return raw.TRUST_PROXY === "1" || (raw.TRUST_PROXY !== "0" && raw.VERCEL === "1");
}

/**
 * Where SIWS messages must point (F-08). Comes from the configured AUTH_URL, never from request
 * headers. In production AUTH_URL is required; in development it defaults to http://localhost:3000.
 */
export function siwsExpectations(raw: RawEnv = process.env): { domain: string; uri: string } {
  const configured = raw.AUTH_URL;
  if (!configured) {
    if (raw.NODE_ENV === "production") {
      throw new Error("AUTH_URL must be set in production (it defines the sign-in domain).");
    }
    return { domain: "localhost:3000", uri: "http://localhost:3000" };
  }
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error("AUTH_URL must be a valid URL.");
  }
  return { domain: url.host, uri: url.origin };
}
