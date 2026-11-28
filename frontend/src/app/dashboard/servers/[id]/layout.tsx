import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { FileEditorProvider } from "@/components/file-editor-provider";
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
      className="flex h-[calc(100dvh-3.5rem)] min-h-[32rem] flex-col"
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
      <div className="sticky top-14 z-30 shrink-0 border-b bg-background/95 px-5 py-2 backdrop-blur">
        <Skeleton className="h-9 w-full max-w-2xl" />
      </div>
      <div className="min-h-0 flex-1 p-4 sm:p-6">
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

  return (
    <ServerLiveProvider
      serverId={data.server.id}
      initialStatus={data.server.status}
      initialContainerState={data.container_state}
    >
      <div className="sticky top-14 z-30 shrink-0 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto w-full max-w-6xl px-3 sm:px-5">
          <ServerTabs serverId={data.server.id} kind={data.server.kind} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <FileEditorProvider
          serverId={data.server.id}
          permissions={data.permissions}
        >
          {children}
        </FileEditorProvider>
      </div>
    </ServerLiveProvider>
  );
}
