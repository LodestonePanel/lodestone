"use client";

import { ArrowLeft, Cpu, HardDrive, MemoryStick, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { statusConfig } from "@/components/server-card";
import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getServer, getServerStats } from "@/lib/api";
import type { Server, ServerStats } from "@/lib/types";
import { cn } from "@/lib/utils";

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
    <div className="flex items-center gap-3 rounded-xl border bg-card/40 p-4">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[11px] text-muted-foreground">{label}</p>
        <p className="truncate font-mono text-sm font-medium">{value}</p>
        {hint && <p className="truncate font-mono text-[11px] text-muted-foreground/70">{hint}</p>}
      </div>
    </div>
  );
}

export default function StatsPage() {
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    getServer(id)
      .then((data) => {
        if (active) setServer(data);
      })
      .catch(() => {
        if (active) setNotFound(true);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const refresh = useCallback(async () => {
    try {
      setStats(await getServerStats(id));
    } catch {
      // Keep the last known values.
    } finally {
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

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

  const status = statusConfig[server.status] ?? statusConfig.unknown;
  const ramLimit = stats?.memoryLimitMib ?? 0;

  return (
    <main data-server-layout className="flex h-[calc(100dvh-3rem)] min-h-[32rem] flex-col">
      <div className="flex min-h-0 flex-1">
        <ServerSidebar server={server} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 border-b bg-background/95 md:hidden">
            <ServerTabs />
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <div className="flex min-h-full flex-col p-4 sm:p-6">
              <section className="flex min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-background">
                  <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
                    <div className="flex items-center gap-2">
                      <span aria-hidden className={cn("size-1.5 rounded-full", status.dotClass)} />
                      <span className="font-mono text-xs font-medium text-muted-foreground">
                        stats
                      </span>
                      <span className="hidden text-xs text-muted-foreground/70 sm:inline">
                        {server.name}
                      </span>
                    </div>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7 text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                setRefreshing(true);
                                void refresh();
                              }}
                              disabled={refreshing}
                              aria-label="Refresh usage"
                            />
                          }
                        >
                          <RefreshCw
                            className={
                              refreshing ? "animate-spin motion-reduce:animate-none" : "size-4"
                            }
                          />
                        </TooltipTrigger>
                        <TooltipContent>Refresh</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>

                  <div className="flex-1 p-4 sm:p-6">
                    <div className="grid gap-3 sm:grid-cols-3">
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
                    <p className="mt-4 font-mono text-[11px] text-muted-foreground/70">
                      Refreshes every 5 seconds
                    </p>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
