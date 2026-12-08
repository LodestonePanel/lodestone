"use client";

import { ChartNoAxesCombined, Info, Terminal, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type Tab = { href: string; label: string; icon: LucideIcon };

const tabs: Tab[] = [
  { href: "#console", label: "Console", icon: Terminal },
  { href: "#stats", label: "Stats", icon: ChartNoAxesCombined },
  { href: "#details", label: "Details", icon: Info },
];

/** Section rail shown in the sidebar on wide screens and as tabs on mobile. */
export function ServerTabs({
  variant = "bar",
  collapsed = false,
}: {
  variant?: "bar" | "sidebar";
  collapsed?: boolean;
}) {
  const [active, setActive] = useState("#console");

  useEffect(() => {
    const sync = () => setActive(window.location.hash || "#console");
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const sidebar = variant === "sidebar";
  const iconOnly = sidebar && collapsed;

  return (
    <TooltipProvider>
      <nav
        aria-label="Server sections"
        className={
          sidebar
            ? cn("flex flex-col gap-0.5 py-3", iconOnly ? "px-1.5" : "px-2")
            : "flex gap-0.5 overflow-x-auto px-2 sm:px-4"
        }
      >
        {tabs.map(({ href, label, icon: Icon }) => {
          const current = active === href;
          const link = (
            <Link
              key={href}
              href={href}
              aria-label={iconOnly ? label : undefined}
              aria-current={current ? "page" : undefined}
              className={cn(
                "relative inline-flex shrink-0 items-center gap-2 text-[13px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                sidebar
                  ? cn("h-9 rounded-lg px-2.5", iconOnly && "w-9 justify-center px-0")
                  : "h-10 rounded-t-md px-2.5",
                current
                  ? sidebar
                    ? "bg-accent text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-[var(--lodestone-clay)]"
                    : "text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--lodestone-clay)]"
                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" />
              {!iconOnly && label}
            </Link>
          );

          if (iconOnly) {
            return (
              <Tooltip key={href}>
                <TooltipTrigger render={link} />
                <TooltipContent side="right">{label}</TooltipContent>
              </Tooltip>
            );
          }
          return link;
        })}
      </nav>
    </TooltipProvider>
  );
}
