"use client";

import {
  ArrowDownIcon,
  ChevronRightIcon,
  CopyIcon,
  PlayIcon,
  RotateCwIcon,
  SendHorizontalIcon,
  XIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useServerLive } from "@/components/server-live";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ConsoleEvent, ServerStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_HISTORY = 50;
const MAX_LINES = 5000;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/g;
const ESCAPE = String.fromCharCode(27);

type Connection = "connecting" | "open" | "closed";
type Span = { text: string; style?: React.CSSProperties };
type Line = Span[];

type AnsiState = {
  fg?: string;
  bg?: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
};

const ANSI_FOREGROUNDS = Array.from(
  { length: 16 },
  (_, index) => `var(--ansi-${index})`,
);
const ANSI_BACKGROUNDS = Array.from(
  { length: 16 },
  (_, index) => `var(--ansi-bg-${index})`,
);

function applyCode(state: AnsiState, code: number): AnsiState {
  if (code === 0) return { bold: false, italic: false, underline: false };
  if (code === 1) return { ...state, bold: true };
  if (code === 2) return { ...state, bold: false };
  if (code === 3) return { ...state, italic: true };
  if (code === 4) return { ...state, underline: true };
  if (code === 22) return { ...state, bold: false };
  if (code === 23) return { ...state, italic: false };
  if (code === 24) return { ...state, underline: false };
  if (code >= 30 && code <= 37) {
    return { ...state, fg: ANSI_FOREGROUNDS[code - 30] };
  }
  if (code >= 90 && code <= 97) {
    return { ...state, fg: ANSI_FOREGROUNDS[code - 90 + 8] };
  }
  if (code >= 40 && code <= 47) {
    return { ...state, bg: ANSI_BACKGROUNDS[code - 40] };
  }
  if (code >= 100 && code <= 107) {
    return { ...state, bg: ANSI_BACKGROUNDS[code - 100 + 8] };
  }
  return state;
}

/** Turn one ANSI-decorated line into styled spans for the DOM renderer. */
function parseAnsi(input: string): Line {
  const text = input.replace(/\r$/, "");
  const spans: Line = [];
  let state: AnsiState = { bold: false, italic: false, underline: false };
  let last = 0;
  const pattern = new RegExp(`${ESCAPE}\\[([0-9;]*)m`, "g");
  let match = pattern.exec(text);

  const push = (value: string) => {
    if (!value) return;
    spans.push({
      text: value,
      style: {
        color: state.fg,
        backgroundColor: state.bg,
        fontWeight: state.bold ? 600 : undefined,
        fontStyle: state.italic ? "italic" : undefined,
        textDecoration: state.underline ? "underline" : undefined,
      },
    });
  };

  while (match !== null) {
    push(text.slice(last, match.index));
    const codes = match[1].split(";").map((code) => Number(code) || 0);
    if (codes[0] === 38 && codes[1] === 2) {
      state = { ...state, fg: `rgb(${codes[2]}, ${codes[3]}, ${codes[4]})` };
    } else if (codes[0] === 48 && codes[1] === 2) {
      state = { ...state, bg: `rgb(${codes[2]}, ${codes[3]}, ${codes[4]})` };
    } else if (codes[0] === 38 && codes[1] === 5) {
      state = { ...state, fg: ANSI_FOREGROUNDS[codes[2] % 16] };
    } else if (codes[0] === 48 && codes[1] === 5) {
      state = { ...state, bg: ANSI_BACKGROUNDS[codes[2] % 16] };
    } else {
      for (const code of codes) state = applyCode(state, code);
    }
    last = pattern.lastIndex;
    match = pattern.exec(text);
  }
  push(text.slice(last));
  return spans.length ? spans : [{ text: "" }];
}

function withHighlight(text: string, query: string): ReactNode {
  if (!query) return linkify(text);
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  let index = lower.indexOf(needle);
  let cursor = 0;
  if (index === -1) return linkify(text);
  while (index !== -1) {
    parts.push(linkify(text.slice(cursor, index)));
    parts.push(
      <mark
        key={`${index}-${cursor}`}
        className="rounded-xs bg-amber-300/50 text-inherit"
      >
        {text.slice(index, index + needle.length)}
      </mark>,
    );
    cursor = index + needle.length;
    index = lower.indexOf(needle, cursor);
  }
  parts.push(linkify(text.slice(cursor)));
  return parts;
}

function linkify(text: string): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  const pattern = new RegExp(URL_PATTERN.source, "g");
  let match = pattern.exec(text);
  while (match !== null) {
    parts.push(text.slice(last, match.index));
    parts.push(
      <a
        key={`${match.index}-${match[0]}`}
        href={match[0]}
        target="_blank"
        rel="noreferrer"
        className="text-[var(--tok-key)] underline decoration-dotted underline-offset-2"
      >
        {match[0]}
      </a>,
    );
    last = pattern.lastIndex;
    match = pattern.exec(text);
  }
  parts.push(text.slice(last));
  return parts;
}

