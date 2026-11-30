import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PluginManager } from "@/components/plugins/plugin-manager";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import type { ServerResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Plugins" };

type Route = { params: Promise<{ id: string }> };

export default function PluginsPage({ params }: Route) {
  return (
    <Suspense fallback={<PluginsSkeleton />}>
      <PluginsView params={params} />
    </Suspense>
  );
}

function PluginsSkeleton() {
  return (
    <div className="p-4 sm:p-6">
      <Skeleton className="h-8 w-28" />
      <Skeleton className="mt-2 h-4 w-64" />
      <div className="mt-7">
        <Skeleton className="h-9 w-56 rounded-lg" />
        <div className="mt-4 grid gap-2">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

async function PluginsView({ params }: { params: Route["params"] }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const data = await apiGet<ServerResponse>(`/v0/servers/${id}`);
  if (data?.server.kind !== "minecraft") notFound();

  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <h1 className="text-xl font-semibold tracking-[-0.03em]">Plugins</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Find and manage plugins for {data.server.name}.
      </p>
      <PluginManager
        serverId={data.server.id}
        serverSoftware={data.server.software}
      />
    </div>
  );
}
