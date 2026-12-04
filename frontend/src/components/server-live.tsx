"use client";

import {
  LoaderCircleIcon,
  PlayIcon,
  RotateCwIcon,
  SquareIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { toast } from "sonner";
import { EulaDialog } from "@/components/eula-dialog";
import { ServerStatusBadge } from "@/components/server-status-badge";
import { Button } from "@/components/ui/button";
import { acceptEula, eulaAccepted } from "@/lib/eula";
import { errorMessage } from "@/lib/files";
import type { ServerKind, ServerResponse, ServerStatus } from "@/lib/types";

export type PowerAction = "start" | "stop" | "restart";

type ServerLive = {
  serverId: number;
  status: ServerStatus;
  /** Live container state such as `running` or `exited`, when known. */
  containerState?: string;
  /** True while a Minecraft server is still on its first start. */
  installing: boolean;
  /** The power action currently in progress. */
  pending: PowerAction | null;
  /** Bumped after every power action so views reconnect or reload. */
  revision: number;
  power: (action: PowerAction) => Promise<void>;
  /** Re-read the server state, e.g. after the console lost the log stream. */
  refresh: () => Promise<void>;
};

const ServerLiveContext = createContext<ServerLive | null>(null);

export function useServerLive() {
  const live = use(ServerLiveContext);
  if (!live) {
    throw new Error("useServerLive must be used inside <ServerLiveProvider>.");
  }
  return live;
}

const done: Record<PowerAction, string> = {
  start: "started",
  stop: "stopped",
  restart: "restarted",
};

/** Shares a server's live state between its header, console and files. */
export function ServerLiveProvider({
  serverId,
  initialStatus,
  initialContainerState,
  initialInstalling = false,
  children,
}: {
  serverId: number;
  initialStatus: ServerStatus;
  initialContainerState?: string;
  initialInstalling?: boolean;
  children: ReactNode;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [containerState, setContainerState] = useState(initialContainerState);
  const [installing, setInstalling] = useState(initialInstalling);
  const [pending, setPending] = useState<PowerAction | null>(null);
  const [revision, setRevision] = useState(0);

  const apply = useCallback((data: ServerResponse) => {
    setStatus(data.server.status);
    setContainerState(data.container_state);
    setInstalling(data.server.installing ?? false);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/v0/servers/${serverId}`);
      if (response.ok) {
        apply((await response.json()) as ServerResponse);
      }
    } catch {
      // Keep the last known state; the next action or reload will update it.
    }
  }, [serverId, apply]);

  const power = useCallback(
    async (action: PowerAction) => {
      setPending(action);
      try {
        const response = await fetch(`/v0/servers/${serverId}/power`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        if (!response.ok) {
          throw new Error(
            await errorMessage(
              response,
              `The server could not be ${done[action]}.`,
            ),
          );
        }
        apply((await response.json()) as ServerResponse);
        toast.success(`Server ${done[action]}`);
      } catch (cause) {
        toast.error(
          cause instanceof Error
            ? cause.message
            : `The server could not be ${done[action]}.`,
        );
        await refresh();
      } finally {
        setPending(null);
        setRevision((value) => value + 1);
      }
    },
    [serverId, apply, refresh],
  );

  const value = useMemo(
    () => ({
      serverId,
      status,
      containerState,
      installing,
      pending,
      revision,
      power,
      refresh,
    }),
    [
      serverId,
      status,
      containerState,
      installing,
      pending,
      revision,
      power,
      refresh,
    ],
  );

  return <ServerLiveContext value={value}>{children}</ServerLiveContext>;
}

const pendingStates: Record<PowerAction, string> = {
  start: "starting",
  stop: "stopping",
  restart: "restarting",
};

/** Status badge that follows power actions. */
export function LiveStatusBadge() {
  const { status, containerState, installing, pending } = useServerLive();
  return (
    <ServerStatusBadge
      status={status}
      containerState={pending ? pendingStates[pending] : containerState}
      installing={installing}
    />
  );
}

const actions: {
  action: PowerAction;
  label: string;
  icon: IconSvgElement;
}[] = [
  { action: "start", label: "Start", icon: PlayIcon },
  { action: "restart", label: "Restart", icon: RotateCwIcon },
  { action: "stop", label: "Stop", icon: SquareIcon },
];

/** Start, restart and stop buttons for the server header. */
export function ServerPowerControls({
  kind,
  serverName,
}: {
  kind?: ServerKind;
  serverName?: string;
}) {
  const { serverId, status, containerState, installing, pending, power } =
    useServerLive();
  const [eulaOpen, setEulaOpen] = useState(false);
  const needsEula = kind === "minecraft";

  // First start of a Minecraft server: ask before it runs, once per browser.
  useEffect(() => {
    if (needsEula && !eulaAccepted(serverId)) setEulaOpen(true);
  }, [needsEula, serverId]);

  function request(action: PowerAction) {
    if (action === "start" && needsEula && !eulaAccepted(serverId)) {
      setEulaOpen(true);
      return;
    }
    void power(action);
  }

  const running =
    containerState === "running" ||
    containerState === "restarting" ||
    containerState === "paused";
  const allowed: Record<PowerAction, boolean> = {
    start: !running,
    restart: running,
    stop: running,
  };

  return (
    <div className="flex gap-2">
      {actions.map(({ action, label, icon: Icon }) => (
        <Button
          key={action}
          variant={action === "stop" ? "destructive" : "outline"}
          disabled={
            status !== "ready" ||
            installing ||
            pending !== null ||
            !allowed[action]
          }
          onClick={() => request(action)}
          className="flex-1 sm:flex-none"
        >
          {pending === action ? (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          ) : (
            <HugeiconsIcon icon={Icon} data-icon="inline-start" />
          )}
          {label}
        </Button>
      ))}
      <EulaDialog
        open={eulaOpen}
        onOpenChange={setEulaOpen}
        serverName={serverName}
        onAccept={() => {
          acceptEula(serverId);
          setEulaOpen(false);
          void power("start");
        }}
      />
    </div>
  );
}
