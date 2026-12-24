import Link from "next/link";
import { SearchForm } from "@/components/registry/search-form";
import { PageHeader } from "@/components/site/page-header";
import { NETWORK } from "@/lib/format";

export default function ProgramNotFound() {
  return (
    <div className="wrap">
      <PageHeader title="Program not found">
        The registry on {NETWORK} has no program with this ID. The link may be cut off, or the person who registered the program removed the entry.
      </PageHeader>
      <div className="max-w-2xl">
        <SearchForm isMain />
        <p className="mt-6">
          <Link href="/explorer" className="link inline-block py-2">
            Show all programs
          </Link>
        </p>
      </div>
    </div>
  );
}
