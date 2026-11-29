import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { FileEditorProvider } from "@/components/file-editor-provider";
import { ServerAvatar } from "@/components/server-avatar";
import { ServerLiveProvider } from "@/components/server-live";
import { ServerTabs } from "@/components/server-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import type { ServerResponse } from "@/lib/types";

type Params = LayoutProps<"/dashboard/servers/[id]">["params"];

export default function ServerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Params;
}) {
  return (
    <div
      data-server-layout
      className="flex h-[calc(100dvh-3.5rem)] min-h-[32rem]"
    >
      <Suspense fallback={<ServerLoading />}>
        <ServerShell params={params}>{children}</ServerShell>
      </Suspense>
    </div>
  );
}

function ServerLoading() {
  return (
    <>
      <div className="hidden w-56 shrink-0 flex-col border-r bg-muted/20 md:flex">
        <div className="flex h-14 items-center gap-2 border-b px-4">
          <Skeleton className="size-10 rounded-lg" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="grid gap-2 p-3">
          {[0, 1, 2, 3, 4].map((row) => (
            <Skeleton key={row} className="h-10 w-full rounded-lg" />
          ))}
        </div>
      </div>
      <div className="min-h-0 min-w-0 flex-1 p-4 sm:p-6">
        <Skeleton className="h-full w-full rounded-xl" />
      </div>
    </>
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
  if (!/^\d+$/.test(id)) notFound();
  const data = await apiGet<ServerResponse>(`/v1/servers/${id}`);
  if (!data) notFound();

  const navigation = (
    <ServerTabs serverId={data.server.id} kind={data.server.kind} />
  );

  return (
    <ServerLiveProvider
      serverId={data.server.id}
      initialStatus={data.server.status}
      initialContainerState={data.container_state}
      initialInstalling={data.server.installing}
    >
      <aside className="hidden w-56 shrink-0 flex-col border-r bg-muted/20 md:flex">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <ServerAvatar name={data.server.name} icon={data.server.icon} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{data.server.name}</p>
            <p className="text-[11px] text-muted-foreground capitalize">
              {data.server.kind} service
            </p>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ServerTabs
            serverId={data.server.id}
            kind={data.server.kind}
            variant="sidebar"
          />
        </div>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="shrink-0 border-b bg-background/95 md:hidden">
          {navigation}
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <FileEditorProvider
            serverId={data.server.id}
            permissions={data.permissions}
          >
            {children}
          </FileEditorProvider>
        </div>
      </div>
    </ServerLiveProvider>
  );
}
