import { NETWORK, shortAddress } from "@/lib/format";
import { findProgram } from "@/lib/registry/find-program";
import { ProgramCard, renderShareImage, SHARE_IMAGE_SIZE, SiteCard } from "@/lib/share-image/render";

export const alt = "The name and the address of a program in the SolanaPilot registry";
export const size = SHARE_IMAGE_SIZE;
export const contentType = "image/png";
// Needs the registry, so it is drawn when somebody asks for it.
export const dynamic = "force-dynamic";

const cacheFor = (seconds: number) => ({ "Cache-Control": `public, max-age=${seconds}` });

/** The preview of one program. Only programs of the registry get one. */
export default async function Image({ params }: { params: Promise<{ programId: string }> }): Promise<Response> {
  const { programId } = await params;
  const found = await findProgram(programId);
  if (found.kind === "not_found") return new Response("Not found", { status: 404 });
  if (found.kind === "unreadable") return renderShareImage(<SiteCard network={NETWORK} />, cacheFor(60));
  const { program } = found;
  return renderShareImage(
    <ProgramCard name={program.programName} programId={program.programId} registeredBy={shortAddress(program.creator)} network={NETWORK} />,
    cacheFor(3600),
  );
}
