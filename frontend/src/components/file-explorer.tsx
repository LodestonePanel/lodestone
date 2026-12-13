"use client";

import { ChevronRight, FileText, Folder, Loader2, RotateCw } from "lucide-react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { ServerFileEntry } from "@/lib/api";

export function FileExplorer({
  currentPath,
  setCurrentPath,
  onOpenFile,
  files,
  filesLoading,
  activePath,
}: {
  currentPath: string;
  setCurrentPath: (path: string) => void;
  onOpenFile: (path: string) => void;
  files: ServerFileEntry[];
  filesLoading: boolean;
  activePath?: string;
}) {
  const crumbs = currentPath.split("/").filter(Boolean);

  return (
    <aside className="flex min-h-0 flex-col border-r bg-background/50">
      <div className="shrink-0 flex items-center gap-2 border-b px-3 py-2 text-xs">
        <span className="flex-1 truncate font-mono text-muted-foreground">{currentPath}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => void setCurrentPath(currentPath)}
          aria-label="Refresh file list"
          className="hover:scale-90 active:scale-95 transition-transform duration-100"
        >
          <RotateCw className="size-3.5 animate-spin motion-reduce:animate-none" />
        </Button>
      </div>

      <Separator className="my-0" />

      <div className="min-h-0 flex-1 overflow-auto p-1">
        {filesLoading ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground animate-in fade-in duration-200">
            <Loader2 className="animate-spin" />
          </div>
        ) : files.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-sm text-muted-foreground px-4 animate-in fade-in duration-300">
            No files found
          </div>
        ) : (
          <div className="space-y-0.5">
            {crumbs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 px-2 py-1.5 text-xs text-muted-foreground animate-in fade-in duration-200">
                <button
                  type="button"
                  onClick={() => setCurrentPath("/")}
                  className="text-primary hover:underline active:scale-95 transition-transform duration-100"
                >
                  /
                </button>
                {crumbs.map((part, index) => {
                  const path = `/${crumbs.slice(0, index + 1).join("/")}`;
                  return (
                    <span key={path} className="flex items-center gap-1">
                      <ChevronRight className="size-2.5" />
                      <button
                        type="button"
                        onClick={() => setCurrentPath(path)}
                        className="text-primary hover:underline active:scale-95 transition-transform duration-100"
                      >
                        {part}
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="divide-y divide-border/50">
              {files.map((file, index) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => {
                    if (file.isDirectory) setCurrentPath(file.path);
                    else onOpenFile(file.path);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 px-2 py-1.5 text-sm transition-all duration-150 hover:bg-accent/50 rounded-lg active:scale-95",
                    activePath === file.path
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                    "animate-in fade-in slide-in-from-left-2 duration-200",
                    index > 0 && "delay-50",
                    index > 1 && "delay-100",
                    index > 2 && "delay-150",
                    index > 3 && "delay-200",
                    index > 4 && "delay-250",
                  )}
                >
                  {file.isDirectory ? (
                    <Folder className="size-4 text-muted-foreground" />
                  ) : (
                    <FileText className="size-4 text-muted-foreground" />
                  )}
                  <span className="truncate font-mono text-sm">{file.name}</span>
                  {file.isDirectory && (
                    <ChevronRight className="ml-auto size-3.5 text-muted-foreground" />
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