export function ServerConsole({ serverId }: { serverId: number }) {
  const { revision, refresh, containerState, power, pending } = useServerLive();
  // A provisioned server can still have a stopped container. The console can
  // only follow logs and run commands while that container is actually up.
  const offline =
    containerState !== undefined &&
    containerState !== "running" &&
    containerState !== "starting" &&
    containerState !== "restarting";
  const [connection, setConnection] = useState<Connection>("connecting");
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [command, setCommand] = useState("");
  const [searchActive, setSearchActive] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [lines, setLines] = useState<Array<{ id: number; spans: Line }>>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const followOutput = useRef(true);
  const lastScrollTop = useRef(0);
  /** Mirrors `followOutput` for rendering the "jump to latest" button. */
  const [following, setFollowing] = useState(true);
  /** Lines that arrived while the user was scrolled up. */
  const [unseen, setUnseen] = useState(0);
  const history = useRef<string[]>([]);
  const historyIndex = useRef(-1);
  const connectionRef = useRef<Connection>("connecting");
  const nextLineId = useRef(0);

  const append = useCallback((text: string) => {
    const parsed = text.split(/\r?\n/).map((value) => ({
      id: nextLineId.current++,
      spans: parseAnsi(value),
    }));
    setLines((previous) => [...previous, ...parsed].slice(-MAX_LINES));
    if (!followOutput.current) setUnseen((count) => count + parsed.length);
  }, []);

  const setFollow = useCallback((value: boolean) => {
    followOutput.current = value;
    setFollowing(value);
    if (value) setUnseen(0);
  }, []);

  /** Pin the view to the newest line, after React has drawn it. */
  const scrollToLatest = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    lastScrollTop.current = element.scrollTop;
  }, []);

  // Runs after the new lines are in the DOM, so the scroll height is final.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-pin on every new line
  useLayoutEffect(() => {
    if (followOutput.current) scrollToLatest();
  }, [lines, scrollToLatest]);

  // Keep following when the console is resized (window, sidebar, search bar).
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (followOutput.current) scrollToLatest();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [scrollToLatest]);

  const appendSystem = useCallback(
    (text: string) => append(`\x1b[90m${text}`),
    [append],
  );
  const appendError = useCallback(
    (text: string) => append(`\x1b[31m${text}`),
    [append],
  );

  useEffect(() => {
    if (searchActive) searchRef.current?.focus();
  }, [searchActive]);

  useEffect(() => {
    if (offline) {
      setConnection("closed");
      connectionRef.current = "closed";
      setLines([]);
      appendSystem("The server is offline. Start it to open the console.");
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(
      `${protocol}//${window.location.host}/v0/servers/${serverId}/console`,
    );
    socketRef.current = socket;

    setLines([]);
    appendSystem(
      attempt === 0 && revision === 0
        ? "Connecting to console…"
        : "Reconnecting to console…",
    );
    setConnection("connecting");
    connectionRef.current = "connecting";

    const isCurrent = () => socketRef.current === socket;
    let closedByServer = false;
    let previousStatus: ServerStatus | null = null;

    socket.onopen = () => {
      if (isCurrent()) {
        setConnection("open");
        connectionRef.current = "open";
      }
    };
    socket.onmessage = (message) => {
      if (!isCurrent()) return;
      const event = JSON.parse(String(message.data)) as ConsoleEvent;
      switch (event.type) {
        case "log":
          append(event.line);
          break;
        case "status":
          setStatus(event.status);
          if (previousStatus === "provisioning") void refresh();
          previousStatus = event.status;
          if (event.status === "provisioning") {
            appendSystem(
              "Creating the container. The first server can take a few minutes while the image is downloaded…",
            );
          } else if (event.status === "failed") {
            closedByServer = true;
            appendError(
              `Server creation failed: ${event.error ?? "unknown error"}`,
            );
          }
          break;
        case "response":
          if (!event.ok) appendError(event.output || "The command failed.");
          else if (event.output) append(event.output);
          break;
        case "closed":
          closedByServer = true;
          appendSystem(event.reason);
          void refresh();
          break;
      }
    };
    socket.onclose = () => {
      if (!isCurrent()) return;
      setConnection("closed");
      connectionRef.current = "closed";
      if (!closedByServer) appendSystem("Disconnected from the console.");
    };

    return () => {
      socketRef.current = null;
      socket.close();
    };
  }, [
    serverId,
    attempt,
    revision,
    refresh,
    offline,
    append,
    appendError,
    appendSystem,
  ]);

  const reconnect = useCallback(() => {
    setStatus(null);
    setAttempt((value) => value + 1);
  }, []);

  const canSend = connection === "open" && status === "ready" && !offline;

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const socket = socketRef.current;
      const trimmed = command.trim();
      if (!trimmed || !socket || socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ type: "command", command: trimmed }));
      append(`\x1b[36m> ${trimmed}`);
      setFollow(true);
      if (history.current[0] !== trimmed) {
        history.current = [trimmed, ...history.current].slice(0, MAX_HISTORY);
      }
      historyIndex.current = -1;
      setCommand("");
    },
    [command, append, setFollow],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const next =
        event.key === "ArrowUp"
          ? Math.min(historyIndex.current + 1, history.current.length - 1)
          : historyIndex.current - 1;
      historyIndex.current = Math.max(next, -1);
      setCommand(
        historyIndex.current >= 0 ? history.current[historyIndex.current] : "",
      );
    },
    [],
  );

  const handleSearch = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        setSearchActive(false);
        return;
      }
      if (event.key !== "Enter" || !searchTerm) return;
      event.preventDefault();
      const container = scrollRef.current;
      if (!container) return;
      const query = searchTerm.toLowerCase();
      const linesElements = [
        ...container.querySelectorAll<HTMLElement>("[data-line]"),
      ];
      const matches = linesElements.filter((element) =>
        element.textContent?.toLowerCase().includes(query),
      );
      if (!matches.length) return;
      const current = matches.findIndex(
        (element) =>
          element.getBoundingClientRect().top >=
          container.getBoundingClientRect().top,
      );
      const target =
        matches[
          event.shiftKey
            ? (current - 1 + matches.length) % matches.length
            : (current + 1) % matches.length
        ];
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    },
    [searchTerm],
  );

  const clearTerminal = useCallback(() => setLines([]), []);
  const copySelection = useCallback(() => {
    const selection = window.getSelection()?.toString();
    if (selection) void navigator.clipboard.writeText(selection);
  }, []);

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b bg-muted/20 px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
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
            <span className="font-mono text-sm font-medium">console</span>
            <span className="text-xs text-muted-foreground">
              {offline
                ? "server offline"
                : canSend
                  ? "connected"
                  : connection === "closed"
                    ? "disconnected"
                    : status === "provisioning"
                      ? "creating server"
                      : "connecting"}
            </span>
          </div>
          <div className="ml-4 flex items-center gap-1 border-l pl-3">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    onClick={clearTerminal}
                    aria-label="Clear terminal"
                    disabled={lines.length === 0}
                  />
                }
              >
                <HugeiconsIcon icon={XIcon} className="size-4" />
              </TooltipTrigger>
              <TooltipContent>Clear</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    onClick={copySelection}
                    aria-label="Copy selection"
                  />
                }
              >
                <HugeiconsIcon icon={CopyIcon} className="size-4" />
              </TooltipTrigger>
              <TooltipContent>Copy selection</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    onClick={() => setSearchActive((value) => !value)}
                    aria-label={searchActive ? "Close search" : "Search"}
                  />
                }
              >
                <HugeiconsIcon
                  icon={ChevronRightIcon}
                  className={cn("size-4", searchActive && "rotate-90")}
                />
              </TooltipTrigger>
              <TooltipContent>
                {searchActive ? "Close search" : "Search (Ctrl+F)"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
        {offline ? (
          <Button
            size="sm"
            onClick={() => void power("start")}
            disabled={pending !== null}
          >
            <HugeiconsIcon icon={PlayIcon} data-icon="inline-start" />
            {pending === "start" ? "Starting…" : "Start server"}
          </Button>
        ) : (
          connection === "closed" &&
          status !== "failed" && (
            <Button size="sm" variant="ghost" onClick={reconnect}>
              <HugeiconsIcon icon={RotateCwIcon} data-icon="inline-start" />
              Reconnect
            </Button>
          )
        )}
      </div>

      {searchActive && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-3 py-2 focus-within:ring-3 focus-within:ring-inset focus-within:ring-ring/50">
          <Input
            ref={searchRef}
            type="text"
            placeholder="Search…"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            onKeyDown={handleSearch}
            className="min-w-0 max-w-64 flex-1 border-none bg-transparent shadow-none focus-visible:ring-0"
            aria-label="Search terminal"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setSearchActive(false)}
            aria-label="Close search"
          >
            <HugeiconsIcon icon={XIcon} className="size-4" />
          </Button>
        </div>
      )}

