"use client";

import {
  DownloadIcon,
  FolderIcon,
  Loader2Icon,
  SaveIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { CodeEditor } from "@/components/code-editor";
import { useFileEditor } from "@/components/file-editor-provider";
import { FileTree } from "@/components/file-tree";
import { Button } from "@/components/ui/button";
import { editorBase, fileName } from "@/lib/editor";
import { cn } from "@/lib/utils";

export function FileEditorWorkspace({
  serverId,
  path,
}: {
  serverId: number;
  path: string;
}) {
  const { tabs, files, canWrite, switchTab, closeTab, save, retry, download } =
    useFileEditor();
  const tablistRef = useRef<HTMLDivElement>(null);
  const file = files[path];

  useEffect(() => {
    const active = tablistRef.current?.querySelector('[aria-selected="true"]');
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  function handleTabKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = tabs.indexOf(path);
    const next =
      event.key === "ArrowLeft"
        ? (index - 1 + tabs.length) % tabs.length
        : (index + 1) % tabs.length;
    if (tabs[next]) switchTab(tabs[next]);
  }

  const status =
    file?.status === "loading"
      ? "Loading…"
      : file?.status === "saving"
        ? "Saving…"
        : file?.dirty
          ? "Unsaved changes"
          : file?.status === "error"
            ? "Could not load"
            : "All changes saved";

  return (
    <section
      aria-label="File editor"
      className="flex h-[calc(100dvh-11rem)] min-h-[24rem] flex-col overflow-hidden rounded-xl border bg-card shadow-xs md:h-[calc(100dvh-13rem)]"
    >
      <div
        ref={tablistRef}
        role="tablist"
        aria-label="Open files"
        onKeyDown={handleTabKeys}
        className="flex h-11 shrink-0 items-stretch gap-1 overflow-x-auto border-b bg-muted/20 px-2"
      >
        {tabs.map((tab) => {
          const entry = files[tab];
          const active = tab === path;
          return (
            <div
              key={tab}
              role="presentation"
              className={cn(
                "group flex shrink-0 items-center rounded-t-md border-b-2",
                active
                  ? "border-[var(--granite-clay)] bg-background"
                  : "border-transparent hover:bg-accent/50",
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                title={tab}
                onClick={() => switchTab(tab)}
                className="flex h-full min-w-0 cursor-pointer items-center gap-2 px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {entry?.dirty ? (
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full bg-[var(--granite-clay)]"
                  />
                ) : null}
                <span
                  className={cn(
                    "max-w-40 truncate",
                    active ? "font-medium" : "text-muted-foreground",
                  )}
                >
                  {fileName(tab)}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Close ${fileName(tab)}`}
                onClick={() => closeTab(tab)}
                className="mr-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <XIcon className="size-3.5" />
              </button>
            </div>
          );
        })}
        <Link
          href={editorBase(serverId)}
          aria-label="Open the file manager"
          title="File manager"
          className="ml-auto grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <FolderIcon className="size-4" />
        </Link>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <p
            className="truncate font-mono text-xs text-muted-foreground"
            title={path}
          >
            /{path}
          </p>
          <p
            aria-live="polite"
            className={cn(
              "text-xs",
              file?.dirty || file?.status === "error"
                ? "text-[var(--granite-clay)]"
                : "text-muted-foreground",
            )}
          >
            {status}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => download(path)}
          disabled={file?.status === "loading"}
        >
          <DownloadIcon data-icon="inline-start" />
          Download
        </Button>
        <Button
          type="button"
          onClick={() => save(path)}
          disabled={!canWrite || !file?.dirty || file?.status === "saving"}
          aria-keyshortcuts="Control+S Meta+S"
        >
          {file?.status === "saving" ? (
            <Loader2Icon
              className="animate-spin motion-reduce:animate-none"
              data-icon="inline-start"
            />
          ) : (
            <SaveIcon data-icon="inline-start" />
          )}
          Save
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <FileTree serverId={serverId} />
        <div className="relative min-h-0 flex-1 bg-background">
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
                <TriangleAlertIcon className="mx-auto size-7 text-destructive" />
                <p className="mt-3 font-medium">Could not open this file</p>
                <p className="mt-1 text-sm text-muted-foreground">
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

      <p className="sr-only" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
