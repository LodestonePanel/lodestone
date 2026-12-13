"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "cn";

import { ServerConsole } from "@/components/server-console";

/**
 * Bottom console panel that can be extended or collapsed. The outer
 * ResizablePanel handles dragging via `panelRef`; this component provides
 * the collapse/expand toggle button and the inner scroll region.
 */
export function CollapsibleConsole({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="flex min-w-0 flex-col border-t bg-background/50">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={open}
        aria-label={open ? "Collapse console" : "Expand console"}
        className={cn(
          "shrink-0 flex w-full items-center justify-between gap-2 border-b px-3 py-1.5 text-xs font-medium",
          "transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <span className="flex items-center gap-2">
          {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          Console
        </span>
      </button>
      <div
        className={cn(
          "transition-all duration-300 ease-out overflow-hidden",
          open ? "h-full min-h-[8rem]" : "h-0",
        )}
      >
        <ServerConsole size="compact" />
      </div>
    </div>
  );
}
