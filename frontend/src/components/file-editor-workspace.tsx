"use client";

import {
  BracesIcon,
  CheckIcon,
  ChevronRightIcon,
  DownloadIcon,
  FileCodeIcon,
  Loader2Icon,
  SaveIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { CodeEditor } from "@/components/code-editor";
import { useFileEditor } from "@/components/file-editor-provider";
import { FileTree } from "@/components/file-tree";
import { Button } from "@/components/ui/button";
import { editorBase, fileName } from "@/lib/editor";
import { cn } from "@/lib/utils";

/** Set when arrow keys move between tabs so the new route can restore focus. */
let pendingTabFocus = false;

/** Human-readable language label from the file extension. */
function languageLabel(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "yml":
    case "yaml":
      return "YAML";
    case "json":
    case "mcmeta":
      return "JSON";
    case "properties":
      return "Properties";
    case "toml":
      return "TOML";
    case "sk":
      return "Skript";
    case "conf":
    case "cfg":
    case "ini":
      return "Configuration";
    default:
      return "Plain text";
  }
}

export function FileEditorWorkspace({
  serverId,
  path,
}: {
  serverId: number;
  path: string;
}) {
  const { tabs, files, canWrite, switchTab, closeTab, save, retry, download } =
    useFileEditor();
  const sectionRef = useRef<HTMLElement>(null);
  const tablistRef = useRef<HTMLDivElement>(null);
  const editorAreaRef = useRef<HTMLDivElement>(null);
  const file = files[path];
  const dirtyCount = Object.values(files).filter((f) => f.dirty).length;
  const [height, setHeight] = useState<string | null>(null);

  // The server header above the workbench varies in height with its content,
  // so a hard-coded viewport offset always leaves the status bar below the
  // fold. Measure the panel's document position instead and fill the space
  // that is actually left (with a usable minimum on small screens).
  useLayoutEffect(() => {
    const update = () => {
      const section = sectionRef.current;
      if (!section) return;
      const top = section.getBoundingClientRect().top + window.scrollY;
      // On phones the stacked server header leaves too little room for a
      // usable editor, so keep a taller panel and let the page scroll there.
      const minimum = window.innerWidth < 768 ? 608 : 448;
      setHeight(
        `max(${minimum}px, calc(100dvh - ${Math.round(top)}px - 1rem))`,
      );
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    if (!path) return;
    const active = tablistRef.current?.querySelector('[aria-selected="true"]');
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // A client-side route change keeps the outgoing tree hidden in the DOM
    // briefly; move focus into the newly active tab once it commits.
    if (pendingTabFocus) {
      pendingTabFocus = false;
      tablistRef.current
        ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?.focus();
    }
  }, [path]);

  const handleTabKeys = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (
        event.key !== "ArrowLeft" &&
        event.key !== "ArrowRight" &&
        event.key !== "Home" &&
        event.key !== "End"
      ) {
        return;
      }
      event.preventDefault();
      const index = tabs.indexOf(path);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? tabs.length - 1
            : event.key === "ArrowLeft"
              ? (index - 1 + tabs.length) % tabs.length
              : (index + 1) % tabs.length;
      const target = tabs[next];
      if (!target) return;
      pendingTabFocus = true;
      switchTab(target);
    },
    [path, switchTab, tabs],
  );

  const status =
    file?.status === "loading"
      ? "Loading…"
      : file?.status === "saving"
        ? "Saving…"
        : file?.dirty
          ? "Unsaved changes"
          : file?.status === "error"
            ? "Could not load"
            : "Saved";

  const statusTone =
    file?.status === "error"
      ? "text-destructive"
      : file?.dirty
        ? "text-amber-600 dark:text-amber-400"
        : "text-emerald-600 dark:text-emerald-400";

  return (
    <section
      ref={sectionRef}
      aria-label="File editor"
      style={height ? { height } : undefined}
      className="-mt-6 flex h-[calc(100dvh-14rem)] min-h-[28rem] w-full flex-col overflow-hidden rounded-lg border bg-card shadow-sm md:h-[calc(100dvh-12rem)]"
    >
      {/* Top toolbar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b bg-card px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300">
            <BracesIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">File Editor</h2>
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-0.5 text-[11px] text-muted-foreground"
            >
              {path.split("/").map((segment, index, segments) => (
                <span
                  key={segments.slice(0, index + 1).join("/")}
                  className="flex items-center gap-0.5"
                >
                  {index > 0 && <ChevronRightIcon className="size-3" />}
                  <span
                    className={cn(
                      "truncate",
                      index === segments.length - 1 && "text-foreground",
                    )}
                  >
                    {segment}
                  </span>
                </span>
              ))}
            </nav>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {dirtyCount > 0 && (
            <span className="hidden rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 sm:inline dark:text-amber-300">
              {dirtyCount} unsaved
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => download(path)}
            disabled={file?.status === "loading"}
            aria-label="Download file"
            title="Download"
          >
            <DownloadIcon className="size-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => save(path)}
            disabled={!canWrite || !file?.dirty || file?.status === "saving"}
            aria-keyshortcuts="Control+S Meta+S"
          >
            {file?.status === "saving" ? (
              <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <SaveIcon className="size-4" />
            )}
            Save
          </Button>
          <Link
            href={editorBase(serverId)}
            aria-label="Open file manager"
            title="File manager"
            className="ml-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <XIcon className="size-4" />
          </Link>
        </div>
      </header>

      {/* Tab strip */}
      <div
        ref={tablistRef}
        role="tablist"
        aria-label="Open files"
        onKeyDown={handleTabKeys}
        className="flex h-10 shrink-0 items-stretch gap-0.5 overflow-x-auto border-b bg-muted/20 px-1.5"
      >
        {tabs.map((tab) => {
          const entry = files[tab];
          const active = tab === path;
          return (
            <div
              key={tab}
              role="presentation"
              className={cn(
                "group relative flex shrink-0 items-center",
                active
                  ? "bg-card text-foreground"
                  : "text-muted-foreground hover:bg-accent/50",
              )}
            >
              {/* Active tab top accent */}
              {active && (
                <span className="absolute inset-x-2 top-0 h-0.5 rounded-full bg-[var(--granite-clay)]" />
              )}
              <button
                type="button"
                role="tab"
                id={`editor-tab-${encodeURIComponent(tab)}`}
                aria-controls={`editor-panel-${encodeURIComponent(tab)}`}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                title={tab}
                onClick={() => switchTab(tab)}
                className="flex h-full min-w-0 cursor-pointer items-center gap-2 py-1.5 pl-3 pr-1 text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50"
              >
                <FileCodeIcon
                  className={cn(
                    "size-3.5 shrink-0",
                    active
                      ? "text-[var(--granite-clay)]"
                      : "text-muted-foreground",
                  )}
                />
                <span
                  className={cn(
                    "max-w-36 truncate",
                    active && "font-medium",
                    entry?.dirty && "italic",
                  )}
                >
                  {fileName(tab)}
                </span>
                {entry?.dirty && (
                  <span
                    role="img"
                    aria-label="Unsaved changes"
                    className="size-1.5 shrink-0 rounded-full bg-amber-500"
                  />
                )}
              </button>
              <button
                type="button"
                aria-label={`Close ${fileName(tab)}`}
                tabIndex={active ? 0 : -1}
                onClick={() => closeTab(tab)}
                className="mr-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground/60 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50"
              >
                <XIcon className="size-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Main workbench */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <FileTree serverId={serverId} />
        <div
          ref={editorAreaRef}
          id={`editor-panel-${encodeURIComponent(path)}`}
          role="tabpanel"
          aria-labelledby={`editor-tab-${encodeURIComponent(path)}`}
          className="relative min-h-0 flex-1 bg-background"
        >
          {(!file || file.status === "loading") && (
            <div className="grid h-full place-items-center gap-3 text-sm text-muted-foreground">
              <Loader2Icon className="size-5 animate-spin motion-reduce:animate-none" />
              Opening {fileName(path)}…
            </div>
          )}
          {file && file.status !== "loading" && <CodeEditor path={path} />}
          {file?.status === "error" && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-background p-6 text-center">
              <div className="max-w-sm">
                <TriangleAlertIcon className="mx-auto size-8 text-destructive" />
                <p className="mt-3 font-medium">Could not open this file</p>
                <p className="mt-1 text-sm break-words text-muted-foreground">
                  {file.error?.message}
                </p>
                <div className="mt-4 flex justify-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => retry(path)}
                  >
                    Try again
                  </Button>
                  {file.error?.canDownload && (
                    <Button type="button" onClick={() => download(path)}>
                      <DownloadIcon data-icon="inline-start" />
                      Download instead
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Status bar */}
      <footer className="flex h-7 shrink-0 items-center justify-between gap-3 border-t bg-muted/30 px-3 text-[11px] text-muted-foreground tabular-nums">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <CheckIcon className={cn("size-3", statusTone)} />
            <span aria-live="polite" className={statusTone}>
              {status}
            </span>
          </span>
          <span className="hidden sm:inline">{languageLabel(path)}</span>
        </div>
        <div className="flex items-center gap-3">
          <span
            className="hidden font-mono sm:inline"
            title={path}
            translate="no"
          >
            {path}
          </span>
          <span className="font-mono">UTF-8</span>
          <span>LF</span>
        </div>
      </footer>
    </section>
  );
}
