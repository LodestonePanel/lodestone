import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ServerSettings } from "@/components/server-settings";
import { SessionExpired } from "@/components/session-expired";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import { can } from "@/lib/permissions";
import type { AuthResponse, ServerResponse, UsersResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Settings" };

type Route = PageProps<"/dashboard/servers/[id]/settings">;

export default function ServerSettingsPage({ params }: Route) {
  return (
    <Suspense
      fallback={<Skeleton className="h-96 w-full max-w-2xl rounded-xl" />}
    >
      <Settings params={params} />
    </Suspense>
  );
}

async function Settings({ params }: { params: Route["params"] }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [data, users, auth] = await Promise.all([
    apiGet<ServerResponse>(`/v0/servers/${id}`),
    apiGet<UsersResponse>("/v0/users"),
    apiGet<AuthResponse>("/v0/auth/me"),
  ]);
  if (!data || !auth) return <SessionExpired />;

  return (
    <div className="h-full min-h-0 overflow-auto p-4 sm:p-6">
      <ServerSettings
        server={data.server}
        users={users?.users ?? []}
        canManage={data.permissions === undefined}
        canAdminister={can(auth.user, "servers.manage_all")}
      />
    </div>
  );
}
