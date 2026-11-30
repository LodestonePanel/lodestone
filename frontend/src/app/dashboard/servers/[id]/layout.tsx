import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { FileEditorProvider } from "@/components/file-editor-provider";
import { ServerLiveProvider } from "@/components/server-live";
import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
import { SessionExpired } from "@/components/session-expired";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import type { ServerResponse } from "@/lib/types";

// This layout loads the server behind a Suspense boundary; skip instant
// validation until the data fetch moves into each page segment.
export const instant = false;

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
      <div className="hidden w-52 shrink-0 flex-col border-r bg-muted/20 md:flex">
        <div className="flex h-12 items-center gap-2 border-b px-2.5">
          <Skeleton className="size-9 rounded-lg" />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <div className="grid gap-1.5 p-2">
          {[0, 1, 2, 3, 4].map((row) => (
            <Skeleton key={row} className="h-9 w-full rounded-lg" />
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
  const data = await apiGet<ServerResponse>(`/v0/servers/${id}`);
  if (!data) return <SessionExpired />;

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
      <ServerSidebar
        serverId={data.server.id}
        name={data.server.name}
        icon={data.server.icon}
        kind={data.server.kind}
        avatarKey={data.server.avatar_key}
      />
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
