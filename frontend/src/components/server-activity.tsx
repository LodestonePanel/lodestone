"use client";

import {
  FilePenIcon,
  FolderPlusIcon,
  PlayIcon,
  RotateCwIcon,
  ServerIcon,
  SquareIcon,
  TrashIcon,
  TriangleAlertIcon,
  UserMinus01Icon,
  UserPenIcon,
  UserPlusIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/files";
import type { ActivityEvent, ActivityResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

type EventStyle = {
  icon: IconSvgElement;
  label: string;
  tone: string;
};

const eventStyles: Record<string, EventStyle> = {
  server_created: {
    icon: ServerIcon,
    label: "Created the server",
    tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  power_start: {
    icon: PlayIcon,
    label: "Started the server",
    tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  power_stop: {
    icon: SquareIcon,
    label: "Stopped the server",
    tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  power_restart: {
    icon: RotateCwIcon,
    label: "Restarted the server",
    tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  file_written: {
    icon: FilePenIcon,
    label: "Edited a file",
    tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  folder_created: {
    icon: FolderPlusIcon,
    label: "Created a folder",
    tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  file_renamed: {
    icon: FilePenIcon,
    label: "Renamed a file",
    tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  file_deleted: {
    icon: TrashIcon,
    label: "Deleted a file",
    tone: "bg-destructive/10 text-destructive",
  },
  subuser_added: {
    icon: UserPlusIcon,
    label: "Added a sub-user",
    tone: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  subuser_updated: {
    icon: UserPenIcon,
    label: "Changed a sub-user's permissions",
    tone: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  subuser_removed: {
    icon: UserMinus01Icon,
    label: "Removed a sub-user",
    tone: "bg-destructive/10 text-destructive",
  },
};

function describe(event: ActivityEvent): EventStyle {
  return (
    eventStyles[event.kind] ?? {
      icon: ServerIcon,
      label: event.kind.replaceAll("_", " "),
      tone: "bg-muted text-muted-foreground",
    }
  );
}

function formatTime(seconds: number) {
  return `${new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(seconds * 1000))} UTC`;
}

export function ServerActivity({ serverId }: { serverId: number }) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/v0/servers/${serverId}/activity`);
    if (!response.ok) {
      throw new Error(await errorMessage(response, "Could not load activity."));
    }
    const data = (await response.json()) as ActivityResponse;
    setEvents(data.events);
  }, [serverId]);

  useEffect(() => {
    load()
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load activity.",
        );
      })
      .finally(() => setLoading(false));
  }, [load]);

  return (
    <section aria-labelledby="activity-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="activity-heading"
            className="text-lg font-medium tracking-[-0.02em]"
          >
            Activity
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The latest changes to this server and who made them.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setError(null);
            setLoading(true);
            void load().finally(() => setLoading(false));
          }}
        >
          <HugeiconsIcon icon={RotateCwIcon} data-icon="inline-start" />
          Refresh
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          aria-live="polite"
          className="mt-6 flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="mt-0.5 size-4 shrink-0"
          />
          <span>{error}</span>
        </p>
      )}

      {loading ? (
        <div className="mt-6 space-y-3" aria-busy>
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="h-20 animate-pulse rounded-xl border bg-card"
            />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
            <HugeiconsIcon icon={ServerIcon} className="size-5" />
          </span>
          <h3 className="mt-4 font-medium">Nothing here yet</h3>
          <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            Starting the server, editing a file, or adding a sub-user will show
            up here.
          </p>
        </div>
      ) : (
        <ol className="mt-6">
          {events.map((event) => {
            const { icon: Icon, label, tone } = describe(event);
            return (
              <li
                key={event.id}
                className="group relative flex gap-4 pb-4 last:pb-0"
              >
                {/* The line runs from below this icon to the next one, so it
                    never crosses an icon. */}
                <span
<<<<<<< HEAD
                  aria-hidden
                  className="absolute top-[2.625rem] -bottom-3.5 left-3.5 w-px -translate-x-1/2 bg-border group-last:hidden"
                />
                <span className="mt-3.5 size-7 shrink-0 rounded-full bg-card">
                  <span
                    className={cn(
                      "grid size-full place-items-center rounded-full border",
                      tone,
                    )}
                  >
                    <Icon className="size-3.5" />
                  </span>
||||||| parent of ffa0c3c (wip stuff do not finish)
                  className={cn(
                    "absolute -left-[2.1rem] grid size-7 place-items-center rounded-full border bg-card",
                    tone,
                  )}
                >
                  <Icon className="size-3.5" />
=======
                  className={cn(
                    "absolute -left-[2.1rem] grid size-7 place-items-center rounded-full border bg-card",
                    tone,
                  )}
                >
                  <HugeiconsIcon icon={Icon} className="size-3.5" />
>>>>>>> ffa0c3c (wip stuff do not finish)
                </span>
                <div className="min-w-0 flex-1 rounded-xl border bg-card p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{label}</p>
                    <time
                      dateTime={new Date(event.created_at * 1000).toISOString()}
                      className="font-mono text-xs text-muted-foreground"
                    >
                      {formatTime(event.created_at)}
                    </time>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <Badge variant="outline" className="font-mono text-xs">
                      {event.actor.display_name || event.actor.username}
                    </Badge>
                    {event.detail && (
                      <span className="break-all font-mono text-xs">
                        {event.detail}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
