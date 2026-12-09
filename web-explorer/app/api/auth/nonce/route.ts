import { nonceRateLimiter } from "@/lib/http";
import { defaultNonceStore } from "@/lib/siws";
import { createNonceHandler } from "@/lib/siws/nonce-handler";

export const dynamic = "force-dynamic";

export const GET = createNonceHandler({ store: defaultNonceStore, limiter: nonceRateLimiter });
