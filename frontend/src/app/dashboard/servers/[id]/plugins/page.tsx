import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PluginManager } from "@/components/plugins/plugin-manager";
import { PageSkeleton } from "@/components/state-views";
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
  return <PageSkeleton rows={3} />;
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
