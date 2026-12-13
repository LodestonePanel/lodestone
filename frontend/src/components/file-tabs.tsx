"use client";

import { FileText, X } from "lucide-react";
import { useCallback, type MouseEvent } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function FileTabs({
  openFiles,
  activePath,
  onActivate,
  onClose,
}: {
  openFiles: { path: string }[];
  activePath: string;
  onActivate: (path: string) => void;
  onClose: (path: string) => void;
}) {
  if (openFiles.length === 0) return null;

  const handleClose = useCallback(
    (path: string, event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      onClose(path);
    },
    [onClose],
  );

  return (
    <div className="shrink-0 border-b bg-background/50 animate-in fade-in duration-200">
      <Tabs value={activePath} onValueChange={onActivate}>
        <TabsList className="h-8 px-1">
          {openFiles.map((file) => {
            const active = file.path === activePath;
            const name = file.path.split("/").pop() ?? file.path;
            return (
              <TabsTrigger
                key={file.path}
                value={file.path}
                className={cn(
                  "group flex items-center gap-1.5 px-3 text-sm transition-all duration-150 rounded-lg active:scale-95",
                  active
                    ? "bg-background font-medium text-foreground shadow-sm data-[active=true]:bg-accent/20"
                    : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                )}
              >
                <FileText className="size-3.5 shrink-0" />
                {name}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={(event) => handleClose(file.path, event)}
                  className={cn(
                    "ml-1.5 size-5 shrink-0 transition-all duration-150 opacity-0 group-hover:opacity-100",
                    active ? "opacity-40 group-hover:opacity-100" : "",
                    "hover:text-destructive hover:scale-110 active:scale-95",
                  )}
                  aria-label={`Close ${name}`}
                >
                  <X className="size-3.5" />
                </Button>
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>
      <Separator className="my-0" />
    </div>
  );
}
