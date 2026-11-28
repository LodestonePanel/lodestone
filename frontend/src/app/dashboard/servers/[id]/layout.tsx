import {
  ArrowLeftIcon,
  BoxesIcon,
  CalendarIcon,
  PlugIcon,
  UserIcon,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { FileEditorProvider } from "@/components/file-editor-provider";
import { ServerAddress } from "@/components/server-address";
import { ServerAvatar } from "@/components/server-avatar";
import {
  LiveStatusBadge,
  ServerLiveProvider,
  ServerPowerControls,
} from "@/components/server-live";
import { ServerTabs } from "@/components/server-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import { softwareLabel } from "@/lib/software";
import type { ServerResponse } from "@/lib/types";

type Params = LayoutProps<"/dashboard/servers/[id]">["params"];

export default function ServerLayout({
  children,
  params,
}: LayoutProps<"/dashboard/servers/[id]">) {
  return (
    <div>
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeftIcon className="size-4" />
        All servers
      </Link>
      {/* Header and page share the live server state, so both wait for it. */}
      <Suspense fallback={<HeaderSkeleton />}>
        <ServerShell params={params}>{children}</ServerShell>
      </Suspense>
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border bg-card">
      <div className="space-y-3 p-4 sm:p-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="mt-5 h-8 w-full" />
      </div>
    </div>
  );
}

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof UserIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate font-mono text-xs font-medium">{children}</dd>
      </div>
    </div>
  );
}

async function ServerShell({
  params,
  children,
}: {
  params: Params;
  children: ReactNode;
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
  const created = new Date(server.created_at * 1000).toLocaleDateString("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  });

  return (
    <ServerLiveProvider
      serverId={server.id}
      initialStatus={server.status}
      initialContainerState={container_state}
    >
      <section className="mt-4 overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <ServerAvatar name={server.name} icon={server.icon} size="lg" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h1 className="min-w-0 truncate text-xl font-semibold tracking-[-0.03em] sm:text-2xl">
                    {server.name}
                  </h1>
                  <LiveStatusBadge />
                </div>
                {server.description && (
                  <p className="mt-1.5 max-w-prose text-sm leading-6 text-muted-foreground">
                    {server.description}
                  </p>
                )}
              </div>
            </div>
            <ServerPowerControls />
          </div>
          <dl className="mt-5 grid gap-x-6 gap-y-4 border-t pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <Fact icon={PlugIcon} label="Address">
              <ServerAddress port={server.port} />
            </Fact>
            <Fact icon={BoxesIcon} label="Software">
              {softwareLabel(server.software)}
            </Fact>
            <Fact icon={UserIcon} label="Owner">
              {server.owner.username}
            </Fact>
            <Fact icon={CalendarIcon} label="Created">
              {created}
            </Fact>
          </dl>
        </div>
        <div className="border-t bg-muted/20">
          <ServerTabs serverId={server.id} />
        </div>
      </section>
      <FileEditorProvider serverId={server.id} permissions={data.permissions}>
        <div className="mt-6">{children}</div>
      </FileEditorProvider>
    </ServerLiveProvider>
  );
}
