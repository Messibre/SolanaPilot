import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { SignInButton } from "@/components/auth/header-auth";
import { StaleNotice } from "@/components/notice";
import { Message, NoRegistry } from "@/components/registry/message";
import { ProgramTable } from "@/components/registry/program-table";
import { PageHeader } from "@/components/site/page-header";
import { buttonClass } from "@/components/ui/button";
import { programsForUser } from "@/lib/registry/server";
import { NOINDEX, START_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "My Programs",
  description: "Programs registered in the SolanaPilot registry by the wallets linked to your account.",
  robots: NOINDEX,
};

// Depends on the session: rendered per request.
export const dynamic = "force-dynamic";

function SignedOut() {
  return (
    <Message title="You are not signed in" action={<SignInButton variant="main" />}>
      Sign in with a Solana wallet to see the programs registered by that wallet. You sign a message. No transaction is sent, and it costs nothing.
    </Message>
  );
}

function NoWallet() {
  return (
    <Message
      title="No Solana wallet is linked"
      action={
        <Link href="/profile" className={buttonClass("main")}>
          Link a wallet
        </Link>
      }
    >
      Programs belong to wallets, and your account has none yet. Link the wallet that you deploy with.
    </Message>
  );
}

function NoPrograms({ hasMany }: { hasMany: boolean }) {
  return (
    <Message
      title={`No programs registered by your linked wallet${hasMany ? "s" : ""} yet`}
      action={
        <>
          <a href={START_URL} className={buttonClass()}>
            How to build one
          </a>
          <Link href="/profile" className={buttonClass()}>
            Link another wallet
          </Link>
        </>
      }
    >
      SolanaPilot adds a program to the registry after a deploy, when you agree. Did you deploy with another wallet? Then link that one.
    </Message>
  );
}

async function MyPrograms({ userId }: { userId: string }) {
  const { wallets, registry } = await programsForUser(userId);
  if (wallets.length === 0) return <NoWallet />;
  if (!registry.ok) return <NoRegistry code={registry.code} retryHref="/programs" />;
  return (
    <>
      {registry.isStale && (
        <div className="mb-6">
          <StaleNotice readAt={registry.readAt} />
        </div>
      )}
      {registry.entries.length === 0 ? (
        <NoPrograms hasMany={wallets.length > 1} />
      ) : (
        <ProgramTable programs={registry.entries} label="Your programs" />
      )}
    </>
  );
}

export default async function MyProgramsPage() {
  const session = await auth();
  const userId = session?.user?.id;
  return (
    <div className="wrap">
      <PageHeader title="My Programs">What your wallets have registered. Only you see this page. The programs themselves are public.</PageHeader>
      {userId ? <MyPrograms userId={userId} /> : <SignedOut />}
    </div>
  );
}
