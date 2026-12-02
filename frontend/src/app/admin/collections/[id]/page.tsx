import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CollectionDetail } from "@/components/admin/collection-detail";
import { PanelShell } from "@/components/panel-shell";
import { InlineError, PageSkeleton } from "@/components/state-views";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { can, canOpenAdmin } from "@/lib/permissions";
import type {
  Collection,
  CollectionsResponse,
  ServicesResponse,
} from "@/lib/types";

export const metadata: Metadata = { title: "Collection" };

export default function CollectionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <PanelShell>
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <CollectionView params={params} />
      </Suspense>
    </PanelShell>
  );
}

async function CollectionView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || !canOpenAdmin(user)) redirect("/dashboard");
  if (!/^\d+$/.test(id)) notFound();

  const [collectionData, serviceData, collectionDataList] = await Promise.all([
    apiGet<Collection>(`/v0/admin/collections/${id}`),
    apiGet<ServicesResponse>("/v0/admin/services"),
    apiGet<CollectionsResponse>("/v0/admin/collections"),
  ]);

  if (!collectionData) notFound();

  const services = serviceData?.services ?? [];
  const byKey = new Map(services.map((service) => [service.key, service]));
  const invalidByKey = new Map(
    (serviceData?.invalid ?? []).map((service) => [service.key, service]),
  );

  return (
    <div>
      {!serviceData && (
        <InlineError
          className="mb-6"
          message="Couldn't load service definitions. Refresh the page to try again."
        />
      )}
      <CollectionDetail
        collection={collectionData}
        services={collectionData.services.flatMap((key) => {
          const service = byKey.get(key);
          return service ? [service] : [];
        })}
        invalidServices={collectionData.services.flatMap((key) => {
          const invalid = invalidByKey.get(key);
          return invalid ? [invalid] : [];
        })}
        allServices={services}
        collections={collectionDataList?.collections ?? []}
        canManageCollections={can(user, "collections.manage")}
        canManageServices={can(user, "services.manage")}
      />
    </div>
  );
}