<<<<<<< HEAD
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          role="log"
          aria-label="Server console output"
          aria-live="polite"
          className="terminal-scroll min-h-0 flex-1 overflow-auto bg-background px-3 py-2 font-mono text-[13px] leading-[1.6]"
          onScroll={(event) => {
            // Only a scroll *up* away from the bottom pauses following. New
            // lines arriving between our own scroll and this event make the
            // view look "not at the bottom" without the user doing anything.
            const element = event.currentTarget;
            const atBottom =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              32;
            if (atBottom) {
              if (!followOutput.current) setFollow(true);
            } else if (
              element.scrollTop < lastScrollTop.current &&
              followOutput.current
            ) {
              setFollow(false);
            }
            lastScrollTop.current = element.scrollTop;
          }}
        >
          {lines.map(({ id, spans }) => {
            let offset = 0;
            return (
              <div
                key={id}
                data-line={id}
                className="whitespace-pre-wrap break-all"
              >
                {spans.length === 0
                  ? "\u00a0"
                  : spans.map((span) => {
                      const key = offset;
                      offset += span.text.length;
                      return (
                        <span key={`s${key}`} style={span.style}>
                          {withHighlight(span.text, searchTerm)}
                        </span>
                      );
                    })}
              </div>
            );
          })}
        </div>
        {!following && (
          <Button
            type="button"
            size="sm"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-lg animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
            onClick={() => {
              setFollow(true);
              scrollToLatest();
            }}
          >
            <ArrowDownIcon data-icon="inline-start" />
            {unseen > 0
              ? `${unseen > 999 ? "999+" : unseen} new ${unseen === 1 ? "message" : "messages"}`
              : "Jump to latest"}
          </Button>
        )}
