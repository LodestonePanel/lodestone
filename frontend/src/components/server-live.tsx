"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { getServer, serverAction } from "@/lib/api";
import type { Server } from "@/lib/types";

export type PowerAction = "start" | "stop" | "restart";

interface ServerLiveValue {
  server: Server;
  pending: PowerAction | null;
  error: string | null;
  power: (action: PowerAction) => Promise<void>;
  refresh: () => Promise<void>;
}

const ServerLiveContext = createContext<ServerLiveValue | null>(null);

export function useServerLive(): ServerLiveValue {
  const value = useContext(ServerLiveContext);
  if (!value) throw new Error("useServerLive must be used inside <ServerLiveProvider>.");
  return value;
}

const done: Record<PowerAction, string> = {
  start: "started",
  stop: "stopped",
  restart: "restarted",
};

/** Shares one server's live state between its identity card and console. */
export function ServerLiveProvider({
  initialServer,
  children,
}: {
  initialServer: Server;
  children: React.ReactNode;
}) {
  const [server, setServer] = useState(initialServer);
  const [pending, setPending] = useState<PowerAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setServer(await getServer(initialServer.id));
    } catch {
      // Keep the last known state; the next poll or action will update it.
    }
  }, [initialServer.id]);

  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const power = useCallback(
    async (action: PowerAction) => {
      setPending(action);
      setError(null);
      try {
        setServer(await serverAction(initialServer.id, action));
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : `The server could not be ${done[action]}.`,
        );
        await refresh();
      } finally {
        setPending(null);
      }
    },
    [initialServer.id, refresh],
  );

  const value = useMemo(
    () => ({ server, pending, error, power, refresh }),
    [server, pending, error, power, refresh],
  );

  return <ServerLiveContext value={value}>{children}</ServerLiveContext>;
}
