import { type ReactNode, Suspense } from "react";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import { UserMenu } from "@/components/user-menu";
import { getCurrentUser } from "@/lib/auth";

/** Shared header and page frame for the dashboard and settings pages. */
export function PanelShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-backdrop-filter:bg-background/70">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-4">
            <Brand href="/dashboard" />
            <span className="hidden border-l pl-4 font-mono text-xs text-muted-foreground sm:inline">
              panel
            </span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Suspense fallback={<Skeleton className="h-8 w-28" />}>
              <CurrentUserMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10"
      >
        {children}
      </main>
    </div>
  );
}

async function CurrentUserMenu() {
  const user = await getCurrentUser();
  return <UserMenu user={user} />;
}
