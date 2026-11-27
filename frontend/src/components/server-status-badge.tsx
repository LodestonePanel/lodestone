import { Badge } from "@/components/ui/badge";
import type { ServerStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

type ServerStatusBadgeProps = {
  status: ServerStatus;
  /** Live container state, e.g. `running` or `exited`. */
  containerState?: string;
};

export function ServerStatusBadge({
  status,
  containerState,
}: ServerStatusBadgeProps) {
  if (status === "failed") {
    return <Badge variant="destructive">Failed</Badge>;
  }
  if (status === "provisioning") {
    return <Badge variant="secondary">Creating…</Badge>;
  }

  const running = containerState === undefined || containerState === "running";
  return (
    <Badge
      variant="outline"
      className={cn(
        running
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "text-muted-foreground",
      )}
    >
      {containerState === undefined
        ? "Ready"
        : containerState.charAt(0).toUpperCase() + containerState.slice(1)}
    </Badge>
  );
}
