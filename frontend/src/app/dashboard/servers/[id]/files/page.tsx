import type { Metadata } from "next";
import { Suspense } from "react";
import { FileManager } from "@/components/file-manager";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Files" };

export default function ServerFilesPage({
  params,
}: PageProps<"/dashboard/servers/[id]/files">) {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem] w-full rounded-xl" />}>
      <Files params={params} />
    </Suspense>
  );
}

async function Files({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]/files">["params"];
}) {
  const { id } = await params;
  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <FileManager serverId={Number(id)} />
    </div>
  );
}
