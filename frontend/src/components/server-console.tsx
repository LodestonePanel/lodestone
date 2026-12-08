"use client";

import { ArrowDown, ChevronRight, Copy, Play, RotateCw, SendHorizontal, X } from "lucide-react";
import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getServerLogs, sendServerCommand } from "@/lib/api";
import { cn } from "@/lib/utils";

const MAX_HISTORY = 50;
const MAX_LINES = 5000;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/g;
const ESCAPE = String.fromCharCode(27);

type Connection = "connecting" | "open" | "closed";
type Span = { text: string; style?: CSSProperties };
type Line = Span[];
type LogLevel = "error" | "warn" | "success" | "info";

const ANSI_FOREGROUNDS = Array.from({ length: 16 }, (_, index) => `var(--ansi-${index})`);
const ANSI_BACKGROUNDS = Array.from({ length: 16 }, (_, index) => `var(--ansi-bg-${index})`);

type AnsiState = {
  fg?: string;
  bg?: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
};

/** Semantic colors from the ANSI palette so console text follows the theme. */
const LOG_LEVEL_COLORS: Record<LogLevel, string> = {
  error: "31",
  warn: "33",
  success: "32",
  info: "37",
};

const ERROR_LINE_PATTERN = /error|exception|fatal|critical|caused by|traceback|at \S+\(/i;
const WARNING_LINE_PATTERN = /warn|deprecat/i;
const SUCCESS_LINE_PATTERN = /build successful|done \(|done!|done loading|✔|✓/i;

function detectLogLevel(line: string): LogLevel {
  if (ERROR_LINE_PATTERN.test(line)) return "error";
  if (WARNING_LINE_PATTERN.test(line)) return "warn";
  if (SUCCESS_LINE_PATTERN.test(line)) return "success";
  return "info";
}

/** Plain lines have no styling left after the backend read them, so tag them. */
function applyLogColor(line: string): string {
  if (line.includes(ESCAPE)) return line;
  const code = LOG_LEVEL_COLORS[detectLogLevel(line)];
  return `\x1b[${code}m${line}`;
}

function applyCode(state: AnsiState, code: number): AnsiState {
  if (code === 0) return { bold: false, italic: false, underline: false };
  if (code === 1) return { ...state, bold: true };
  if (code === 2) return { ...state, bold: false };
  if (code === 3) return { ...state, italic: true };
  if (code === 4) return { ...state, underline: true };
  if (code === 22) return { ...state, bold: false };
  if (code === 23) return { ...state, italic: false };
  if (code === 24) return { ...state, underline: false };
  if (code >= 30 && code <= 37) return { ...state, fg: ANSI_FOREGROUNDS[code - 30] };
  if (code >= 90 && code <= 97) return { ...state, fg: ANSI_FOREGROUNDS[code - 90 + 8] };
  if (code >= 40 && code <= 47) return { ...state, bg: ANSI_BACKGROUNDS[code - 40] };
  if (code >= 100 && code <= 107) return { ...state, bg: ANSI_BACKGROUNDS[code - 100 + 8] };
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
      Object.assign(state, { fg: `rgb(${codes[2]}, ${codes[3]}, ${codes[4]})` });
    } else if (codes[0] === 48 && codes[1] === 2) {
      Object.assign(state, { bg: `rgb(${codes[2]}, ${codes[3]}, ${codes[4]})` });
    } else if (codes[0] === 38 && codes[1] === 5) {
      Object.assign(state, { fg: ANSI_FOREGROUNDS[codes[2] % 16] });
    } else if (codes[0] === 48 && codes[1] === 5) {
      Object.assign(state, { bg: ANSI_BACKGROUNDS[codes[2] % 16] });
    } else {
      for (const code of codes) state = applyCode(state, code);
    }
    last = pattern.lastIndex;
    match = pattern.exec(text);
  }
  push(text.slice(last));
  return spans.length ? spans : [{ text: "" }];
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
      <mark key={`${index}-${cursor}`} className="rounded-xs bg-amber-300/50 text-inherit">
        {text.slice(index, index + needle.length)}
      </mark>,
    );
    cursor = index + needle.length;
    index = lower.indexOf(needle, cursor);
  }
  parts.push(linkify(text.slice(cursor)));
  return parts;
}

/**
 * Granite streams console events over a WebSocket; Lodestone polls `podman
 * logs` instead. Everything else — ANSI colors, follow/search/history, power
 * and command controls — behaves the same way.
 */
