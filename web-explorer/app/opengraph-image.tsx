import { NETWORK } from "@/lib/format";
import { renderShareImage, SHARE_IMAGE_SIZE, SiteCard } from "@/lib/share-image/render";

export const alt = "From an idea to a Solana program";
export const size = SHARE_IMAGE_SIZE;
export const contentType = "image/png";

/** The preview of the site when somebody shares it. Drawn once, while the site is built. */
export default function Image(): Promise<Response> {
  return renderShareImage(<SiteCard network={NETWORK} />);
}
