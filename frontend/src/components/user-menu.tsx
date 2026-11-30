"use client";

import {
  ChevronDownIcon,
  LogOutIcon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { User } from "@/lib/types";

export function UserMenu({ user }: { user: User }) {
  const router = useRouter();
  const initial = Array.from(user.username.trim())[0]?.toUpperCase() ?? "?";
  const displayName = user.display_name || user.username;
  const avatarSrc = user.avatar_key
    ? `/v0/avatars/users/${user.id}`
    : undefined;

  async function signOut() {
    await fetch("/v0/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="group/user-menu h-10 gap-2.5 rounded-lg px-1.5 pr-2 font-medium hover:bg-accent/60 sm:pr-2.5"
            aria-label={`Account: ${displayName}`}
          />
        }
      >
        {avatarSrc ? (
          <Image
            src={avatarSrc}
            alt=""
            width={28}
            height={28}
            unoptimized
            className="size-7 shrink-0 rounded-[7px] object-cover shadow-xs ring-1 ring-black/5 dark:ring-white/10"
          />
        ) : (
          <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-[var(--granite-clay)] font-mono text-xs font-bold text-[#2a1a12] shadow-xs ring-1 ring-black/5 dark:ring-white/10">
            {initial}
          </span>
        )}
        <span className="hidden max-w-[9rem] truncate text-sm sm:inline">
          {displayName}
        </span>
        <HugeiconsIcon
          icon={ChevronDownIcon}
          className="hidden size-3.5 text-muted-foreground transition-transform duration-200 group-data-[popup-open]/user-menu:rotate-180 sm:block motion-reduce:transition-none"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-[19rem] overflow-hidden rounded-xl p-1.5 shadow-lg ring-1 ring-border/80"
      >
        {/* Player identity — the block avatar and mono handle echo the panel's
            Minecraft vernacular without borrowing a generic account card. */}
        <div className="relative rounded-lg bg-muted/40 px-3 py-3">
          <span
            aria-hidden
            className="absolute inset-y-3 left-0 w-0.5 rounded-r-full bg-[var(--granite-clay)]"
          />
          <div className="flex items-center gap-3">
            {avatarSrc ? (
              <Image
                src={avatarSrc}
                alt=""
                width={40}
                height={40}
                unoptimized
                className="size-10 shrink-0 rounded-lg object-cover shadow-xs ring-1 ring-black/5 dark:ring-white/10"
              />
            ) : (
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--granite-clay)] font-mono text-base font-bold text-[#2a1a12] shadow-xs ring-1 ring-black/5 dark:ring-white/10">
                {initial}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {displayName}
              </p>
              <p
                className="truncate font-mono text-xs text-muted-foreground"
                translate="no"
              >
                @{user.username}
              </p>
            </div>
          </div>
          <p
            className="mt-3 truncate rounded-md bg-background/70 px-2 py-1.5 font-mono text-[11px] text-muted-foreground ring-1 ring-border/50"
            translate="no"
            title={user.email}
          >
            {user.email}
          </p>
        </div>

        <DropdownMenuSeparator className="-mx-1.5 my-1.5" />

        <DropdownMenuItem
          onClick={() => router.push("/settings")}
          className="min-h-10 gap-3 rounded-lg px-2 py-2 text-sm font-medium"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground transition-colors group-focus/dropdown-menu-item:bg-background group-focus/dropdown-menu-item:text-foreground">
            <HugeiconsIcon icon={Settings01Icon} className="size-4" />
          </span>
          Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={signOut}
          variant="destructive"
          className="min-h-10 gap-3 rounded-lg px-2 py-2 text-sm font-medium"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-destructive/10 text-destructive">
            <HugeiconsIcon icon={LogOutIcon} className="size-4" />
          </span>
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
