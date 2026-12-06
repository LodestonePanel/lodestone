import Link from "next/link";
import { Boxes, ChevronRight, Plug } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { Server } from "@/lib/types";
import { cn } from "@/lib/utils";

const statusConfig: Record<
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

export function ServerCard({ server }: { server: Server }) {
  const status = statusConfig[server.status] ?? statusConfig.unknown;
  const software = server.software
    ? server.software.charAt(0).toUpperCase() + server.software.slice(1)
    : server.image;

  return (
    <Link
      href={`/dashboard/servers/${server.id}`}
      className="group flex items-center gap-3 px-4 py-4 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:gap-4 sm:px-5"
    >
      <span
        aria-hidden
        className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted font-mono text-sm font-semibold text-muted-foreground ring-1 ring-foreground/5"
      >
        {server.name.charAt(0).toUpperCase()}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="truncate font-medium leading-tight">{server.name}</h2>
          <Badge
            variant={status.badgeVariant}
            className="gap-1.5 font-mono text-[11px]"
          >
            <span
              aria-hidden
              className={cn("size-1.5 rounded-full", status.dotClass)}
            />
            {status.label}
          </Badge>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Boxes className="size-3.5" />
            {software}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Plug className="size-3.5" />
            {server.port}
          </span>
        </p>
      </div>

      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
    </Link>
  );
}
