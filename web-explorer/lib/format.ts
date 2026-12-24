/** Text and links for the pages. Works in the browser and on the server. */

/** Fixed when the site is built. lib/solana.ts checks that the RPC really is this network. */
export const NETWORK = process.env.NEXT_PUBLIC_SOLANA_NETWORK === "localnet" ? "localnet" : "devnet";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const count = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

export function formatRelativeTime(dateString: string, now: number = Date.now()): string {
  const diff = now - new Date(dateString).getTime();
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) return count(Math.floor(diff / MINUTE), "minute");
  if (diff < DAY) return count(Math.floor(diff / HOUR), "hour");
  if (diff < 7 * DAY) return count(Math.floor(diff / DAY), "day");
  return formatDate(dateString);
}

/** "13 Nov 2025". The day in UTC, so the server and every visitor see the same text. */
export function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "13 Nov 2025, 03:13 UTC" */
export function formatDateTime(dateString: string): string {
  const time = new Date(dateString).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return `${formatDate(dateString)}, ${time} UTC`;
}

/** The short form for lists: "HsgU…DpXa". */
export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/** Groups of four, so that two addresses can be compared by eye. */
export function addressGroups(address: string): string[] {
  return address.match(/.{1,4}/gu) ?? [];
}

export function getSolanaExplorerUrl(address: string): string {
  const cluster = NETWORK === "devnet" ? "cluster=devnet" : `cluster=custom&customUrl=${encodeURIComponent("http://127.0.0.1:8899")}`;
  return `https://explorer.solana.com/address/${address}?${cluster}`;
}

/** "1.2.3" and "v1.2.3" both render as "v1.2.3". */
export function formatVersion(version: string): string {
  const v = version.trim();
  if (!v) return "";
  return /^v/i.test(v) ? `v${v.slice(1)}` : `v${v}`;
}
