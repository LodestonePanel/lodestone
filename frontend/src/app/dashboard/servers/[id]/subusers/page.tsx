import type { Metadata } from "next";
import { Suspense } from "react";
import { SubUsers } from "@/components/sub-users";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Sub-Users" };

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
  return <SubUsers serverId={Number(id)} />;
}
