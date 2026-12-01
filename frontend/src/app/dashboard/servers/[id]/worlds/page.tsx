import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/state-views";
import { Worlds } from "@/components/worlds";

export const metadata: Metadata = { title: "Worlds" };

export default function ServerWorldsPage({
  params,
}: PageProps<"/dashboard/servers/[id]/worlds">) {
  return (
    <Suspense fallback={<WorldsSkeleton />}>
      <WorldsRoute params={params} />
    </Suspense>
  );
}

function WorldsSkeleton() {
  return <PageSkeleton rows={3} />;
}

async function WorldsRoute({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]/worlds">["params"];
}) {
  const { id } = await params;
  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <Worlds serverId={Number(id)} />
    </div>
  );
}
