import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Players } from "@/components/players";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import type { PlayersResponse, ServerResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Players" };

type Route = { params: Promise<{ id: string }> };

export default function PlayersPage({ params }: Route) {
  return (
    <Suspense fallback={<PlayersSkeleton />}>
      <PlayersView params={params} />
    </Suspense>
  );
}

function PlayersSkeleton() {
  return (
    <div className="p-4 sm:p-6">
      <Skeleton className="h-8 w-32" />
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-32 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

async function PlayersView({ params }: { params: Route["params"] }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [data, server] = await Promise.all([
    apiGet<PlayersResponse>(`/v0/servers/${id}/players`),
    apiGet<ServerResponse>(`/v0/servers/${id}`),
  ]);
  if (!server) notFound();

  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <Players
        serverId={server.server.id}
        serverName={server.server.name}
        canCommand={
          server.permissions === undefined ||
          server.permissions.includes("console_command")
        }
        initial={data ?? { online: [], known: [] }}
      />
    </div>
  );
}
