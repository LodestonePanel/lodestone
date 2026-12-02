import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ServiceCreator } from "@/components/admin/service-creator";
import { PanelShell } from "@/components/panel-shell";
import { PageSkeleton } from "@/components/state-views";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { can, canOpenAdmin } from "@/lib/permissions";
import type { Collection } from "@/lib/types";

export const metadata: Metadata = { title: "New service" };

export default function NewServicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <PanelShell>
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <NewService params={params} />
      </Suspense>
    </PanelShell>
  );
}

async function NewService({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || !canOpenAdmin(user)) redirect("/dashboard");
  if (!/^\d+$/.test(id)) notFound();

  const collection = await apiGet<Collection>(`/v0/admin/collections/${id}`);
  if (!collection) notFound();

  return (
    <ServiceCreator
      collectionId={collection.id}
      collectionName={collection.name}
      canManage={can(user, "services.manage")}
    />
  );
}
