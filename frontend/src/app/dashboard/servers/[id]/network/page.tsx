import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ServerNetworkPanel } from "@/components/server-network-panel";
import { SessionExpired } from "@/components/session-expired";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import type { ServerResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Network" };

type Route = PageProps<"/dashboard/servers/[id]/network">;

export default function ServerNetworkPage({ params }: Route) {
  return (
    <Suspense
      fallback={<Skeleton className="h-96 w-full max-w-2xl rounded-xl" />}
    >
      <Network params={params} />
    </Suspense>
  );
}

async function Network({ params }: { params: Route["params"] }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const data = await apiGet<ServerResponse>(`/v0/servers/${id}`);
  if (!data) return <SessionExpired />;

  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <ServerNetworkPanel
        server={data.server}
        canManage={data.permissions === undefined}
      />
    </div>
  );
}
