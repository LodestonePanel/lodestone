"use client";

import {
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useState } from "react";
import { ServerAvatar } from "@/components/server-avatar";
import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ServerKind } from "@/lib/types";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "lodestone:server-sidebar-collapsed";

/** The server's section rail, collapsible to icons on wider screens. */
export function ServerSidebar({
  serverId,
  name,
  icon,
  kind,
  database = false,
  avatarKey,
}: {
  serverId: number;
  name: string;
  icon: "letter" | "logo";
  kind: ServerKind;
  database?: boolean;
  avatarKey?: string;
}) {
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
    <aside
      className={cn(
        "hidden shrink-0 flex-col border-r bg-muted/20 transition-[width] duration-200 md:flex motion-reduce:transition-none",
        collapsed ? "w-14" : "w-52",
      )}
    >
      <div
        className={cn(
          "flex h-12 shrink-0 items-center border-b",
          collapsed ? "justify-center" : "gap-2 px-2.5",
        )}
      >
        {!collapsed && (
          <>
            <ServerAvatar
              name={name}
              icon={icon}
              className="size-9 rounded-lg text-xs"
              src={avatarKey ? `/v0/avatars/servers/${serverId}` : undefined}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium leading-tight">
                {name}
              </p>
              <p className="text-[10px] text-muted-foreground capitalize">
                {kind} service
              </p>
            </div>
          </>
        )}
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
                className="size-7 shrink-0 rounded-md text-muted-foreground"
              />
            }
          >
            {collapsed ? (
              <HugeiconsIcon icon={PanelLeftOpenIcon} className="size-4" />
            ) : (
              <HugeiconsIcon icon={PanelLeftCloseIcon} className="size-4" />
            )}
          </TooltipTrigger>
          <TooltipContent side={collapsed ? "right" : "bottom"}>
            {label}
          </TooltipContent>
        </Tooltip>
      </div>
      <div
        id="server-sidebar-sections"
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <ServerTabs
          serverId={serverId}
          kind={kind}
          database={database}
          variant="sidebar"
          collapsed={collapsed}
        />
      </div>
    </aside>
  );
}
