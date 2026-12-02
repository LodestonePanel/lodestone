import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { UnassignedServices } from "@/components/admin/unassigned-services";
import { PanelShell } from "@/components/panel-shell";
import { InlineError, PageSkeleton } from "@/components/state-views";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { can, canOpenAdmin } from "@/lib/permissions";
import type { CollectionsResponse, ServicesResponse } from "@/lib/types";

export const metadata: Metadata = { title: "Unassigned services" };

export default function UnassignedPage() {
  return (
    <PanelShell>
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <Unassigned />
      </Suspense>
    </PanelShell>
  );
}

async function Unassigned() {
  const user = await getCurrentUser();
  if (!user || !canOpenAdmin(user)) redirect("/dashboard");

  const [collectionData, serviceData] = await Promise.all([
    apiGet<CollectionsResponse>("/v0/admin/collections"),
    apiGet<ServicesResponse>("/v0/admin/services"),
  ]);

  return (
    <div>
      {(!collectionData || !serviceData) && (
        <InlineError
          className="mb-6"
          message="Couldn't load service definitions. Refresh the page to try again."
        />
      )}
      <UnassignedServices
        collections={collectionData?.collections ?? []}
        services={serviceData?.services ?? []}
        invalidServices={serviceData?.invalid ?? []}
        canManageServices={can(user, "services.manage")}
      />
    </div>
  );
}
