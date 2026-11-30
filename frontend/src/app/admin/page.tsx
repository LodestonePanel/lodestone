import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminDashboard } from "@/components/admin-dashboard";
import { PanelShell } from "@/components/panel-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import type { ServersResponse, User, UsersResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <PanelShell>
      <Suspense fallback={<AdminSkeleton />}>
        <Admin />
      </Suspense>
    </PanelShell>
  );
}

function AdminSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="mt-2 h-4 w-56" />
      <div className="mt-8 grid gap-2">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-14 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

async function Admin() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") redirect("/dashboard");

  const [userData, serverData] = await Promise.all([
    apiGet<UsersResponse>("/v0/users"),
    apiGet<ServersResponse>("/v0/servers"),
  ]);
  // Admins receive full user records; non-admins never reach this page.
  const users = (userData?.users ?? []) as User[];
  const servers = serverData?.servers ?? [];

  return <AdminDashboard currentUser={user} users={users} servers={servers} />;
}
