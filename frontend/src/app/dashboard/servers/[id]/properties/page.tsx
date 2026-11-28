import type { Metadata } from "next";
import { Suspense } from "react";
import { PropertiesEditor } from "@/components/properties-editor";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Properties" };

export default function ServerPropertiesPage({
  params,
}: PageProps<"/dashboard/servers/[id]/properties">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4" aria-busy>
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      }
    >
      <Properties params={params} />
    </Suspense>
  );
}

async function Properties({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]/properties">["params"];
}) {
  const { id } = await params;
  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <PropertiesEditor serverId={Number(id)} />
    </div>
  );
}
