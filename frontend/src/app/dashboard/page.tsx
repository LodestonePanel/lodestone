import { ServerIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CreateServerDialog } from "@/components/create-server-dialog";
import { LogoutButton } from "@/components/logout-button";
import { ServerStatusBadge } from "@/components/server-status-badge";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import type { ServersResponse, UsersResponse } from "@/lib/types";

export default function DashboardPage() {
  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 dark:bg-black">
      <Suspense
        fallback={
          <p className="text-center text-sm text-zinc-600 dark:text-zinc-400">
            Loading your dashboard…
          </p>
        }
      >
        <Dashboard />
      </Suspense>
    </main>
  );
}

async function Dashboard() {
  const [user, serverData, userData] = await Promise.all([
    getCurrentUser(),
    apiGet<ServersResponse>("/v1/servers"),
    apiGet<UsersResponse>("/v1/users"),
  ]);
  const servers = serverData?.servers ?? [];
  const users = userData?.users ?? [];

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
            Granite
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Hello, {user.username}
          </h1>
        </div>
        <LogoutButton />
      </header>

      <section className="mt-10">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            Servers
          </h2>
          <CreateServerDialog currentUser={user} users={users} />
        </div>

        {servers.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-black/15 px-6 py-12 text-center dark:border-white/15">
            <ServerIcon className="mx-auto size-8 text-zinc-400" />
            <p className="mt-3 font-medium text-zinc-900 dark:text-zinc-100">
              No servers yet
            </p>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Create your first Minecraft server to get started.
            </p>
          </div>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {servers.map((server) => (
              <li key={server.id}>
                <Link
                  href={`/dashboard/servers/${server.id}`}
                  className="block h-full rounded-2xl border border-black/10 bg-white p-5 shadow-sm transition-colors hover:border-black/25 dark:border-white/10 dark:bg-zinc-900 dark:hover:border-white/25"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="truncate font-semibold text-zinc-900 dark:text-zinc-50">
                      {server.name}
                    </h3>
                    <ServerStatusBadge status={server.status} />
                  </div>
                  {server.description && (
                    <p className="mt-1.5 line-clamp-2 text-sm text-zinc-600 dark:text-zinc-400">
                      {server.description}
                    </p>
                  )}
                  <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
                    Owner {server.owner.username} · Port {server.port}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
