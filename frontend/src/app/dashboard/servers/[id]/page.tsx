"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Boxes,
  Cpu,
  HardDrive,
  Loader2,
  MemoryStick,
  Plug,
  RefreshCw,
  Terminal,
} from "lucide-react";

import { statusConfig } from "@/components/server-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServer, getServerLogs, getServerStats } from "@/lib/api";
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

export default function ServerPage() {
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const loaded = useRef(false);
  const consoleRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const [serverData, statsData, logsData] = await Promise.all([
        getServer(id),
        getServerStats(id),
        getServerLogs(id),
      ]);
      setServer(serverData);
      setStats(statsData);
      setLogs(logsData.lines);
      setNotFound(false);
      loaded.current = true;
    } catch {
      if (!loaded.current) setNotFound(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (consoleRef.current && logs.length > 0) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [logs]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="flex h-60 items-center justify-center">
          <Loader2 className="size-8 animate-spin text-muted-foreground motion-reduce:animate-none" />
        </div>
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

  const status = statusConfig[server.status] ?? statusConfig.unknown;
  const software = server.software
    ? server.software.charAt(0).toUpperCase() + server.software.slice(1)
    : server.image;
  const cpu = stats?.cpuPercent ?? 0;
  const ramUsed = stats?.memoryUsedMib ?? 0;
  const ramLimit = stats?.memoryLimitMib ?? 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" nativeButton={false} render={<Link href="/dashboard" />}>
          <ArrowLeft data-icon="inline-start" />
          Dashboard
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setRefreshing(true);
            void refresh();
          }}
          disabled={refreshing}
        >
          {refreshing ? (
            <Loader2 className="animate-spin motion-reduce:animate-none" />
          ) : (
            <RefreshCw />
          )}
          Refresh
        </Button>
      </div>

      <Card className="mt-8 gap-0 py-0">
        <div className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-pixel text-3xl leading-none tracking-tight sm:text-4xl">
              {server.name}
            </h1>
            <Badge variant={status.badgeVariant} className="gap-1.5 font-mono text-[11px]">
              <span aria-hidden className={cn("size-1.5 rounded-full", status.dotClass)} />
              {status.label}
            </Badge>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {server.description || "No description"}
          </p>
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Boxes className="size-3.5" />
              {software}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Plug className="size-3.5" />
              {server.address ?? "0.0.0.0"}:{server.port}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Terminal className="size-3.5" />
              {server.id}
            </span>
          </p>
        </div>

        <div className="grid gap-3 border-t border-border/70 p-4 sm:grid-cols-3 sm:p-6">
          <StatTile
            icon={<Cpu className="size-4" />}
            label="CPU"
            value={`${cpu.toFixed(1)}%`}
            hint="Live container usage"
          />
          <StatTile
            icon={<MemoryStick className="size-4" />}
            label="RAM"
            value={formatMib(ramUsed)}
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

      <Card className="mt-6 gap-0 py-0">
        <div className="flex items-center gap-2 border-b border-border/70 p-4 sm:p-6">
          <Terminal className="size-4 text-muted-foreground" />
          <h2 className="font-medium">Console</h2>
          <span className="ml-auto font-mono text-[11px] text-muted-foreground">
            last {logs.length} lines
          </span>
        </div>
        <div
          ref={consoleRef}
          className="max-h-96 overflow-auto bg-black p-4 font-mono text-xs leading-relaxed text-zinc-100 sm:p-6"
        >
          {logs.length === 0 ? (
            <p className="text-zinc-500">No console output yet.</p>
          ) : (
            logs.map((line, index) => (
              <p key={index} className="whitespace-pre-wrap break-all">
                {line || "\u00a0"}
              </p>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
