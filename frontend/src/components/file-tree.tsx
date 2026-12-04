"use client";

import {
  ChevronRightIcon,
  FileCodeIcon,
  Folder01Icon,
  FolderOpenIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useFileEditor } from "@/components/file-editor-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  cachedListing,
  clearFileCache,
  setCachedListing,
} from "@/lib/file-cache";
import { errorMessage, filesUrl, joinPath, parentPath } from "@/lib/files";
import type { FileEntry, FileListResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

type FolderState = {
  entries: FileEntry[];
  status: "loading" | "ready" | "error";
  error?: string;
};

/** Map file extensions to a subtle color for the icon. */
const fileColors: Record<string, string> = {
  yml: "text-emerald-600 dark:text-emerald-400",
  yaml: "text-emerald-600 dark:text-emerald-400",
  json: "text-amber-600 dark:text-amber-400",
  properties: "text-violet-600 dark:text-violet-400",
  conf: "text-sky-600 dark:text-sky-400",
  cfg: "text-sky-600 dark:text-sky-400",
  toml: "text-sky-600 dark:text-sky-400",
  sk: "text-pink-600 dark:text-pink-400",
  txt: "text-muted-foreground",
  md: "text-muted-foreground",
};

function iconColor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  return ext ? fileColors[ext] : undefined;
}

