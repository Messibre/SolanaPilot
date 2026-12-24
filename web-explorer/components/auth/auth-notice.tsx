import { Notice } from "@/components/notice";
import { SignInButton } from "./header-auth";

type SearchParams = Record<string, string | string[] | undefined>;

function noticeText(params: SearchParams): string | null {
  if (params.auth_error === "true") return "Sign-in did not complete. Please try again.";
  if (params.signed_out === "unlinked") {
    return "You removed the sign-in method you were signed in with, so you are signed out. Sign in with another one.";
  }
  if (params.auth_required === "true") return "Please sign in to view that page.";
  return null;
}

/** Why somebody was sent to the home page, with the way on. */
export function AuthNotice({ params }: { params: SearchParams }) {
  const text = noticeText(params);
  if (!text) return null;
  return (
    <Notice role="alert" isError={params.auth_error === "true"} className="mt-6 flex flex-wrap items-center justify-between gap-3">
      <p>{text}</p>
      <SignInButton />
    </Notice>
  );
}
