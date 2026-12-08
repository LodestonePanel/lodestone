"use client";

import { Cpu, HardDrive, MemoryStick, RefreshCw } from "lucide-react";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getServerStats } from "@/lib/api";
import type { ServerStats } from "@/lib/types";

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

export default function StatsPage() {
  const params = useParams();
  const id = params.id as string;
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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

  const ramLimit = stats?.memoryLimitMib ?? 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground font-mono text-sm font-semibold ring-1 ring-foreground/5">
            ⚡
          </span>
          <div>
            <h1 className="font-pixel text-3xl leading-none tracking-tight sm:text-4xl">Stats</h1>
            <p className="mt-1 text-sm text-muted-foreground">Live resource usage</p>
          </div>
        </div>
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

      <Card className="gap-0 py-0">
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
    </div>
  );
}
