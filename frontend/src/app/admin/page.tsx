import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminDashboard } from "@/components/admin-dashboard";
import { PanelShell } from "@/components/panel-shell";
import { InlineError, PageSkeleton } from "@/components/state-views";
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
  return <PageSkeleton rows={3} />;
}

async function Admin() {
  const user = await getCurrentUser();
  if (user?.role !== "admin") redirect("/dashboard");

  const [userData, serverData] = await Promise.all([
    apiGet<UsersResponse>("/v0/users"),
    apiGet<ServersResponse>("/v0/servers"),
  ]);
  // Admins receive full user records; non-admins never reach this page.
  const users = (userData?.users ?? []) as User[];
  const servers = serverData?.servers ?? [];

  return (
    <div>
      {(!userData || !serverData) && (
        <InlineError
          className="mb-6"
          message="Couldn't load all admin data. Refresh the page to try again."
        />
      )}
      <AdminDashboard currentUser={user} users={users} servers={servers} />
    </div>
  );
}
