import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { linkIdentity, prismaAccountLinkDb } from "@/lib/accounts";
import { verifySiwsMessage, defaultNonceStore } from "@/lib/siws";
import { siwsExpectations } from "@/lib/env";
import { accountRateLimiter, enforceRateLimit } from "@/lib/http";

const linkSolanaSchema = z.object({
  provider: z.literal("solana"),
  message: z.string().min(1, "SIWS message is required"),
  signature: z.string().min(1, "Signature is required"),
});

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, accountRateLimiter);
  if (limited) return limited;

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = linkSolanaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { message, signature } = parsed.data;

  // Re-prove ownership. Domain/URI come from AUTH_URL, never from request headers (F-08).
  const expected = siwsExpectations();

  const verifyResult = await verifySiwsMessage({
    message,
    signature,
    expectedDomain: expected.domain,
    expectedUri: expected.uri,
    nonceStore: defaultNonceStore,
  });

  if (!verifyResult.ok) {
    return NextResponse.json(
      { error: `Proof of ownership failed: ${verifyResult.error}` },
      { status: 400 }
    );
  }

  const result = await linkIdentity(prismaAccountLinkDb, {
    userId,
    provider: "solana",
    providerAccountId: verifyResult.data.address,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.code === "conflict" ? 409 : 400 },
    );
  }

  return NextResponse.json({ success: true, address: verifyResult.data.address });
}
