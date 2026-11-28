import type { Metadata } from "next";
import { Suspense } from "react";
import { ServerConsole } from "@/components/server-console";
import { ServerIdentity } from "@/components/server-identity";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Console" };

export default function ServerConsolePage({
  params,
}: PageProps<"/dashboard/servers/[id]">) {
  return <Console params={params} />;
}

async function Console({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]">["params"];
}) {
  const { id } = await params;
  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto p-4 sm:p-6">
      <Suspense fallback={<Skeleton className="h-48 w-full rounded-xl" />}>
        <ServerIdentity serverId={Number(id)} />
      </Suspense>
      <div className="min-h-[24rem] flex-1">
        <ServerConsole serverId={Number(id)} />
      </div>
    </div>
  );
}
