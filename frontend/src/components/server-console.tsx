"use client";

import { RotateCwIcon, SendHorizontalIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ConsoleEvent, ServerStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_LINES = 1000;
const MAX_HISTORY = 50;

type LineKind = "log" | "command" | "response" | "error" | "system";
type Line = { id: number; kind: LineKind; text: string };
type Connection = "connecting" | "open" | "closed";

const lineStyles: Record<LineKind, string> = {
  log: "text-zinc-300",
  command: "text-sky-300",
  response: "text-emerald-300",
  error: "text-red-400",
  system: "text-amber-300/90 italic",
};

export function ServerConsole({ serverId }: { serverId: number }) {
  const router = useRouter();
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
          attempt === 0 ? "Connecting to console…" : "Reconnecting to console…",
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
          // The page header was rendered while the server was being created;
          // re-fetch it once creation finished.
          if (previousStatus === "provisioning") {
            router.refresh();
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
  }, [serverId, attempt, router]);

  // Keep the newest output in view unless the user scrolled up to read.
  useEffect(() => {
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
    <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm font-medium text-zinc-200">
          <span
            className={cn(
              "size-2 rounded-full",
              canSend
                ? "bg-emerald-400"
                : connection === "closed" || status === "failed"
                  ? "bg-red-400"
                  : "animate-pulse bg-amber-400",
            )}
          />
          Console
          <span className="font-normal text-zinc-500">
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
          <Button
            size="sm"
            variant="ghost"
            onClick={reconnect}
            className="text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
          >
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
        className="h-[28rem] overflow-y-auto px-4 py-3 font-mono text-[0.8rem] leading-relaxed"
      >
        {lines.map((line) => (
          <div
            key={line.id}
            className={cn(
              "whitespace-pre-wrap break-words",
              lineStyles[line.kind],
            )}
          >
            {line.text}
          </div>
        ))}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-zinc-800 px-3 py-2.5"
      >
        <span className="pl-1 font-mono text-sm text-zinc-500">&gt;</span>
        <Input
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!canSend}
          maxLength={256}
          autoComplete="off"
          spellCheck={false}
          aria-label="Console command"
          placeholder={
            canSend ? "Type a command, e.g. list" : "Console not available yet"
          }
          className="border-none bg-transparent font-mono text-zinc-100 shadow-none placeholder:text-zinc-600 focus-visible:ring-0 dark:bg-transparent"
        />
        <Button
          type="submit"
          size="icon"
          variant="ghost"
          disabled={!canSend || !command.trim()}
          aria-label="Send command"
          className="text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <SendHorizontalIcon />
        </Button>
      </form>
    </div>
  );
}
