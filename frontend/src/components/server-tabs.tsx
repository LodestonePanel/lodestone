"use client";

import {
  ActivityIcon,
  FileCodeIcon,
  FolderIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SquareTerminalIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ServerKind } from "@/lib/types";
import { cn } from "@/lib/utils";

type Tab = { href: string; label: string; icon: typeof FolderIcon };

export function ServerTabs({
  serverId,
  kind = "minecraft",
}: {
  serverId: number;
  kind?: ServerKind;
}) {
  const pathname = usePathname();
  const base = `/dashboard/servers/${serverId}`;
  const trailing: Tab[] = [
    { href: `${base}/activity`, label: "Activity", icon: ActivityIcon },
    { href: `${base}/subusers`, label: "Subusers", icon: UsersIcon },
    { href: `${base}/settings`, label: "Settings", icon: SettingsIcon },
  ];
  const files: Tab = {
    href: `${base}/files`,
    label: "Files",
    icon: FolderIcon,
  };
  const tabs: Tab[] =
    kind === "blank"
      ? [
          { href: `${base}/main`, label: "Main", icon: FileCodeIcon },
          files,
          ...trailing,
        ]
      : [
          { href: base, label: "Console", icon: SquareTerminalIcon },
          files,
          ...(kind === "minecraft"
            ? [
                {
                  href: `${base}/properties`,
                  label: "Properties",
                  icon: SlidersHorizontalIcon,
                },
              ]
            : []),
          ...trailing,
        ];

  return (
    <nav
      aria-label="Server sections"
      className="flex gap-1 overflow-x-auto px-3 sm:gap-2 sm:px-5"
    >
      {tabs.map(({ href, label, icon: Icon }) => {
        const active =
          href === `${base}/files` || href === `${base}/main`
            ? pathname === href || pathname.startsWith(`${href}/`)
            : pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative inline-flex h-11 shrink-0 items-center gap-2 rounded-t-md px-3 text-sm font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              active
                ? "text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--granite-clay)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
