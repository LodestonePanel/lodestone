"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** The one primary destination in the panel header. */
export function MainNav() {
  const pathname = usePathname();
  const active =
    pathname === "/dashboard" || pathname.startsWith("/dashboard/");

  return (
    <nav aria-label="Main" className="flex items-center">
      <Link
        href="/dashboard"
        aria-current={active ? "page" : undefined}
        className={cn(
          "relative inline-flex h-14 items-center rounded-md px-1 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
          active
            ? "text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        Servers
        {active && (
          <span
            aria-hidden
            className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-[var(--granite-clay)]"
          />
        )}
      </Link>
    </nav>
  );
}
