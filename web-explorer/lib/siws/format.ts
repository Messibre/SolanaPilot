/**
 * Client-safe SIWS (Sign-In with Solana) message helpers: pure string formatting and parsing.
 * MUST NOT import the database, Node `crypto`, `tweetnacl` or anything server-only (F-14);
 * `format.test.ts` enforces this.
 */

/**
 * The first line a person reads in their wallet. The server requires the exact text, so a signature
 * made to sign in cannot be used to link a wallet, and one made to link counts for one account only.
 */
export const SIGN_IN_STATEMENT = "Sign in to SolanaPilot Explorer with your Solana account.";
export const linkStatement = (userId: string): string => `Link this wallet to SolanaPilot Explorer account ${userId}.`;

export interface SiwsMessageData {
  domain: string;
  address: string;
  statement?: string;
  uri: string;
  version?: string;
  chainId?: string;
  nonce: string;
  issuedAt: string;
  expirationTime?: string;
}

/**
 * Formats a SIWS message following the Sign-In with Solana standard structure.
 */
export function formatSiwsMessage(data: SiwsMessageData): string {
  const lines: string[] = [
    `${data.domain} wants you to sign in with your Solana account:`,
    data.address,
    "",
  ];

  if (data.statement) {
    lines.push(data.statement, "");
  }

  lines.push(`URI: ${data.uri}`);
  lines.push(`Version: ${data.version ?? "1"}`);
  if (data.chainId) {
    lines.push(`Chain ID: ${data.chainId}`);
  }
  lines.push(`Nonce: ${data.nonce}`);
  lines.push(`Issued At: ${data.issuedAt}`);
  if (data.expirationTime) {
    lines.push(`Expiration Time: ${data.expirationTime}`);
  }

  return lines.join("\n");
}

/**
 * Parses raw text into a SiwsMessageData object.
 */
export function parseSiwsMessage(text: string): SiwsMessageData | null {
  const lines = text.split("\n");
  if (lines.length < 5) {
    return null;
  }

  const headerMatch = lines[0].match(/^(.*) wants you to sign in with your Solana account:$/);
  if (!headerMatch) {
    return null;
  }

  const domain = headerMatch[1].trim();
  const address = lines[1].trim();

  let statement: string | undefined;
  let uri = "";
  let version = "1";
  let chainId: string | undefined;
  let nonce = "";
  let issuedAt = "";
  let expirationTime: string | undefined;

  for (let i = 2; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith("URI: ")) {
      uri = line.substring(5).trim();
    } else if (line.startsWith("Version: ")) {
      version = line.substring(9).trim();
    } else if (line.startsWith("Chain ID: ")) {
      chainId = line.substring(10).trim();
    } else if (line.startsWith("Nonce: ")) {
      nonce = line.substring(7).trim();
    } else if (line.startsWith("Issued At: ")) {
      issuedAt = line.substring(11).trim();
    } else if (line.startsWith("Expiration Time: ")) {
      expirationTime = line.substring(17).trim();
    } else if (!statement && !line.includes(": ")) {
      statement = line;
    }
  }

  if (!domain || !address || !uri || !nonce || !issuedAt) {
    return null;
  }

  return {
    domain,
    address,
    statement,
    uri,
    version,
    chainId,
    nonce,
    issuedAt,
    expirationTime,
  };
}
