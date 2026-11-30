import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { Brand } from "@/components/brand";
import { MainNav } from "@/components/main-nav";
import { SiteFooter } from "@/components/site-footer";
import { ThemeToggle } from "@/components/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import { UserMenu } from "@/components/user-menu";
import { getCurrentUser } from "@/lib/auth";

/** Shared header and page frame for the dashboard and settings pages. */
export function PanelShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-backdrop-filter:bg-background/70">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4 sm:gap-6 sm:px-6">
          <Brand href="/dashboard" />
          <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
          <Suspense
            fallback={
              <span className="px-1 text-sm font-medium text-muted-foreground">
                Servers
              </span>
            }
          >
            <HeaderNav />
          </Suspense>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Suspense fallback={<Skeleton className="h-9 w-9 rounded-full" />}>
              <CurrentUserMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <main id="main-content" className="w-full flex-1">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

async function HeaderNav() {
  const user = await getCurrentUser();
  return <MainNav isAdmin={user?.role === "admin"} />;
}

async function CurrentUserMenu() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link
        href="/login"
        className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        Sign in
      </Link>
    );
  }
  return <UserMenu user={user} />;
}
