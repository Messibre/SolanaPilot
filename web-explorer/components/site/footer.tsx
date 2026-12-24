import { AddressPlate } from "@/components/address";
import { NETWORK, getSolanaExplorerUrl } from "@/lib/format";
import idl from "@/lib/idl.json";
import { REPOSITORY_URL } from "@/lib/site";

export function Footer() {
  return (
    <footer className="mt-16 border-t border-border pb-24 md:mt-24 md:pb-12">
      <div className="wrap grid gap-8 pt-8 text-sm text-text-muted lg:grid-cols-[1fr_auto] lg:gap-16">
        <div className="max-w-[60ch] space-y-3">
          <p>
            SolanaPilot works on Solana {NETWORK} only, a test network. Nothing here is worth real money. Names, descriptions and
            numbers in the registry come from the people who registered the programs.
          </p>
          <p>
            <a href={REPOSITORY_URL} className="link inline-block py-1">
              Source code on GitHub
            </a>
          </p>
        </div>
        <div className="space-y-2">
          <p>
            The registry is a program too.{" "}
            <a href={getSolanaExplorerUrl(idl.address)} className="link inline-block py-1">
              See it on Solana Explorer
            </a>
          </p>
          <AddressPlate address={idl.address} label="registry address" size="small" />
        </div>
      </div>
    </footer>
  );
}
