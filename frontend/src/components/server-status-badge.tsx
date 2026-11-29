import { Badge } from "@/components/ui/badge";
import type { ServerStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

type ServerStatusBadgeProps = {
  status: ServerStatus;
  /** Live container state, e.g. `running` or `exited`. */
  containerState?: string;
  /** True while a Minecraft server is still on its first start. */
  installing?: boolean;
  className?: string;
};

type Tone = "online" | "busy" | "offline" | "error";

const dots: Record<Tone, string> = {
  online: "bg-emerald-500",
  busy: "bg-amber-500 animate-pulse motion-reduce:animate-none",
  offline: "bg-muted-foreground/50",
  error: "bg-destructive",
};

const containerLabels: Record<string, [string, Tone]> = {
  running: ["Running", "online"],
  starting: ["Starting", "busy"],
  stopping: ["Stopping", "busy"],
  restarting: ["Restarting", "busy"],
  created: ["Starting", "busy"],
  paused: ["Paused", "offline"],
  exited: ["Stopped", "offline"],
  stopped: ["Stopped", "offline"],
  dead: ["Crashed", "error"],
};

function describe(
  status: ServerStatus,
  containerState?: string,
  installing?: boolean,
) {
  if (status === "failed") {
    return ["Failed", "error"] as const;
  }
  if (status === "provisioning") {
    return ["Creating", "busy"] as const;
  }
  if (installing) {
    return ["Installing", "busy"] as const;
  }
  if (containerState === undefined) {
    return ["Unknown", "offline"] as const;
  }
  return (
    containerLabels[containerState] ?? [
      containerState.charAt(0).toUpperCase() + containerState.slice(1),
      "offline",
    ]
  );
}

/** Server state as an outline badge with a colored dot. */
export function ServerStatusBadge({
  status,
  containerState,
  installing,
  className,
}: ServerStatusBadgeProps) {
  const [label, tone] = describe(status, containerState, installing);

  return (
    <Badge
      variant="outline"
      className={cn("gap-1.5 font-mono text-xs", className)}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", dots[tone])} />
      {label}
    </Badge>
  );
}
