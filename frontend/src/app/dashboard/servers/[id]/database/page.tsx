import type { Metadata } from "next";
import { Suspense } from "react";
import { ServerDatabase } from "@/components/server-database";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Database" };

export default function ServerDatabasePage({
  params,
}: PageProps<"/dashboard/servers/[id]/database">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-3 p-4 sm:p-6" aria-busy>
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      }
    >
      <Database params={params} />
    </Suspense>
  );
}

async function Database({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]/database">["params"];
}) {
  const { id } = await params;
  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <ServerDatabase serverId={Number(id)} />
    </div>
  );
}
