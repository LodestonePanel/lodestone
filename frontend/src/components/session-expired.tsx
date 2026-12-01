"use client";

import { LoaderCircleIcon, LogOutIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Shown when a session expired mid-navigation; redirects without throwing. */
export function SessionExpired() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/login");
  }, [router]);

  return (
    <div className="grid h-full min-h-64 place-items-center px-4">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 text-center shadow-xs">
        <span className="mx-auto grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground">
          <HugeiconsIcon icon={LogOutIcon} className="size-5" />
        </span>
        <p className="mt-4 font-medium">Your session expired</p>
        <p className="mt-1 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <HugeiconsIcon
            icon={LoaderCircleIcon}
            className="size-3.5 animate-spin motion-reduce:animate-none"
          />
          Taking you back to sign in…
        </p>
      </div>
    </div>
  );
}
