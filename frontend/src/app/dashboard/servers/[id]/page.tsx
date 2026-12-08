"use client";

import { ArrowLeft, Boxes, Cpu, HardDrive, MemoryStick, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { ServerConsole } from "@/components/server-console";
import { ServerIdentity } from "@/components/server-identity";
import { ServerLiveProvider } from "@/components/server-live";
import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServer, getServerStats } from "@/lib/api";
import type { Server, ServerStats } from "@/lib/types";

export const dynamic = "force-dynamic";

function formatMib(value: number): string {
  if (value >= 1024) return `${(value / 1024).toFixed(1)} GiB`;
  if (value >= 10) return `${Math.round(value)} MiB`;
  return `${value.toFixed(1)} MiB`;
}

function StatTile({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border p-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="truncate font-mono text-sm font-medium">{value}</p>
        {hint && <p className="truncate text-[11px] text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

function UsagePanel({ serverId }: { serverId: string }) {
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStats(await getServerStats(serverId));
    } catch {
      // Keep the last known values.
    } finally {
      setRefreshing(false);
    }
  }, [serverId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const ramLimit = stats?.memoryLimitMib ?? 0;

  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 p-4 sm:px-6">
        <h2 className="font-medium">Usage</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => {
            setRefreshing(true);
            void refresh();
          }}
          disabled={refreshing}
          aria-label="Refresh usage"
        >
          <RefreshCw className={refreshing ? "animate-spin motion-reduce:animate-none" : ""} />
        </Button>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-6">
        <StatTile
          icon={<Cpu className="size-4" />}
          label="CPU"
          value={`${(stats?.cpuPercent ?? 0).toFixed(1)}%`}
          hint="Live container usage"
        />
        <StatTile
          icon={<MemoryStick className="size-4" />}
          label="RAM"
          value={formatMib(stats?.memoryUsedMib ?? 0)}
          hint={ramLimit > 0 ? `of ${formatMib(ramLimit)}` : "No limit reported"}
        />
        <StatTile
          icon={<HardDrive className="size-4" />}
          label="Disk"
          value={formatMib(stats?.diskUsedMib ?? 0)}
          hint="Writable layer"
        />
      </div>
    </Card>
  );
}

function DetailsCard({ server }: { server: Server }) {
  const details = [
    ["Software", server.software || "Custom image"],
    ["Image", server.imageName || server.image],
    ["Service", server.serviceKey],
    ["Node", server.nodeName || server.nodeId || "local"],
    ["Address", `${server.address || "0.0.0.0"}:${server.port}`],
    ["Server ID", server.id],
  ];

  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center gap-2 border-b border-border/70 p-4 sm:px-6">
        <Boxes className="size-4 text-muted-foreground" />
        <h2 className="font-medium">Details</h2>
      </div>
      <dl className="grid gap-x-6 gap-y-4 p-4 text-xs sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
        {details.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="truncate font-mono text-sm font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export default function ServerPage() {
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    getServer(id)
      .then((data) => {
        if (active) setServer(data);
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="flex h-[calc(100dvh-3rem)] min-h-[32rem] items-center justify-center">
        <span className="size-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent motion-reduce:animate-none" />
      </div>
    );
  }

  if (notFound || !server) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <Button variant="ghost" nativeButton={false} render={<Link href="/dashboard" />}>
          <ArrowLeft data-icon="inline-start" />
          Dashboard
        </Button>
        <div className="py-12 text-center">
          <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">
            Server not found
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            The server <code className="font-mono">{id}</code> does not exist.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ServerLiveProvider initialServer={server}>
      <main data-server-layout className="flex h-[calc(100dvh-3rem)] min-h-[32rem] flex-col">
        <div className="flex min-h-0 flex-1">
          <ServerSidebar server={server} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="shrink-0 border-b bg-background/95 md:hidden">
              <ServerTabs />
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <div className="flex min-h-full flex-col gap-4 p-4 sm:p-6">
                <section
                  id="console"
                  className="flex min-h-[26rem] flex-1 scroll-mt-4 flex-col gap-4"
                >
                  <ServerIdentity />
                  <div className="min-h-[24rem] flex-1">
                    <ServerConsole />
                  </div>
                </section>
                <section id="stats" className="scroll-mt-4">
                  <UsagePanel serverId={server.id} />
                </section>
                <section id="details" className="scroll-mt-4">
                  <DetailsCard server={server} />
                </section>
              </div>
            </div>
          </div>
        </div>
      </main>
    </ServerLiveProvider>
  );
}