||||||| parent of ffa0c3c (wip stuff do not finish)
      <div
        ref={scrollRef}
        role="log"
        aria-label="Server console output"
        aria-live="polite"
        className="terminal-scroll min-h-0 flex-1 overflow-auto bg-background px-3 py-2 font-mono text-[13px] leading-[1.6]"
        onScroll={(event) => {
          const element = event.currentTarget;
          followOutput.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            24;
        }}
      >
        {lines.map(({ id, spans }) => {
          let offset = 0;
          return (
            <div
              key={id}
              data-line={id}
              className="whitespace-pre-wrap break-all"
            >
              {spans.length === 0
                ? "\u00a0"
                : spans.map((span) => {
                    const key = offset;
                    offset += span.text.length;
                    return (
                      <span key={`s${key}`} style={span.style}>
                        {withHighlight(span.text, searchTerm)}
                      </span>
                    );
                  })}
            </div>
          );
        })}
=======
      <div
        ref={scrollRef}
        role="log"
        aria-label="Server console output"
        aria-live="polite"
        hidden={offline}
        className="terminal-scroll min-h-0 flex-1 overflow-auto bg-background px-3 py-2 font-mono text-[13px] leading-[1.6]"
        onScroll={(event) => {
          const element = event.currentTarget;
          followOutput.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            24;
        }}
      >
        {lines.map(({ id, spans }) => {
          let offset = 0;
          return (
            <div
              key={id}
              data-line={id}
              className="whitespace-pre-wrap break-all"
            >
              {spans.length === 0
                ? "\u00a0"
                : spans.map((span) => {
                    const key = offset;
                    offset += span.text.length;
                    return (
                      <span key={`s${key}`} style={span.style}>
                        {withHighlight(span.text, searchTerm)}
                      </span>
                    );
                  })}
            </div>
          );
        })}
>>>>>>> ffa0c3c (wip stuff do not finish)
      </div>

      {offline && (
        <div
          role="status"
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-background px-6 text-center"
        >
          <span className="grid size-12 place-items-center rounded-full border bg-muted/50 text-muted-foreground">
            <HugeiconsIcon icon={PlayIcon} className="size-5" />
          </span>
          <div>
            <p className="font-medium">Server is offline</p>
            <p className="mt-1 max-w-xs text-sm leading-6 text-muted-foreground">
              A stopped server has no log stream. Start it to follow the console
              and run commands.
            </p>
          </div>
          <Button
            onClick={() => void power("start")}
            disabled={pending !== null}
          >
            <HugeiconsIcon icon={PlayIcon} data-icon="inline-start" />
            {pending === "start" ? "Starting…" : "Start server"}
          </Button>
        </div>
      )}

      <form
        method="post"
        onSubmit={handleSubmit}
        className="flex shrink-0 items-center gap-2 rounded-lg border-t px-3 py-2 focus-within:ring-3 focus-within:ring-inset focus-within:ring-ring/50"
      >
        <span
          aria-hidden
          className="ml-1 shrink-0 font-mono text-muted-foreground"
        >
          ›
        </span>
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
            offline
              ? "Start the server to use the console"
              : canSend
                ? "Type a command, e.g. list…"
                : "Console not available yet"
          }
          className="border-none bg-transparent px-1 font-mono text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <Button
          type="submit"
          size="icon"
          variant="ghost"
          disabled={!canSend || !command.trim()}
          aria-label="Send command"
        >
          <HugeiconsIcon icon={SendHorizontalIcon} />
        </Button>
      </form>
    </div>
  );
}
