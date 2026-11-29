"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Shown when a session expired mid-navigation; redirects without throwing. */
export function SessionExpired() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/login");
  }, [router]);

  return (
    <div className="grid h-full min-h-64 place-items-center px-4 text-center">
      <p className="text-sm text-muted-foreground">
        Your session expired. Taking you back to sign in…
      </p>
    </div>
  );
}
