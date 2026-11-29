import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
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
  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <Skeleton className="h-8 w-40" />
      <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-72 rounded-xl" />
        ))}
      </div>
    </div>
  );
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
