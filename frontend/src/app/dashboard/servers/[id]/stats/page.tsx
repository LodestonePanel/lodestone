"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { ArrowLeft, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getServer, getServerStats } from "@/lib/api";
import type { Server, ServerStats } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_POINTS = 60; // ~3 minutes at 3s intervals
const POLL_INTERVAL = 3_000;

type HistoryPoint = {
  t: number;
  cpu: number;
  memory: number;
  disk: number;
};

function formatMib(value: number): string {
  if (value >= 1024) return `${(value / 1024).toFixed(1)} GiB`;
  if (value >= 10) return `${Math.round(value)} MiB`;
  return `${value.toFixed(1)} MiB`;
}

function timestamp(): number {
  return Date.now();
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function UsageChart({
  label,
  value,
  hint,
  dataKey,
  data,
  color,
  formatTick,
  reference,
  maxY,
}: {
  label: string;
  value: string;
  hint?: string;
  dataKey: keyof HistoryPoint;
  data: HistoryPoint[];
  color: string;
  formatTick: (value: number) => string;
  reference?: number;
  maxY: number;
}) {
  const empty = data.length === 0;
  const endTime = data.length > 0 ? data[data.length - 1].t : timestamp();

  return (
    <div className="min-w-0 rounded-xl border bg-card/40 p-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="truncate font-mono text-sm font-medium tabular-nums">{value}</span>
      </div>
      {hint && <p className="-mt-2 mb-2 font-mono text-[11px] text-muted-foreground/70">{hint}</p>}

      <div className="relative">
        <div
          className="relative min-w-0 cursor-crosshair touch-pan-y"
          style={{ height: empty ? 144 : 160 }}
        >
          {!empty ? (
            <ResponsiveContainer width="100%" height={160}>
              <AreaChart data={data} margin={{ top: 4, right: 4, left: 52, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={[endTime - 60_000, endTime]}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={36}
                  tick={{ fontSize: 10 }}
                  tickFormatter={formatTime}
                  allowDataOverflow
                />
                <YAxis
                  type="number"
                  domain={[0, maxY]}
                  tickLine={false}
                  axisLine={false}
                  width={52}
                  tick={{ fontSize: 10 }}
                  tickFormatter={formatTick}
                  allowDataOverflow
                />
                {reference != null && reference > 0 && (
                  <CartesianGrid
                    horizontal
                    vertical={false}
                    strokeDasharray="4 4"
                    stroke="var(--color-current)"
                    strokeWidth={1}
                    y={reference}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey={dataKey}
                  stroke={color}
                  strokeWidth={2}
                  fill={color}
                  fillOpacity={0.12}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-40 w-full items-center justify-center rounded-lg bg-muted/30">
              <span className="text-xs text-muted-foreground">Waiting for data…</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const COLORS = {
  cpu: "oklch(0.72 0.17 160)", // green
  memory: "oklch(0.7 0.15 250)", // blue
  disk: "oklch(0.75 0.15 80)", // amber
};

export default function StatsPage() {
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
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
      const next = await getServerStats(id);
      setStats(next);
      setHistory((points) =>
        [
          ...points,
          {
            t: timestamp(),
            cpu: next.cpuPercent,
            memory: next.memoryUsedMib,
            disk: next.diskUsedMib,
          },
        ].slice(-MAX_POINTS),
      );
    } catch {
      // Keep the last known values.
    } finally {
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_INTERVAL);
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

  const ramLimit = stats?.memoryLimitMib ?? 0;
  const cpuMax = Math.max(100, Math.ceil((stats?.cpuPercent ?? 0) / 10) * 10);
  const memMax = ramLimit > 0 ? Math.max(ramLimit, stats?.memoryUsedMib ?? 0) * 1.2 : 1024;
  const diskMax = Math.max(stats?.diskUsedMib ?? 0, 1) * 1.2;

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
              <div className="mb-3 flex justify-end">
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
                          refreshing ? "size-4 animate-spin motion-reduce:animate-none" : "size-4"
                        }
                      />
                    </TooltipTrigger>
                    <TooltipContent>Refresh</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <UsageChart
                  label="CPU"
                  value={`${(stats?.cpuPercent ?? 0).toFixed(1)}%`}
                  dataKey="cpu"
                  data={history}
                  color={COLORS.cpu}
                  formatTick={(v) => `${v.toFixed(0)}%`}
                  maxY={cpuMax}
                />
                <UsageChart
                  label="RAM"
                  value={formatMib(stats?.memoryUsedMib ?? 0)}
                  hint={ramLimit > 0 ? `of ${formatMib(ramLimit)}` : "No limit reported"}
                  dataKey="memory"
                  data={history}
                  color={COLORS.memory}
                  formatTick={formatMib}
                  reference={ramLimit}
                  maxY={memMax}
                />
                <div className="lg:col-span-2">
                  <UsageChart
                    label="Disk"
                    value={formatMib(stats?.diskUsedMib ?? 0)}
                    hint="Writable layer"
                    dataKey="disk"
                    data={history}
                    color={COLORS.disk}
                    formatTick={formatMib}
                    maxY={diskMax}
                  />
                </div>
              </div>

              <p className="mt-3 font-mono text-[11px] text-muted-foreground/70">
                Updates every 3 seconds · last {MAX_POINTS} samples
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
