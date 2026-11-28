import type { Metadata } from "next";
import { Suspense } from "react";
import { ServerConsole } from "@/components/server-console";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Console" };

export default function ServerConsolePage({
  params,
}: PageProps<"/dashboard/servers/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem] w-full rounded-xl" />}>
      <Console params={params} />
    </Suspense>
  );
}

async function Console({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]">["params"];
}) {
  const { id } = await params;
  return <ServerConsole serverId={Number(id)} />;
}
