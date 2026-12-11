"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useState } from "react";

import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { Server } from "@/lib/types";

const STORAGE_KEY = "lodestone:server-sidebar-collapsed";

/** Minimal section rail for a server — collapses to icons only. */
export function ServerSidebar({ server }: { server: Server }) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      // Storage can be disabled; the sidebar still toggles for this session.
    }
  }, []);

  function toggle() {
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage failures.
      }
      return next;
    });
  }

  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <TooltipProvider>
      <aside
        aria-label={`${server.name} sections`}
        className={`hidden shrink-0 flex-col justify-between border-r bg-background/40 transition-[width] duration-200 md:flex motion-reduce:transition-none ${
          collapsed ? "w-12" : "w-48"
        }`}
      >
        <div id="server-sidebar-sections" className="min-h-0 flex-1 overflow-y-auto py-2">
          <ServerTabs variant="sidebar" collapsed={collapsed} />
        </div>

        <div className={`flex shrink-0 justify-center border-t py-2 ${collapsed ? "" : "px-2"}`}>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggle}
                  aria-label={label}
                  aria-expanded={!collapsed}
                  aria-controls="server-sidebar-sections"
                  className="size-8 text-muted-foreground/70 hover:text-foreground"
                />
              }
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </TooltipTrigger>
            <TooltipContent side="right">{label}</TooltipContent>
          </Tooltip>
        </div>
      </aside>
    </TooltipProvider>
  );
}
