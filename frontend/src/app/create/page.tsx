import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CreateServerForm } from "@/components/create-server-form";
import { PanelShell } from "@/components/panel-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import type { UsersResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Create a service" };

export default function CreatePage() {
  return (
    <PanelShell>
      <Suspense fallback={<CreateSkeleton />}>
        <Create />
      </Suspense>
    </PanelShell>
  );
}

function CreateSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-3 h-9 w-52" />
      <Skeleton className="mt-2 h-4 w-72" />
      <div className="mt-8 grid gap-5">
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    </div>
  );
}

async function Create() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const userData = await apiGet<UsersResponse>("/v0/users");
  const users = userData?.users ?? [];

  return <CreateServerForm currentUser={user} users={users} />;
}
