"use client";

import {
  ChevronRightIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useFileEditor } from "@/components/file-editor-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  errorMessage,
  filesUrl,
  iconFor,
  joinPath,
  parentPath,
} from "@/lib/files";
import type { FileEntry, FileListResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

type FolderState = {
  entries: FileEntry[];
  status: "loading" | "ready" | "error";
  error?: string;
};

export function FileTree({ serverId }: { serverId: number }) {
  const { activePath, openFile } = useFileEditor();
  const [folders, setFolders] = useState<Record<string, FolderState>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = useCallback(
    async (path: string) => {
      setFolders((previous) => ({
        ...previous,
        [path]: { entries: previous[path]?.entries ?? [], status: "loading" },
      }));
      try {
        const response = await fetch(filesUrl(serverId, "", { path }));
        if (!response.ok) {
          throw new Error(
            await errorMessage(response, "Could not load this folder."),
          );
        }
        const data = (await response.json()) as FileListResponse;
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
      return next;
    });
    for (const parent of parents) {
      setFolders((previous) =>
        previous[parent]
          ? previous
          : { ...previous, [parent]: { entries: [], status: "loading" } },
      );
      void load(parent);
    }
  }, [activePath, load]);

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

  function row(entry: FileEntry, parent: string, depth: number): ReactNode {
    const path = joinPath(parent, entry.name);
    const isFolder = entry.kind === "directory";
    const Icon = iconFor(entry);
    const isExpanded = expanded.has(path);
    const active = !isFolder && activePath === path;

    return (
      <li key={path}>
        <button
          type="button"
          onClick={() => {
            if (entry.kind === "other") return;
            if (isFolder) toggle(path);
            else openFile(path);
          }}
          aria-expanded={isFolder ? isExpanded : undefined}
          aria-current={active ? "page" : undefined}
          title={path}
          style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }}
          className={cn(
            "flex min-h-9 w-full cursor-pointer items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50",
            active
              ? "bg-accent font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground",
            entry.kind === "other" && "cursor-default opacity-60",
          )}
        >
          {isFolder ? (
            <ChevronRightIcon
              className={cn(
                "size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
                isExpanded && "rotate-90",
              )}
            />
          ) : (
            <span className="size-3.5 shrink-0" />
          )}
          <Icon
            className={cn(
              "size-4 shrink-0",
              isFolder && "fill-muted-foreground/15",
            )}
          />
          <span className="truncate">{entry.name}</span>
        </button>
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
              style={{ paddingLeft: `${1.5 + depth * 0.75}rem` }}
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
          style={{ paddingLeft: `${1.5 + depth * 0.75}rem` }}
        >
          <TriangleAlertIcon className="size-3.5 shrink-0" />
          {folder.error}
        </p>
      );
    }
    if (folder.entries.length === 0) {
      return (
        <p
          className="py-1 text-xs text-muted-foreground"
          style={{ paddingLeft: `${1.5 + depth * 0.75}rem` }}
        >
          Empty folder
        </p>
      );
    }
    return (
      <ul className="space-y-0.5">
        {folder.entries.map((entry) => row(entry, path, depth))}
      </ul>
    );
  }

  return (
    <aside
      aria-label="Server files"
      className="flex min-h-0 flex-col border-b bg-card md:w-64 md:shrink-0 md:border-r md:border-b-0"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b px-3">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Explorer
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Refresh file tree"
          onClick={() => void load("")}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-2 pr-1">
        {children("", 0)}
      </div>
    </aside>
  );
}
