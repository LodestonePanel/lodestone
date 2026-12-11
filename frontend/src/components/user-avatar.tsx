"use client";

import { getAvatarUrl } from "@/lib/api";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";

export function UserAvatar({
  user,
  className,
}: {
  user: Pick<User, "username" | "avatarUrl">;
  className?: string;
}) {
  const url = getAvatarUrl(user as User);
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-foreground/15 to-foreground/5 font-pixel text-sm font-semibold ring-1 ring-foreground/10",
        className,
      )}
    >
      {url ? (
        // The avatar is normalized to a square PNG by the backend.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        user.username.charAt(0).toUpperCase()
      )}
    </span>
  );
}
