import type { Metadata } from "next";
import { Suspense } from "react";
import { SubUsers } from "@/components/sub-users";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Subusers" };

export default function ServerSubUsersPage({
  params,
}: PageProps<"/dashboard/servers/[id]/subusers">) {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
      <SubUsersPage params={params} />
    </Suspense>
  );
}

async function SubUsersPage({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]/subusers">["params"];
}) {
  const { id } = await params;
  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <SubUsers serverId={Number(id)} />
    </div>
  );
}