export function ServerConsole() {
  const { server, power, pending } = useServerLive();
  const id = server.id;
  const offline =
    server.status !== "running" && server.status !== "starting" && server.status !== "restarting";
  const [connection, setConnection] = useState<Connection>("connecting");
  const [attempt, setAttempt] = useState(0);
  const [command, setCommand] = useState("");
  const [searchActive, setSearchActive] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [lines, setLines] = useState<Array<{ id: number; spans: Line }>>([]);
  const [following, setFollowing] = useState(true);
  const [unseen, setUnseen] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const logsRef = useRef<string[]>([]);
  const followOutput = useRef(true);
  const lastScrollTop = useRef(0);
  const nextLineId = useRef(0);
  const history = useRef<string[]>([]);
  const historyIndex = useRef(-1);
  const previousOffline = useRef<boolean | null>(null);

  const append = useCallback((text: string) => {
    const parsed = text.split(/\r?\n/).map((value) => ({
      id: nextLineId.current++,
      spans: parseAnsi(applyLogColor(value)),
    }));
    setLines((previous) => [...previous, ...parsed].slice(-MAX_LINES));
    if (!followOutput.current) setUnseen((count) => count + parsed.length);
  }, []);

  const appendSystem = useCallback((text: string) => append(`\x1b[90m${text}`), [append]);
  const appendError = useCallback((text: string) => append(`\x1b[31m${text}`), [append]);

  const setFollow = useCallback((value: boolean) => {
    followOutput.current = value;
    setFollowing(value);
    if (value) setUnseen(0);
  }, []);

  const scrollToLatest = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    lastScrollTop.current = element.scrollTop;
  }, []);

  // Runs after new lines are in the DOM, so the scroll height is final.
  useLayoutEffect(() => {
    if (followOutput.current) scrollToLatest();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [lines, scrollToLatest]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (followOutput.current) scrollToLatest();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [scrollToLatest]);

  // Reset the terminal when the server goes offline or the log stream is
  // reopened after a reconnect.
  useEffect(() => {
    if (previousOffline.current === offline && attempt === 0) return;
    previousOffline.current = offline;
    logsRef.current = [];
    nextLineId.current = 0;
    setLines([]);
    setUnseen(0);
    setFollow(true);
    if (offline) {
      setConnection("closed");
      appendSystem("The server is offline. Start it to open the console.");
    } else {
      setConnection("connecting");
      appendSystem(attempt === 0 ? "Connecting to console…" : "Reconnecting to console…");
    }
  }, [offline, attempt, appendSystem, setFollow]);

  // Poll the backend's log endpoint and only append lines we have not seen.
  useEffect(() => {
    if (offline) return;
    let active = true;

    const poll = async () => {
      try {
        const response = await getServerLogs(id);
        if (!active) return;
        const next = response.lines;
        const previous = logsRef.current;
        if (previous.length === 0) {
          logsRef.current = next;
          if (next.length > 0) append(next.join("\n"));
        } else if (
          next.length >= previous.length &&
          next.every((line, index) => index >= previous.length || line === previous[index])
        ) {
          const added = next.slice(previous.length);
          if (added.length > 0) {
            logsRef.current = next;
            append(added.join("\n"));
          }
        } else {
          // The tail rotated or the container restarted; reload the stream.
          logsRef.current = next;
          nextLineId.current = 0;
          setLines([]);
          appendSystem("Console output restarted.");
          if (next.length > 0) append(next.join("\n"));
        }
        if (connection !== "open") setConnection("open");
      } catch {
        if (active) setConnection("closed");
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
    // Reconnecting (`attempt`) and connection changes intentionally restart
    // the poll loop even though they are read by nested callbacks.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [id, offline, attempt, append, appendSystem, connection]);

  useEffect(() => {
    if (searchActive) searchRef.current?.focus();
  }, [searchActive]);

  // Ctrl/Cmd+F searches the terminal instead of the page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchActive(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const canSend = connection === "open" && server.status === "running" && pending === null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || !canSend) return;
    try {
      await sendServerCommand(id, trimmed);
      append(`\x1b[36m> ${trimmed}`);
      setFollow(true);
      if (history.current[0] !== trimmed) {
        history.current = [trimmed, ...history.current].slice(0, MAX_HISTORY);
      }
      historyIndex.current = -1;
      setCommand("");
    } catch (cause) {
      appendError(cause instanceof Error ? cause.message : "The command failed.");
    }
  };

  const handleCommandKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const next =
      event.key === "ArrowUp"
        ? Math.min(historyIndex.current + 1, history.current.length - 1)
        : historyIndex.current - 1;
    historyIndex.current = Math.max(next, -1);
    setCommand(historyIndex.current >= 0 ? history.current[historyIndex.current] : "");
  };

  const handleSearch = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setSearchActive(false);
      return;
    }
    if (event.key !== "Enter" || !searchTerm) return;
    event.preventDefault();
    const container = scrollRef.current;
    if (!container) return;
    const query = searchTerm.toLowerCase();
    const elements = [...container.querySelectorAll<HTMLElement>("[data-line]")];
    const matches = elements.filter((element) =>
      element.textContent?.toLowerCase().includes(query),
    );
    if (matches.length === 0) return;
    const current = matches.findIndex(
      (element) => element.getBoundingClientRect().top >= container.getBoundingClientRect().top,
    );
    const target =
      matches[
        event.shiftKey
          ? (current - 1 + matches.length) % matches.length
          : (current + 1) % matches.length
      ];
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const clearTerminal = () => {
    // Keep the polling baseline so cleared output is not re-appended.
    setLines([]);
    setUnseen(0);
    setFollow(true);
  };
  const copySelection = () => {
    const selection = window.getSelection()?.toString();
    if (selection) void navigator.clipboard.writeText(selection);
  };
  const reconnect = () => setAttempt((value) => value + 1);

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b bg-muted/20 px-3 py-2">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "size-2 rounded-full",
                canSend
                  ? "bg-emerald-500"
                  : connection === "closed" || server.status === "dead"
                    ? "bg-destructive"
                    : "animate-pulse bg-amber-500 motion-reduce:animate-none",
              )}
            />
            <span className="font-mono text-sm font-medium">console</span>
          </div>
          <div className="flex items-center gap-1 border-l pl-3">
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
                <X className="size-4" />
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
                <Copy className="size-4" />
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
                <ChevronRight className={cn("size-4", searchActive && "rotate-90")} />
              </TooltipTrigger>
              <TooltipContent>{searchActive ? "Close search" : "Search (Ctrl+F)"}</TooltipContent>
            </Tooltip>
          </div>
          {offline ? (
            <Button
              size="sm"
              onClick={() => void power("start")}
              disabled={pending !== null || server.status === "starting"}
            >
              <Play data-icon="inline-start" />
              {pending === "start" ? "Starting…" : "Start server"}
            </Button>
          ) : (
            connection === "closed" &&
            server.status !== "dead" && (
              <Button size="sm" variant="ghost" onClick={reconnect}>
                <RotateCw data-icon="inline-start" />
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
              <X className="size-4" />
            </Button>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            role="log"
            aria-label="Server console output"
            aria-live="polite"
            style={{ fontFamily: "var(--app-font-mono)" }}
            className="terminal-scroll min-h-0 flex-1 overflow-auto bg-background px-3 py-2 font-mono text-[13px] leading-[1.6]"
            onScroll={(event) => {
              const element = event.currentTarget;
              const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 32;
              if (atBottom) {
                if (!followOutput.current) setFollow(true);
              } else if (element.scrollTop < lastScrollTop.current && followOutput.current) {
                setFollow(false);
              }
              lastScrollTop.current = element.scrollTop;
            }}
          >
            {lines.map(({ id: lineId, spans }) => {
              let offset = 0;
              return (
                <div key={lineId} data-line={lineId} className="whitespace-pre-wrap break-all">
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
              <ArrowDown data-icon="inline-start" />
              {unseen > 0
                ? `${unseen > 999 ? "999+" : unseen} new ${unseen === 1 ? "message" : "messages"}`
                : "Jump to latest"}
            </Button>
          )}
        </div>

        {offline && (
          <p
            role="status"
            className="shrink-0 border-t bg-muted/20 px-3 py-1.5 text-xs text-muted-foreground"
          >
            Server is offline. Start it to follow the log and run commands.
          </p>
        )}

        <form
          method="post"
          onSubmit={(event) => void handleSubmit(event)}
          className="flex shrink-0 items-center gap-2 rounded-lg border-t px-3 py-2 focus-within:ring-3 focus-within:ring-inset focus-within:ring-ring/50"
        >
          <span aria-hidden className="ml-1 shrink-0 font-mono text-muted-foreground">
            ›
          </span>
          <Input
            name="command"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={handleCommandKeyDown}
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
            style={{ fontFamily: "var(--app-font-mono)" }}
            className="border-none bg-transparent px-1 font-mono text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <Button
            type="submit"
            size="icon"
            variant="ghost"
            disabled={!canSend || !command.trim()}
            aria-label="Send command"
          >
            <SendHorizontal />
          </Button>
        </form>
      </div>
    </TooltipProvider>
  );
}
