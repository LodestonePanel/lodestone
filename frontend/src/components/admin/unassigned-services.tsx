"use client";

import {
  ChevronLeftIcon,
  FileCodeIcon,
  PencilEdit02Icon,
  TrashIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDeleteDialog } from "@/components/admin/confirm-delete-dialog";
import {
  ServiceDialog,
  type ServiceDialogTarget,
} from "@/components/admin/service-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest, causeMessage } from "@/lib/client-api";
import { serviceSummary, shortServiceError } from "@/lib/services";
import type {
  Collection,
  InvalidService,
  ServiceDefinition,
} from "@/lib/types";

/** Services not grouped into any collection, kept visible but clearly marked. */
export function UnassignedServices({
  collections,
  services,
  invalidServices,
  canManageServices,
}: {
  collections: Collection[];
  services: ServiceDefinition[];
  invalidServices: InvalidService[];
  canManageServices: boolean;
}) {
  const router = useRouter();
  const [serviceDialog, setServiceDialog] = useState<ServiceDialogTarget>(null);
  const [deleteService, setDeleteService] = useState<string | null>(null);

  const assigned = new Set(collections.flatMap((item) => item.services));
  const unassigned = services.filter((service) => !assigned.has(service.key));
  const invalidUnassigned = invalidServices.filter(
    (service) => !assigned.has(service.key),
  );

  async function deleteFile(key: string) {
    try {
      await apiRequest(`/v0/admin/services/${key}`, {
        method: "DELETE",
        fallbackError: "Could not delete the service.",
      });
    } catch (cause) {
      toast.error(causeMessage(cause, "Could not delete the service."));
      throw cause;
    }
    toast.success(`Deleted services/${key}.toml`);
    router.refresh();
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <Link
        href="/admin?tab=collections"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <HugeiconsIcon icon={ChevronLeftIcon} className="size-4" />
        All collections
      </Link>

      <div className="mt-4">
        <h1 className="text-2xl font-semibold tracking-[-0.03em]">
          Unassigned services
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          These TOML definitions do not belong to a collection yet. Create a
          collection and add them there to offer them as templates.
        </p>
      </div>

      <section className="mt-8 grid gap-4">
        {unassigned.length === 0 && invalidUnassigned.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
              <HugeiconsIcon icon={FileCodeIcon} className="size-5" />
            </span>
            <h2 className="mt-4 font-medium">Everything is assigned</h2>
            <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
              Every service belongs to a collection. New services are created
              inside a collection.
            </p>
          </div>
        ) : (
          <ul className="grid gap-2">
            {unassigned.map((service) => (
              <li
                key={service.key}
                className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3 sm:px-4"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground">
                  <HugeiconsIcon icon={FileCodeIcon} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{service.name}</span>
                    <code className="font-mono text-xs text-muted-foreground">
                      {service.key}.toml
                    </code>
                    <Badge variant="secondary">{serviceSummary(service)}</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {service.description || "No description"}
                  </p>
                </div>
                {canManageServices && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${service.key}`}
                      onClick={() => setServiceDialog({ key: service.key })}
                    >
                      <HugeiconsIcon icon={PencilEdit02Icon} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${service.key}`}
                      onClick={() => setDeleteService(service.key)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <HugeiconsIcon icon={TrashIcon} />
                    </Button>
                  </div>
                )}
              </li>
            ))}
            {invalidUnassigned.map((service) => (
              <li
                key={service.key}
                className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3 sm:px-4"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive">
                  <HugeiconsIcon icon={TriangleAlertIcon} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{service.key}</span>
                    <code className="font-mono text-xs text-muted-foreground">
                      {service.key}.toml
                    </code>
                    <Badge variant="destructive">Invalid</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-destructive">
                    {shortServiceError(service.error)}
                  </p>
                </div>
                {canManageServices && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${service.key}`}
                      onClick={() => setServiceDialog({ key: service.key })}
                    >
                      <HugeiconsIcon icon={PencilEdit02Icon} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${service.key}`}
                      onClick={() => setDeleteService(service.key)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <HugeiconsIcon icon={TrashIcon} />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ServiceDialog
        target={serviceDialog}
        onClose={() => setServiceDialog(null)}
      />
      <ConfirmDeleteDialog
        open={deleteService !== null}
        title={`Delete services/${deleteService ?? "service"}.toml?`}
        description="The TOML file is deleted. Servers created from it keep running."
        action="Delete service"
        onConfirm={() =>
          deleteService ? deleteFile(deleteService) : Promise.resolve()
        }
        onClose={() => setDeleteService(null)}
      />
    </div>
  );
}
