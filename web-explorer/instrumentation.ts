import { checkSetup } from "@/lib/env";

/** Runs once when the server starts. An unsafe production setup stops the start, a weak one is logged. */
export function register(): void {
  if (process.env.NODE_ENV !== "production") return;
  const { errors, warnings } = checkSetup();
  for (const warning of warnings) console.warn(`[setup] WARNING: ${warning}`);
  if (errors.length > 0) throw new Error(`[setup] The server did not start. ${errors.join(" ")}`);
}
