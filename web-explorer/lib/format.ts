/** Text and links for the pages. Works in the browser and on the server. */

/** Fixed when the site is built. lib/solana.ts checks that the RPC really is this network. */
export const NETWORK = process.env.NEXT_PUBLIC_SOLANA_NETWORK === "localnet" ? "localnet" : "devnet";

export function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function truncateAddress(address: string, chars = 4): string {
  if (address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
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
