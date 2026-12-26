import { headers } from "next/headers";
import { serializeJsonLd } from "@/lib/site/json-ld";

/** Structured data for search engines. serializeJsonLd escapes what strangers wrote. */
export async function JsonLd({ data }: { data: Record<string, unknown> }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <script type="application/ld+json" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
