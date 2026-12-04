import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsForm } from "@/components/settings-form";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import type { ServersResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">
        Settings
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Update how your account appears and change your password.
      </p>
      <Suspense fallback={<SettingsSkeleton />}>
        <Settings />
      </Suspense>
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <Skeleton className="hidden h-48 w-full rounded-xl lg:block" />
      <div className="grid gap-6">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </div>
  );
}

async function Settings() {
  const [user, servers] = await Promise.all([
    getCurrentUser(),
    apiGet<ServersResponse>("/v0/servers"),
  ]);
  if (!user) redirect("/login");
  return (
    <SettingsForm user={user} serverCount={servers?.servers.length ?? 0} />
  );
}
