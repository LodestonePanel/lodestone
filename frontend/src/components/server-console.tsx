"use client";

import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import {
  ChevronRightIcon,
  CopyIcon,
  RotateCwIcon,
  SendHorizontalIcon,
  XIcon,
} from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useServerLive } from "@/components/server-live";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ConsoleEvent, ServerStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import "@xterm/xterm/css/xterm.css";

const MAX_HISTORY = 50;

type Connection = "connecting" | "open" | "closed";

/** Granite palette as concrete hex colors for consistent terminal rendering. */
function terminalTheme(mode: "light" | "dark") {
  const dark = mode === "dark";
  return {
    background: dark ? "#18181b" : "#ffffff",
    foreground: dark ? "#f4f4f5" : "#18181b",
    cursor: dark ? "#d99b6e" : "#b8794f",
    cursorAccent: dark ? "#18181b" : "#ffffff",
    selectionBackground: dark ? "#3f3f4666" : "#d4d4d866",
    black: dark ? "#f4f4f5" : "#18181b",
    red: dark ? "#f87171" : "#dc2626",
    green: dark ? "#4ade80" : "#16a34a",
    yellow: dark ? "#fbbf24" : "#a16207",
    blue: dark ? "#60a5fa" : "#2563eb",
    magenta: dark ? "#c084fc" : "#9333ea",
    cyan: dark ? "#22d3ee" : "#0891b2",
    white: dark ? "#f4f4f5" : "#18181b",
    brightBlack: dark ? "#a1a1aa" : "#71717a",
    brightRed: dark ? "#f87171" : "#dc2626",
    brightGreen: dark ? "#4ade80" : "#16a34a",
    brightYellow: dark ? "#fbbf24" : "#a16207",
    brightBlue: dark ? "#60a5fa" : "#2563eb",
    brightMagenta: dark ? "#c084fc" : "#9333ea",
    brightCyan: dark ? "#22d3ee" : "#0891b2",
    brightWhite: dark ? "#f4f4f5" : "#18181b",
  };
}

