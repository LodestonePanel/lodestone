import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Players } from "@/components/players";
import { PageSkeleton } from "@/components/state-views";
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
  return <PageSkeleton rows={3} />;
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
