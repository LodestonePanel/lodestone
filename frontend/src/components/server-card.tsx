import Link from "next/link";
import { Boxes, ChevronRight, Plug } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Server } from "@/lib/types";
import { cn } from "@/lib/utils";

export const statusConfig: Record<
  string,
  {
    label: string;
    dotClass: string;
    badgeVariant: "default" | "secondary" | "outline" | "destructive";
  }
> = {
  running: {
    label: "Online",
    dotClass: "bg-emerald-500",
    badgeVariant: "default",
  },
  restarting: {
    label: "Restarting",
    dotClass: "bg-amber-500 animate-pulse motion-reduce:animate-none",
    badgeVariant: "secondary",
  },
  starting: {
    label: "Starting",
    dotClass: "bg-amber-500 animate-pulse motion-reduce:animate-none",
    badgeVariant: "secondary",
  },
  exited: {
    label: "Stopped",
    dotClass: "bg-zinc-400",
    badgeVariant: "outline",
  },
  paused: {
    label: "Paused",
    dotClass: "bg-zinc-400",
    badgeVariant: "outline",
  },
  dead: {
    label: "Failed",
    dotClass: "bg-red-500",
    badgeVariant: "destructive",
  },
  unknown: {
    label: "Unknown",
    dotClass: "bg-zinc-400",
    badgeVariant: "outline",
  },
};

export function ServerCard({
  server,
  variant = "card",
}: {
  server: Server;
  variant?: "card" | "list";
}) {
  const status = statusConfig[server.status] ?? statusConfig.unknown;
  const software = server.software
    ? server.software.charAt(0).toUpperCase() + server.software.slice(1)
    : server.image;
  const isCard = variant === "card";

  const content = (
    <>
      <span
        aria-hidden
        className={
          isCard
            ? "grid size-10 shrink-0 place-items-center rounded-xl bg-muted font-mono text-sm font-semibold text-muted-foreground ring-1 ring-foreground/5"
            : "w-6 shrink-0 font-mono text-sm text-muted-foreground"
        }
      >
        {server.name.charAt(0).toUpperCase()}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium">{server.name}</span>
          <Badge variant={status.badgeVariant} className="gap-1.5 font-mono text-[11px]">
            <span aria-hidden className={cn("size-1.5 rounded-full", status.dotClass)} />
            {status.label}
          </Badge>
          <span className="font-mono text-[11px] text-muted-foreground">{server.id}</span>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Boxes className="size-3.5" />
            {software}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Plug className="size-3.5" />
            {server.address || "0.0.0.0"}:{server.port}
          </span>
        </p>
      </div>

      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
    </>
  );

  if (isCard) {
    return (
      <Card className="gap-0 py-0 transition-colors hover:bg-accent/30">
        <Link
          href={`/dashboard/servers/${server.id}`}
          className="group flex items-center gap-4 p-4 outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 sm:p-5"
        >
          {content}
        </Link>
      </Card>
    );
  }

  return (
    <Link
      href={`/dashboard/servers/${server.id}`}
      className="group flex items-center gap-4 py-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {content}
    </Link>
  );
}