export function FileTree({ serverId }: { serverId: number }) {
  const { activePath, openFile } = useFileEditor();
  const [folders, setFolders] = useState<Record<string, FolderState>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set([""]));
  const [collapsed, setCollapsed] = useState(false);

  const load = useCallback(
    async (path: string) => {
      const cached = cachedListing(serverId, path);
      setFolders((previous) => ({
        ...previous,
        [path]: {
          entries: cached?.entries ?? previous[path]?.entries ?? [],
          status: cached ? "ready" : "loading",
        },
      }));
      // Fresh entries need no request at all; stale ones revalidate silently.
      if (cached && !cached.stale) return;
      try {
        const response = await fetch(filesUrl(serverId, "", { path }));
        if (!response.ok) {
          throw new Error(
            await errorMessage(response, "Could not load this folder."),
          );
        }
        const data = (await response.json()) as FileListResponse;
        setCachedListing(serverId, path, data.entries);
        setFolders((previous) => ({
          ...previous,
          [path]: { entries: data.entries, status: "ready" },
        }));
      } catch (cause) {
        setFolders((previous) => ({
          ...previous,
          [path]: {
            entries: previous[path]?.entries ?? [],
            status: "error",
            error:
              cause instanceof Error
                ? cause.message
                : "Could not load this folder.",
          },
        }));
      }
    },
    [serverId],
  );

  useEffect(() => {
    void load("");
  }, [load]);

  // Reveal the active file when arriving at a deep URL directly.
  useEffect(() => {
    if (!activePath) return;
    const parents: string[] = [];
    let current = parentPath(activePath);
    while (current) {
      parents.unshift(current);
      current = parentPath(current);
    }
    setExpanded((previous) => {
      const next = new Set(previous);
      for (const parent of parents) next.add(parent);
      next.add("");
      return next;
    });
    for (const parent of parents) {
      if (!folders[parent]) void load(parent);
    }
  }, [activePath, load, folders]);

  function toggle(path: string) {
    const opening = !expanded.has(path);
    setExpanded((previous) => {
      const next = new Set(previous);
      if (opening) next.add(path);
      else next.delete(path);
      return next;
    });
    if (opening && !folders[path]) void load(path);
  }

  // Refresh every open folder, not just the root: edits made in the manager
  // can change the contents of any expanded directory.
  const refreshTree = useCallback(() => {
    clearFileCache(serverId);
    for (const path of expanded) void load(path);
  }, [expanded, load, serverId]);

  function row(entry: FileEntry, parent: string, depth: number): ReactNode {
    const path = joinPath(parent, entry.name);
    const isFolder = entry.kind === "directory";
    const isExpanded = expanded.has(path);
    const active = !isFolder && activePath === path;
    const color = iconColor(entry.name);
    // Non-navigable entries (symlinks, special files) must not look or act
    // clickable — render them as plain rows instead of focusable dead buttons.
    const interactive = entry.kind !== "other";
    const rowClass = cn(
      "group relative flex min-h-9 w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors",
      interactive
        ? "cursor-pointer outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
        : "cursor-default opacity-60 select-none",
      active
        ? "bg-accent font-medium text-foreground"
        : "text-muted-foreground",
    );
    const content = (
      <>
        {/* Active file indicator bar */}
        {active && (
          <span className="absolute inset-y-0 left-0 w-1 rounded-r-sm bg-[var(--lodestone-clay)]" />
        )}
        <span
          style={{ paddingLeft: `${depth * 16}px` }}
          className="flex items-center gap-2 min-w-0 flex-1"
        >
          {isFolder ? (
            <HugeiconsIcon
              icon={ChevronRightIcon}
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground/60 transition-transform motion-reduce:transition-none",
                isExpanded && "rotate-90",
              )}
            />
          ) : (
            <span className="size-3.5 shrink-0" />
          )}
          {isFolder ? (
            isExpanded ? (
              <HugeiconsIcon
                icon={FolderOpenIcon}
                className="size-4 shrink-0 fill-amber-500/10 text-amber-600 dark:text-amber-400"
              />
            ) : (
              <HugeiconsIcon
                icon={Folder01Icon}
                className="size-4 shrink-0 fill-amber-500/10 text-amber-600 dark:text-amber-400"
              />
            )
          ) : (
            <HugeiconsIcon
              icon={FileCodeIcon}
              className={cn(
                "size-4 shrink-0",
                color ?? "text-muted-foreground",
              )}
            />
          )}
          <span
            className={cn(
              "truncate",
              active ? "text-foreground" : "text-foreground/90",
            )}
          >
            {entry.name}
          </span>
        </span>
      </>
    );

    return (
      <li key={path}>
        {interactive ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              if (isFolder) toggle(path);
              else openFile(path);
            }}
            aria-expanded={isFolder ? isExpanded : undefined}
            aria-current={active ? "page" : undefined}
            title={path}
            className={rowClass}
          >
            {content}
          </Button>
        ) : (
          <div title={path} className={rowClass}>
            {content}
          </div>
        )}
        {isFolder && isExpanded && children(path, depth + 1)}
      </li>
    );
  }

  function children(path: string, depth: number): ReactNode {
    const folder = folders[path];
    if (!folder || folder.status === "loading") {
      return (
        <ul className="space-y-0.5" aria-hidden>
          {[0, 1, 2].map((index) => (
            <li
              key={index}
              className="py-1 pr-2"
              style={{ paddingLeft: `${depth * 16 + 14}px` }}
            >
              <Skeleton className="h-3 w-24" />
            </li>
          ))}
        </ul>
      );
    }
    if (folder.status === "error") {
      return (
        <p
          className="flex items-center gap-1.5 py-1 text-xs text-destructive"
          style={{ paddingLeft: `${depth * 16 + 14}px` }}
        >
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="size-3.5 shrink-0"
          />
          {folder.error}
        </p>
      );
    }
    if (folder.entries.length === 0) {
      return (
        <p
          className="py-1 text-xs text-muted-foreground/70 italic"
          style={{ paddingLeft: `${depth * 16 + 14}px` }}
        >
          Empty folder
        </p>
      );
    }
    return (
      <ul
        className="space-y-0.5"
        aria-label={path ? `Contents of ${path}` : "Server files"}
      >
        {folder.entries.map((entry) => row(entry, path, depth))}
      </ul>
    );
  }

  const itemCount = Object.values(folders)
    .filter((f) => f.status === "ready")
    .reduce((sum, f) => sum + f.entries.length, 0);

  if (collapsed) {
    return (
      <aside
        aria-label="Server files"
        className="hidden md:flex md:w-12 md:shrink-0 md:flex-col md:items-center md:border-r md:border-sidebar-border md:bg-sidebar md:py-4"
      >
        <div className="flex flex-col items-center gap-2 pt-1 px-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={refreshTree}
            aria-label="Refresh file tree"
            title="Refresh"
          >
            <HugeiconsIcon icon={RefreshCwIcon} className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={() => setCollapsed(false)}
            aria-label="Expand file explorer"
            title="Expand explorer"
          >
            <HugeiconsIcon icon={ChevronRightIcon} className="size-4" />
          </Button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Server files"
      className="flex min-h-0 w-full flex-col border-b border-sidebar-border bg-sidebar md:w-64 md:shrink-0 md:border-b-0 md:border-r"
    >
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-sidebar-border bg-sidebar/50 px-4">
        <h2 className="text-xs font-semibold tracking-wide text-sidebar-foreground uppercase">
          Files
        </h2>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Refresh file tree"
            title="Refresh"
            onClick={refreshTree}
          >
            <HugeiconsIcon icon={RefreshCwIcon} className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse file explorer"
            title="Collapse explorer"
          >
            <HugeiconsIcon
              icon={ChevronRightIcon}
              className="size-4 rotate-180"
            />
          </Button>
        </div>
      </div>
      {/* Tree */}
      <div className="min-h-0 flex-1 overflow-auto py-2">{children("", 0)}</div>
      {/* Footer */}
      <div className="shrink-0 border-t border-sidebar-border px-4 py-3">
        <p className="text-[11px] text-sidebar-foreground/70 tabular-nums">
          {itemCount} items
        </p>
      </div>
    </aside>
  );
}
