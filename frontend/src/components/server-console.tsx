"use client";

import {
  ChevronRightIcon,
  RotateCwIcon,
  SendHorizontalIcon,
} from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useServerLive } from "@/components/server-live";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ConsoleEvent, ServerStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_LINES = 1000;
const MAX_HISTORY = 50;

type LineKind = "log" | "command" | "response" | "error" | "system";
type Line = { id: number; kind: LineKind; text: string };
type Connection = "connecting" | "open" | "closed";

type LogLevel = "error" | "warning" | "normal";

/** Colour the lines operators need to notice, and leave the rest quiet. */
function logLevel(text: string): LogLevel {
  if (/\bERROR\b/.test(text)) {
    return "error";
  }
  if (/\bWARNING\b|\bWARN\b/.test(text)) {
    return "warning";
  }
  return "normal";
}

const levelStyles: Record<LogLevel, string> = {
  error: "font-medium text-destructive",
  warning: "font-medium text-amber-700 dark:text-amber-400",
  normal: "text-muted-foreground",
};

const lineStyles: Record<LineKind, string> = {
  log: "",
  command: "text-sky-700 dark:text-sky-300",
  response: "",
  error: "text-destructive",
  system: "text-muted-foreground italic",
};

export function ServerConsole({ serverId }: { serverId: number }) {
  const { revision, refresh } = useServerLive();
  const [lines, setLines] = useState<Line[]>([]);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [command, setCommand] = useState("");

  const socketRef = useRef<WebSocket | null>(null);
  const nextLineId = useRef(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const history = useRef<string[]>([]);
  const historyIndex = useRef(-1);

  useEffect(() => {
    const append = (kind: LineKind, text: string) => {
      const line = { id: nextLineId.current++, kind, text };
      setLines((previous) =>
        previous.length >= MAX_LINES
          ? [...previous.slice(previous.length - MAX_LINES + 1), line]
          : [...previous, line],
      );
    };

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(
      `${protocol}//${window.location.host}/v1/servers/${serverId}/console`,
    );
    socketRef.current = socket;
    // The API replays the recent log on every connection, so start empty.
    setLines([
      {
        id: nextLineId.current++,
        kind: "system",
        text:
          attempt === 0 && revision === 0
            ? "Connecting to console…"
            : "Reconnecting to console…",
      },
    ]);
    setConnection("connecting");

    // Events from a socket that was already replaced must not touch state.
    const isCurrent = () => socketRef.current === socket;
    let closedByServer = false;
    let previousStatus: ServerStatus | null = null;

    socket.onopen = () => {
      if (isCurrent()) {
        setConnection("open");
      }
    };

    socket.onmessage = (message) => {
      if (!isCurrent()) {
        return;
      }
      const event = JSON.parse(String(message.data)) as ConsoleEvent;
      switch (event.type) {
        case "log":
          append("log", event.line);
          break;
        case "status":
          setStatus(event.status);
          // Creation finished; update the header's status badge.
          if (previousStatus === "provisioning") {
            void refresh();
          }
          previousStatus = event.status;
          if (event.status === "provisioning") {
            append(
              "system",
              "Creating the container. The first server can take a few minutes while the image is downloaded…",
            );
          } else if (event.status === "failed") {
            closedByServer = true;
            append(
              "error",
              `Server creation failed: ${event.error ?? "unknown error"}`,
            );
          }
          break;
        case "response":
          if (!event.ok) {
            append("error", event.output || "The command failed.");
          } else if (event.output) {
            append("response", event.output);
          }
          break;
        case "closed":
          closedByServer = true;
          append("system", event.reason);
          // The server stopped or crashed on its own; update the header.
          void refresh();
          break;
      }
    };

    socket.onclose = () => {
      if (!isCurrent()) {
        return;
      }
      setConnection("closed");
      if (!closedByServer) {
        append("system", "Disconnected from the console.");
      }
    };

    return () => {
      socketRef.current = null;
      socket.close();
    };
    // `revision` changes after start/stop/restart, which reconnects.
  }, [serverId, attempt, revision, refresh]);

  // Keep the newest output in view unless the user scrolled up to read. A
  // layout effect scrolls right after the commit, before a scroll event from
  // the previous auto-scroll can mistake the new lines for the user scrolling.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && lines.length > 0 && followOutput.current) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [lines]);

  function handleScroll() {
    const viewport = viewportRef.current;
    if (viewport) {
      followOutput.current =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 32;
    }
  }

  function reconnect() {
    setStatus(null);
    setAttempt((value) => value + 1);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const socket = socketRef.current;
    const trimmed = command.trim();
    if (!trimmed || !socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }

    socket.send(JSON.stringify({ type: "command", command: trimmed }));
    setLines((previous) => [
      ...previous,
      { id: nextLineId.current++, kind: "command", text: `> ${trimmed}` },
    ]);
    followOutput.current = true;

    if (history.current[0] !== trimmed) {
      history.current = [trimmed, ...history.current].slice(0, MAX_HISTORY);
    }
    historyIndex.current = -1;
    setCommand("");
  }

  // Arrow keys walk through previously sent commands, like a shell.
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
      return;
    }
    event.preventDefault();

    const next =
      event.key === "ArrowUp"
        ? Math.min(historyIndex.current + 1, history.current.length - 1)
        : historyIndex.current - 1;
    historyIndex.current = Math.max(next, -1);
    setCommand(
      historyIndex.current >= 0 ? history.current[historyIndex.current] : "",
    );
  }

  const canSend = connection === "open" && status === "ready";

  return (
    <div className="flex h-[32rem] w-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-b bg-muted/20 px-4 py-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <span
            className={cn(
              "size-2 rounded-full",
              canSend
                ? "bg-emerald-500"
                : connection === "closed" || status === "failed"
                  ? "bg-destructive"
                  : "animate-pulse bg-amber-500 motion-reduce:animate-none",
            )}
          />
          <span className="font-mono">console</span>
          <span className="font-normal text-muted-foreground">
            {canSend
              ? "connected"
              : connection === "closed"
                ? "disconnected"
                : status === "provisioning"
                  ? "creating server"
                  : "connecting"}
          </span>
        </div>
        {connection === "closed" && status !== "failed" && (
          <Button size="sm" variant="ghost" onClick={reconnect}>
            <RotateCwIcon data-icon="inline-start" />
            Reconnect
          </Button>
        )}
      </div>

      <div
        ref={viewportRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        // Fixed box: lines never wrap, long ones scroll sideways like a terminal.
        className="terminal-scroll min-h-0 flex-1 overflow-auto py-3 font-mono text-xs leading-relaxed sm:text-[0.8rem]"
      >
        <div className="w-max min-w-full px-4">
          {lines.map((line) => (
            <div
              key={line.id}
              className={cn(
                "whitespace-pre",
                lineStyles[line.kind],
                (line.kind === "log" || line.kind === "response") &&
                  levelStyles[logLevel(line.text)],
              )}
            >
              {line.text}
            </div>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 items-center gap-2 rounded-lg border-t px-3 py-2 focus-within:ring-3 focus-within:ring-ring/50"
      >
        <ChevronRightIcon
          aria-hidden
          className="ml-1 size-4 shrink-0 text-muted-foreground"
        />
        <Input
          name="command"
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!canSend}
          maxLength={256}
          autoComplete="off"
          spellCheck={false}
          aria-label="Console command"
          placeholder={
            canSend ? "Type a command, e.g. list…" : "Console not available yet"
          }
          className="border-none bg-transparent px-1 font-mono text-base shadow-none focus-visible:ring-0 sm:text-sm dark:bg-transparent"
        />
        <Button
          type="submit"
          size="icon"
          variant="ghost"
          disabled={!canSend || !command.trim()}
          aria-label="Send command"
        >
          <SendHorizontalIcon />
        </Button>
      </form>
    </div>
  );
}
