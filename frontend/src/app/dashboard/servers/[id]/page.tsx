import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ServerConsole } from "@/components/server-console";
import { ServerStatusBadge } from "@/components/server-status-badge";
import { apiGet } from "@/lib/api";
import type { ServerResponse } from "@/lib/types";

export default function ServerPage({
  params,
}: PageProps<"/dashboard/servers/[id]">) {
  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="mx-auto w-full max-w-4xl">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-50"
        >
          <ArrowLeftIcon className="size-4" />
          All servers
        </Link>
        <Suspense
          fallback={
            <p className="mt-6 text-sm text-zinc-600 dark:text-zinc-400">
              Loading server…
            </p>
          }
        >
          <ServerDetails params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function ServerDetails({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]">["params"];
}) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    notFound();
  }

  const data = await apiGet<ServerResponse>(`/v1/servers/${id}`);
  if (!data) {
    notFound();
  }
  const { server, container_state } = data;

  return (
    <>
      <header className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {server.name}
            </h1>
            <ServerStatusBadge
              status={server.status}
              containerState={container_state}
            />
          </div>
          {server.description && (
            <p className="mt-2 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
              {server.description}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-zinc-500 dark:text-zinc-400">Owner</dt>
          <dd className="text-zinc-900 dark:text-zinc-100">
            {server.owner.username}
          </dd>
          <dt className="text-zinc-500 dark:text-zinc-400">Port</dt>
          <dd className="font-mono text-zinc-900 dark:text-zinc-100">
            {server.port}
          </dd>
        </dl>
      </header>

      <div className="mt-6">
        <ServerConsole serverId={server.id} />
      </div>
    </>
  );
}
