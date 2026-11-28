import type { Metadata } from "next";
import { Suspense } from "react";
import { ServerActivity } from "@/components/server-activity";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Activity" };

export default function ServerActivityPage({
  params,
}: PageProps<"/dashboard/servers/[id]/activity">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-3" aria-busy>
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      }
    >
      <Activity params={params} />
    </Suspense>
  );
}

async function Activity({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]/activity">["params"];
}) {
  const { id } = await params;
  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <ServerActivity serverId={Number(id)} />
    </div>
  );
}
