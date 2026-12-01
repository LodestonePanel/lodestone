import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { InviteAccept } from "@/components/invite-accept";
import { PanelShell } from "@/components/panel-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Invitation" };

const API_ORIGIN = process.env.API_URL ?? "http://localhost:3001";

type InviteInfo = {
  user: {
    username: string;
    displayName: string;
    needsAvatar: boolean;
    role: string;
  };
};

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <PanelShell>
      <Suspense fallback={<InviteSkeleton />}>
        <Invite params={params} />
      </Suspense>
    </PanelShell>
  );
}

function InviteSkeleton() {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:py-24">
      <div className="rounded-xl border bg-card p-6">
        <Skeleton className="size-12 rounded-xl" />
        <Skeleton className="mt-4 h-7 w-40" />
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="mt-2 h-4 w-2/3" />
        <Skeleton className="mt-6 h-11 w-full rounded-lg" />
      </div>
    </div>
  );
}

async function Invite({
  params,
}: {
  params: PageProps<"/invite/[token]">["params"];
}) {
  const { token } = await params;
  // Invites are anonymous: the invitee may not have a session yet, so do not
  // use the session-bound apiGet helper here.
  let info: InviteInfo | null = null;
  try {
    const response = await fetch(
      `${API_ORIGIN}/v0/invites/${encodeURIComponent(token)}`,
      { cache: "no-store" },
    );
    if (response.ok) info = (await response.json()) as InviteInfo;
  } catch {
    // The API being unreachable is treated like an invalid link.
  }

  if (!info) return <InvalidInvite />;
  return <InviteAccept token={token} user={info.user} />;
}

function InvalidInvite() {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:py-24">
      <div className="rounded-xl border bg-card p-6 text-center">
        <h1 className="text-xl font-semibold tracking-[-0.03em]">
          This invite link is invalid or has expired
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Ask an administrator to send you a new invitation.
        </p>
        <Button render={<Link href="/login" />} className="mt-6 w-full">
          Go to sign in
        </Button>
      </div>
    </div>
  );
}
