import type { Metadata } from "next";
import Link from "next/link";
import { SearchForm } from "@/components/registry/search-form";
import { PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="wrap">
      <PageHeader title="Page not found">There is nothing at this address. The link may be old or have a typing mistake. Are you looking for a program?</PageHeader>
      <div className="max-w-2xl">
        <SearchForm isMain />
        <p className="mt-6">
          <Link href="/" className="link inline-block py-2">
            Go to the home page
          </Link>
        </p>
      </div>
    </div>
  );
}
