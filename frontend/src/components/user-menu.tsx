"use client";

import {
  ChevronDownIcon,
  Home01Icon,
  LogOutIcon,
  Settings01Icon,
  Shield01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { canOpenAdmin } from "@/lib/permissions";
import type { User } from "@/lib/types";

function UserAvatar({ user }: { user: User }) {
  const initial = Array.from(user.username.trim())[0]?.toUpperCase() ?? "?";
  if (user.avatar_key) {
    return (
      <Image
        src={`/v0/avatars/users/${user.id}`}
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7 shrink-0 rounded-lg object-cover"
      />
    );
  }
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs font-semibold text-muted-foreground">
      {initial}
    </span>
  );
}

export function UserMenu({ user }: { user: User }) {
  const router = useRouter();
  const displayName = user.display_name || user.username;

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
            size="sm"
            className="group/user-menu h-9 gap-2 px-1.5 sm:pr-2.5"
            aria-label={`Account: ${displayName}`}
          />
        }
      >
        <UserAvatar user={user} />
        <span className="hidden max-w-28 truncate text-sm font-medium sm:inline">
          {displayName}
        </span>
        <HugeiconsIcon
          icon={ChevronDownIcon}
          className="hidden size-3.5 text-muted-foreground transition-transform duration-200 group-data-[popup-open]/user-menu:rotate-180 sm:block motion-reduce:transition-none"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
            <UserAvatar user={user} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-foreground">
                {displayName}
              </span>
              <span
                className="block truncate font-mono text-xs font-normal text-muted-foreground"
                translate="no"
              >
                @{user.username}
              </span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/dashboard")}>
          <HugeiconsIcon icon={Home01Icon} />
          Dashboard
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/settings")}>
          <HugeiconsIcon icon={Settings01Icon} />
          Settings
        </DropdownMenuItem>
        {canOpenAdmin(user) && (
          <DropdownMenuItem onClick={() => router.push("/admin")}>
            <HugeiconsIcon icon={Shield01Icon} />
            Admin
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={signOut} variant="destructive">
          <HugeiconsIcon icon={LogOutIcon} />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
