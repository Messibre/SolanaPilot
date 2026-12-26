import { NETWORK, shortAddress } from "@/lib/format";
import { findProgram } from "@/lib/registry/find-program";
import { ProgramCard, renderShareImage, SHARE_IMAGE_SIZE } from "@/lib/share-image/render";
import { storedImage } from "@/lib/share-image/store";

export const alt = "The name and the address of a program in the SolanaPilot registry";
export const size = SHARE_IMAGE_SIZE;
export const contentType = "image/png";
// Needs the registry, so it is drawn when somebody asks for it.
export const dynamic = "force-dynamic";

/** The picture of the site, which is a finished file. It costs nothing to serve. */
const siteImage = () => new Response(null, { status: 307, headers: { Location: "/opengraph-image", "Cache-Control": "public, max-age=60" } });

/** The preview of one program. Only programs of the registry get one. */
export default async function Image({ params }: { params: Promise<{ programId: string }> }): Promise<Response> {
  const { programId } = await params;
  const found = await findProgram(programId);
  if (found.kind === "not_found") return new Response("Not found", { status: 404 });
  if (found.kind === "unreadable") return siteImage();
  const { programName, creator } = found.program;
  const image = await storedImage(JSON.stringify([programId, programName, creator]), async () => {
    const card = <ProgramCard name={programName} programId={programId} registeredBy={shortAddress(creator)} network={NETWORK} />;
    return Buffer.from(await (await renderShareImage(card)).arrayBuffer());
  });
  if (!image) return siteImage();
  return new Response(new Uint8Array(image), { headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" } });
}
