"use client";

import {
  Download01Icon,
  FileCodeIcon,
  LoaderCircleIcon,
  SaveIcon,
  TriangleAlertIcon,
  XIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type KeyboardEvent, useCallback, useEffect, useRef } from "react";
import { useFileEditor } from "@/components/file-editor-provider";
import { FileTree } from "@/components/file-tree";
import { CodeEditor } from "@/components/lazy-code-editor";
import { Button } from "@/components/ui/button";
import { fileName } from "@/lib/editor";
import { cn } from "@/lib/utils";

/** Set when arrow keys move between tabs so the new route can restore focus. */
let pendingTabFocus = false;

export function FileEditorWorkspace({
  serverId,
  path,
}: {
  serverId: number;
  path: string;
}) {
  const {
    tabs,
    files,
    canWrite,
    switchTab,
    closeTab,
    save,
    retry,
    download,
    updateContent,
  } = useFileEditor();
  const tablistRef = useRef<HTMLDivElement>(null);
  const editorAreaRef = useRef<HTMLDivElement>(null);
  const file = files[path];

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

  return (
    <section
      aria-label="File editor"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-background"
    >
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
              <Button
                type="button"
                variant="ghost"
                role="tab"
                id={`editor-tab-${encodeURIComponent(tab)}`}
                aria-controls={`editor-panel-${encodeURIComponent(tab)}`}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                title={tab}
                onClick={() => switchTab(tab)}
                className="h-full min-w-0 cursor-pointer gap-2 rounded-none py-1.5 pl-3 pr-1 text-[13px] focus-visible:ring-inset"
              >
                <HugeiconsIcon
                  icon={FileCodeIcon}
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
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Close ${fileName(tab)}`}
                tabIndex={active ? 0 : -1}
                onClick={() => closeTab(tab)}
                className="mr-1 size-6 shrink-0 cursor-pointer rounded text-muted-foreground/60 focus-visible:ring-inset"
              >
                <HugeiconsIcon icon={XIcon} className="size-3" />
              </Button>
            </div>
          );
        })}
        <div className="ml-auto flex shrink-0 items-center gap-1 border-l pl-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => download(path)}
            disabled={file?.status === "loading"}
            aria-label="Download file"
            title="Download"
          >
            <HugeiconsIcon icon={Download01Icon} className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => save(path)}
            disabled={!canWrite || !file?.dirty || file?.status === "saving"}
            aria-label="Save file"
            title="Save (Ctrl+S)"
          >
            {file?.status === "saving" ? (
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="size-4 animate-spin motion-reduce:animate-none"
              />
            ) : (
              <HugeiconsIcon icon={SaveIcon} className="size-4" />
            )}
          </Button>
        </div>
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
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="size-5 animate-spin motion-reduce:animate-none"
              />
              Opening {fileName(path)}…
            </div>
          )}
          {Object.values(files)
            // Keep the editor mounted while saving so focus, caret and undo
            // history survive the save.
            .filter(
              (open) => open.status === "ready" || open.status === "saving",
            )
            .map((open) => (
              <CodeEditor
                key={open.path}
                path={open.path}
                value={open.content}
                onChange={(content) => updateContent(open.path, content)}
                onSave={() => save(open.path)}
                readOnly={!canWrite}
                hidden={open.path !== path}
              />
            ))}
          {file?.status === "error" && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-background p-6 text-center">
              <div className="max-w-sm">
                <HugeiconsIcon
                  icon={TriangleAlertIcon}
                  className="mx-auto size-8 text-destructive"
                />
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
                      <HugeiconsIcon
                        icon={Download01Icon}
                        data-icon="inline-start"
                      />
                      Download instead
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
