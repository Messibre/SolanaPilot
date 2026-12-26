import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { linkIdentity, prismaAccountLinkDb } from "@/lib/accounts";
import { verifyBrowserSignature } from "@/lib/siws/browser";
import { linkStatement } from "@/lib/siws/format";
import { accountRateLimiter, enforceRateLimit, isSameOrigin, readJson } from "@/lib/http";

const linkSolanaSchema = z.object({
  provider: z.literal("solana"),
  message: z.string().min(1),
  signature: z.string().min(1),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const limited = await enforceRateLimit(request, accountRateLimiter);
  if (limited) return limited;

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = linkSolanaSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "The request is not valid." },
      { status: 400 }
    );
  }

  const { message, signature } = parsed.data;

  // Re-prove ownership, for this account only.
  const verifyResult = await verifyBrowserSignature(message, signature, linkStatement(userId));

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
