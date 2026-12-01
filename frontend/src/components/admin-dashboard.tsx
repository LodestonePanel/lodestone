"use client";

import {
  PlusIcon,
  ServerIcon,
  Shield01Icon,
  UsersIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CreateUserDialog } from "@/components/admin/create-user-dialog";
import { ServerAvatar } from "@/components/server-avatar";
import { ServerStatusBadge } from "@/components/server-status-badge";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { softwareLabel } from "@/lib/software";
import type { ServerWithState, User } from "@/lib/types";
import { cn } from "@/lib/utils";

type Tab = "users" | "servers";

export function AdminDashboard({
  users,
  servers,
}: {
  currentUser: User;
  users: User[];
  servers: ServerWithState[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: Tab = tabParam === "servers" ? "servers" : "users";

  function selectTab(next: Tab) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const tabs: Array<{
    value: Tab;
    label: string;
    icon: IconSvgElement;
    count: number;
  }> = [
    { value: "users", label: "Users", icon: UsersIcon, count: users.length },
    {
      value: "servers",
      label: "Servers",
      icon: ServerIcon,
      count: servers.length,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <HugeiconsIcon
              icon={Shield01Icon}
              className="size-6 text-[var(--granite-clay)]"
            />
            <h1 className="text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">
              Admin
            </h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage users and every service on this panel.
          </p>
        </div>
        {tab === "users" ? (
          <CreateUserDialog />
        ) : (
          <Link href="/create" className={buttonVariants({ size: "sm" })}>
            <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
            Create server
          </Link>
        )}
      </div>

      <div
        className="mt-8 flex gap-1 border-b"
        role="tablist"
        aria-label="Admin sections"
      >
        {tabs.map(({ value, label, icon: Icon, count }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => selectTab(value)}
            className={cn(
              "relative inline-flex h-11 items-center gap-2 px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              tab === value
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <HugeiconsIcon icon={Icon} className="size-4" />
            {label}
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
              {count}
            </span>
            {tab === value && (
              <span
                aria-hidden
                className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[var(--granite-clay)]"
              />
            )}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="mt-6">
        {tab === "users" ? (
          <div className="overflow-hidden rounded-xl border">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium">
                        {u.display_name || u.username}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        @{u.username}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {u.email}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={u.role === "admin" ? "default" : "secondary"}
                      >
                        {u.role === "admin" && (
                          <HugeiconsIcon
                            icon={Shield01Icon}
                            className="size-3"
                          />
                        )}
                        {u.role}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : servers.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
            <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
              <HugeiconsIcon icon={ServerIcon} className="size-5" />
            </span>
            <h2 className="mt-4 font-medium">No servers yet</h2>
            <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
              Create a server to get started. Only administrators can do this.
            </p>
            <Link href="/create" className={cn(buttonVariants(), "mt-5")}>
              <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
              Create server
            </Link>
          </div>
        ) : (
          <ul className="grid gap-2">
            {servers.map((server) => (
              <li key={server.id}>
                <Link
                  href={
                    server.kind === "blank"
                      ? `/dashboard/servers/${server.id}/settings`
                      : `/dashboard/servers/${server.id}`
                  }
                  className="group flex items-center gap-3 rounded-xl border bg-card px-3 py-3 outline-none transition-colors hover:border-foreground/20 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4"
                >
                  <ServerAvatar
                    name={server.name}
                    icon={server.icon}
                    src={
                      server.avatar_key
                        ? `/v0/avatars/servers/${server.id}`
                        : undefined
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">
                        {server.name}
                      </span>
                      <ServerStatusBadge
                        status={server.status}
                        containerState={server.container_state}
                        installing={server.installing}
                      />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {server.description || "No description"}
                    </p>
                  </div>
                  <div className="hidden shrink-0 text-right text-xs text-muted-foreground sm:block">
                    <div className="font-medium text-foreground">
                      {server.kind === "blank"
                        ? "Project"
                        : server.kind === "docker"
                          ? (server.image ?? "Docker")
                          : softwareLabel(server.software)}
                    </div>
                    <div>@{server.owner.username}</div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
