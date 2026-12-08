"use client";

import {
  ArrowLeft,
  Boxes,
  Layers,
  Play,
  Plug,
  RotateCw,
  Server as ServerIcon,
  Square,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ServerAvatar } from "@/components/server-avatar";
import { useServerLive, type PowerAction } from "@/components/server-live";
import { statusConfig } from "@/components/server-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate font-mono text-sm font-medium">{children}</dd>
      </div>
    </div>
  );
}

const actions: { action: PowerAction; label: string; icon: LucideIcon }[] = [
  { action: "start", label: "Start", icon: Play },
  { action: "restart", label: "Restart", icon: RotateCw },
  { action: "stop", label: "Stop", icon: Square },
];

/** Identity and power controls - placed above the console. */
export function ServerIdentity() {
  const { server, pending, error, power } = useServerLive();
  const status = statusConfig[server.status] ?? statusConfig.unknown;
  const software = server.software
    ? server.software.charAt(0).toUpperCase() + server.software.slice(1)
    : server.imageName || server.image;
  const running =
    server.status === "running" ||
    server.status === "starting" ||
    server.status === "restarting" ||
    server.status === "paused";
  const allowed: Record<PowerAction, boolean> = {
    start: !running,
    restart: running,
    stop: running,
  };

  return (
    <div className="shrink-0">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 mb-3"
      >
        <ArrowLeft className="size-4" />
        All servers
      </Link>
      <Card className="gap-0 py-0 shadow-sm">
        <div className="p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <ServerAvatar name={server.name} className="size-12 rounded-xl text-base" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h1 className="min-w-0 truncate text-xl font-semibold tracking-[-0.03em] sm:text-2xl">
                    {server.name}
                  </h1>
                  <Badge variant={status.badgeVariant} className="gap-1.5 font-mono text-[11px]">
                    <span aria-hidden className={cn("size-1.5 rounded-full", status.dotClass)} />
                    {status.label}
                  </Badge>
                </div>
                {server.description && (
                  <p className="mt-1.5 max-w-prose text-sm leading-6 text-muted-foreground">
                    {server.description}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex gap-2">
                {actions.map(({ action, label, icon: Icon }) => (
                  <Button
                    key={action}
                    variant={action === "stop" ? "destructive" : "outline"}
                    disabled={pending !== null || !allowed[action]}
                    onClick={() => void power(action)}
                    className="flex-1 sm:flex-none"
                  >
                    <Icon data-icon="inline-start" />
                    {pending === action ? "Working…" : label}
                  </Button>
                ))}
              </div>
              {error && (
                <p className="text-xs text-destructive" role="alert">
                  {error}
                </p>
              )}
            </div>
          </div>
          <dl className="mt-4 grid gap-x-6 gap-y-3 border-t pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <Fact icon={Plug} label="Address">
              {server.address || "0.0.0.0"}:{server.port}
            </Fact>
            <Fact icon={Boxes} label="Software">
              {software}
            </Fact>
            <Fact icon={Layers} label="Template">
              {server.serviceKey}
            </Fact>
            <Fact icon={ServerIcon} label="Node">
              {server.nodeName || server.nodeId || "local"}
            </Fact>
          </dl>
        </div>
      </Card>
    </div>
  );
}
