import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SetupFlow } from "@/components/setup-flow";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ADMIN_ROLE_ID } from "@/lib/types";

export const metadata: Metadata = { title: "Set up your account" };

export default function SetupPage() {
  return (
    <Suspense fallback={null}>
      <SetupGate />
    </Suspense>
  );
}

async function SetupGate() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <SetupFlow
      isAdmin={user.role_id === ADMIN_ROLE_ID}
      canCreateServers={can(user, "servers.create")}
      needsAvatar={!user.avatar_key}
      initialDisplayName={user.display_name}
      initialEmail={user.email}
    />
  );
}