export function ServerConsole({ serverId }: { serverId: number }) {
  const { revision, refresh } = useServerLive();
  const { theme } = useTheme();
  const [connection, setConnection] = useState<Connection>("connecting");
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [command, setCommand] = useState("");
  const [searchActive, setSearchActive] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const terminalRef = useRef<Terminal | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const followOutput = useRef(true);
  const history = useRef<string[]>([]);
  const historyIndex = useRef(-1);
  const initializedRef = useRef(false);

  // Initialize xterm.js terminal once. Theme updates are handled by the
  // dedicated effect below, so `theme` is intentionally not a dependency here.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see comment above
  useEffect(() => {
    if (initializedRef.current) return;

    // xterm measures cells with canvas, which cannot resolve CSS variables.
    // Resolve the font stack to a concrete string before handing it over,
    // otherwise cell widths drift from the rendered text (odd letter spacing).
    const fontFamily =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--font-jetbrains-mono")
        .trim() || "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    const terminal = new Terminal({
      cursorBlink: true,
      cursorStyle: "block",
      fontFamily,
      fontSize: 13,
      lineHeight: 1.5,
      letterSpacing: 0,
      theme: terminalTheme(theme),
      scrollback: 10000,
      disableStdin: true,
      allowProposedApi: true,
      // xterm mirrors output into an accessible live region.
      screenReaderMode: true,
    });

    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    const webLinksAddon = new WebLinksAddon();

    terminal.loadAddon(fitAddon);
    terminal.loadAddon(searchAddon);
    terminal.loadAddon(webLinksAddon);

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;
    searchAddonRef.current = searchAddon;

    if (containerRef.current) {
      terminal.open(containerRef.current);
      fitAddon.fit();
      // Re-fit once the webfont is available so cell measurements use the
      // real glyph metrics instead of the fallback face.
      void document.fonts.ready.then(() => {
        if (initializedRef.current) fitAddon.fit();
      });
    }

    initializedRef.current = true;

    // Theme changes are applied via setOption in a separate effect below.

    return () => {
      terminal.dispose();
      fitAddon.dispose();
      searchAddon.dispose();
      webLinksAddon.dispose();
      initializedRef.current = false;
    };
  }, []);

  // Re-apply the Granite palette when light/dark mode changes.
  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal || !initializedRef.current) return;
    terminal.options.theme = terminalTheme(theme);
  }, [theme]);

  // Fit terminal when container resizes
  useLayoutEffect(() => {
    if (fitAddonRef.current && terminalRef.current) {
      fitAddonRef.current.fit();
    }
  });

  // WebSocket connection
  useEffect(() => {
    if (!terminalRef.current) return;

    const append = (text: string) => {
      terminalRef.current?.write(`${text}\r\n`);
      // Auto-scroll to bottom if user was at bottom
      if (followOutput.current) {
        terminalRef.current?.scrollToBottom();
      }
    };

    const appendSystem = (text: string) => {
      terminalRef.current?.write(`\x1b[90m${text}\x1b[0m\r\n`);
    };

    const appendError = (text: string) => {
      terminalRef.current?.write(`\x1b[31m${text}\x1b[0m\r\n`);
    };

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(
      `${protocol}//${window.location.host}/v1/servers/${serverId}/console`,
    );
    socketRef.current = socket;

    // Clear terminal and show connecting message
    terminalRef.current.clear();
    appendSystem(
      attempt === 0 && revision === 0
        ? "Connecting to console…"
        : "Reconnecting to console…",
    );
    setConnection("connecting");

    const isCurrent = () => socketRef.current === socket;
    let closedByServer = false;
    let previousStatus: ServerStatus | null = null;

    socket.onopen = () => {
      if (isCurrent()) {
        setConnection("open");
      }
    };

    socket.onmessage = (message) => {
      if (!isCurrent()) return;
      const event = JSON.parse(String(message.data)) as ConsoleEvent;
      switch (event.type) {
        case "log":
          // Write raw line, preserving ANSI if present
          append(event.line);
          break;
        case "status":
          setStatus(event.status);
          if (previousStatus === "provisioning") {
            void refresh();
          }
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
          if (!event.ok) {
            appendError(event.output || "The command failed.");
          } else if (event.output) {
            append(event.output);
          }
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
      if (!closedByServer) {
        appendSystem("Disconnected from the console.");
      }
    };

    return () => {
      socketRef.current = null;
      socket.close();
    };
  }, [serverId, attempt, revision, refresh]);

  // Handle scroll to track if user is at bottom
  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;

    const onScroll = (amount: number) => {
      const buffer = terminal.buffer.active;
      followOutput.current = amount >= buffer.length - 5;
    };

    const disposable = terminal.onScroll(onScroll);
    return () => disposable.dispose();
  }, []);

  const reconnect = useCallback(() => {
    setStatus(null);
    setAttempt((value) => value + 1);
  }, []);

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const socket = socketRef.current;
      const trimmed = command.trim();
      if (!trimmed || !socket || socket.readyState !== WebSocket.OPEN) {
        return;
      }

      socket.send(JSON.stringify({ type: "command", command: trimmed }));
      // Echo command locally with prompt
      terminalRef.current?.write(`\r\n\x1b[36m> ${trimmed}\x1b[0m\r\n`);
      followOutput.current = true;

      if (history.current[0] !== trimmed) {
        history.current = [trimmed, ...history.current].slice(0, MAX_HISTORY);
      }
      historyIndex.current = -1;
      setCommand("");
    },
    [command],
  );

  // Arrow keys for command history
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

  // Search handling
  const handleSearch = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (searchAddonRef.current && searchTerm) {
          if (event.shiftKey) {
            searchAddonRef.current.findPrevious(searchTerm);
          } else {
            searchAddonRef.current.findNext(searchTerm);
          }
        }
      } else if (event.key === "Escape") {
        setSearchActive(false);
        searchAddonRef.current?.clearDecorations();
      }
    },
    [searchTerm],
  );

  const toggleSearch = useCallback(() => {
    setSearchActive((prev) => {
      const next = !prev;
      if (!next) {
        searchAddonRef.current?.clearDecorations();
      }
      return next;
    });
  }, []);

  const clearTerminal = useCallback((_event?: React.MouseEvent) => {
    terminalRef.current?.clear();
  }, []);

  const copySelection = useCallback((_event?: React.MouseEvent) => {
    const selection = terminalRef.current?.getSelection();
    if (selection) {
      navigator.clipboard.writeText(selection);
    }
  }, []);

  const canSend = connection === "open" && status === "ready";

  return (
    <div className="flex h-[32rem] w-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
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
              {canSend
                ? "connected"
                : connection === "closed"
                  ? "disconnected"
                  : status === "provisioning"
                    ? "creating server"
                    : "connecting"}
            </span>
          </div>
          <div className="flex items-center gap-1 ml-4 border-l pl-3">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={clearTerminal}
                    aria-label="Clear terminal"
                    disabled={terminalRef.current?.buffer.active.length === 0}
                  />
                }
              >
                <XIcon className="size-4" />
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
                    className="h-7 w-7"
                    onClick={copySelection}
                    aria-label="Copy selection"
                  />
                }
              >
                <CopyIcon className="size-4" />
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
                    className="h-7 w-7"
                    onClick={toggleSearch}
                    aria-label={searchActive ? "Close search" : "Search"}
                  />
                }
              >
                <ChevronRightIcon
                  className={cn("size-4", searchActive && "rotate-90")}
                />
              </TooltipTrigger>
              <TooltipContent>
                {searchActive ? "Close search" : "Search (Ctrl+F)"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
        {connection === "closed" && status !== "failed" && (
          <Button size="sm" variant="ghost" onClick={reconnect}>
            <RotateCwIcon data-icon="inline-start" />
            Reconnect
          </Button>
        )}
      </div>

      {/* Search bar */}
      {searchActive && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-3 py-2 focus-within:ring-3 focus-within:ring-inset focus-within:ring-ring/50">
          <Input
            type="text"
            placeholder="Search…"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            onKeyDown={handleSearch}
            autoFocus
            className="min-w-0 max-w-64 flex-1 border-none bg-transparent shadow-none focus-visible:ring-0"
            aria-label="Search terminal"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() =>
              searchAddonRef.current &&
              searchTerm &&
              searchAddonRef.current.findPrevious(searchTerm)
            }
            aria-label="Previous match"
            disabled={!searchAddonRef.current || !searchTerm}
          >
            <ChevronRightIcon className="size-4 -rotate-90" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() =>
              searchAddonRef.current &&
              searchTerm &&
              searchAddonRef.current.findNext(searchTerm)
            }
            aria-label="Next match"
            disabled={!searchAddonRef.current || !searchTerm}
          >
            <ChevronRightIcon className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setSearchActive(false)}
            aria-label="Close search"
          >
            <XIcon className="size-4" />
          </Button>
        </div>
      )}

      <div
        ref={containerRef}
        className="terminal-area min-h-0 flex-1 overflow-hidden bg-background"
      ></div>

      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 items-center gap-2 rounded-lg border-t px-3 py-2 focus-within:ring-3 focus-within:ring-ring/50"
      >
        <span
          aria-hidden
          className="ml-1 size-4 shrink-0 text-muted-foreground font-mono"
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
            canSend ? "Type a command, e.g. list…" : "Console not available yet"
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
          <SendHorizontalIcon />
        </Button>
      </form>
    </div>
  );
}
