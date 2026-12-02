"use client";

import {
  ChevronLeftIcon,
  FileCodeIcon,
  MinusIcon,
  PencilEdit02Icon,
  PlusIcon,
  TrashIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CollectionDialog } from "@/components/admin/collection-dialog";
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

/** Pterodactyl-style nest detail: one collection and the eggs inside it. */
export function CollectionDetail({
  collection,
  services,
  invalidServices,
  allServices,
  collections,
  canManageCollections,
  canManageServices,
}: {
  collection: Collection;
  services: ServiceDefinition[];
  invalidServices: InvalidService[];
  /** Every service on disk, for the collection edit dialog. */
  allServices: ServiceDefinition[];
  /** Every collection, so already assigned services can be hidden. */
  collections: Collection[];
  canManageCollections: boolean;
  canManageServices: boolean;
}) {
  const router = useRouter();
  const [editCollection, setEditCollection] = useState(false);
  const [deleteCollection, setDeleteCollection] = useState(false);
  const [serviceDialog, setServiceDialog] = useState<ServiceDialogTarget>(null);
  const [removeService, setRemoveService] = useState<string | null>(null);
  const [deleteService, setDeleteService] = useState<string | null>(null);

  const byKey = new Map(services.map((service) => [service.key, service]));
  const invalidByKey = new Map(
    invalidServices.map((service) => [service.key, service]),
  );

  async function removeCollection() {
    try {
      await apiRequest(`/v0/admin/collections/${collection.id}`, {
        method: "DELETE",
        fallbackError: "Could not delete the collection.",
      });
    } catch (cause) {
      toast.error(causeMessage(cause, "Could not delete the collection."));
      throw cause;
    }
    toast.success(`Deleted ${collection.name}`);
    router.push("/admin?tab=collections");
    router.refresh();
  }

  async function detachService(key: string) {
    try {
      await apiRequest(
        `/v0/admin/collections/${collection.id}/services/${key}`,
        { method: "DELETE", fallbackError: "Could not remove the service." },
      );
    } catch (cause) {
      toast.error(causeMessage(cause, "Could not remove the service."));
      throw cause;
    }
    toast.success(
      `Removed ${byKey.get(key)?.name ?? key} from this collection`,
    );
    router.refresh();
  }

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

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-[-0.03em]">
            {collection.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {collection.description || "No description"}
          </p>
        </div>
        {canManageCollections && (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditCollection(true)}
            >
              <HugeiconsIcon icon={PencilEdit02Icon} data-icon="inline-start" />
              Edit collection
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteCollection(true)}
              className="text-destructive hover:text-destructive"
            >
              <HugeiconsIcon icon={TrashIcon} data-icon="inline-start" />
              Delete
            </Button>
          </div>
        )}
      </div>

      <section className="mt-8 grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-medium">Services</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Templates in this collection. Each one is defined by a TOML file.
            </p>
          </div>
          {canManageServices && (
            <Link
              href={`/admin/collections/${collection.id}/services/new`}
              className="inline-flex items-center gap-2 rounded-md border bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
            >
              <HugeiconsIcon
                icon={PlusIcon}
                className="size-4"
                data-icon="inline-start"
              />
              New service
            </Link>
          )}
        </div>

        {collection.services.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
              <HugeiconsIcon icon={FileCodeIcon} className="size-5" />
            </span>
            <h3 className="mt-4 font-medium">No services yet</h3>
            <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
              Add a service to offer it as a template on the create-server page.
            </p>
            {canManageServices && (
              <Link
                href={`/admin/collections/${collection.id}/services/new`}
                className="mt-5 inline-flex items-center gap-2 rounded-md border bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <HugeiconsIcon
                  icon={PlusIcon}
                  className="size-4"
                  data-icon="inline-start"
                />
                New service
              </Link>
            )}
          </div>
        ) : (
          <ul className="grid gap-2">
            {collection.services.map((key) => {
              const service = byKey.get(key);
              const invalid = invalidByKey.get(key);
              return (
                <li
                  key={key}
                  className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3 sm:px-4"
                >
                  <span
                    className={
                      service
                        ? "grid size-9 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground"
                        : "grid size-9 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive"
                    }
                  >
                    <HugeiconsIcon
                      icon={service ? FileCodeIcon : TriangleAlertIcon}
                      className="size-4"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">
                        {service?.name ?? key}
                      </span>
                      <code className="font-mono text-xs text-muted-foreground">
                        {key}.toml
                      </code>
                      {service && (
                        <Badge variant="secondary">
                          {serviceSummary(service)}
                        </Badge>
                      )}
                      {invalid && <Badge variant="destructive">Invalid</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {service
                        ? service.description || "No description"
                        : shortServiceError(
                            invalid?.error ?? "Missing definition",
                          )}
                    </p>
                  </div>
                  {canManageServices && (
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Edit ${key}`}
                        onClick={() => setServiceDialog({ key })}
                      >
                        <HugeiconsIcon icon={PencilEdit02Icon} />
                      </Button>
                      {canManageCollections && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${key} from ${collection.name}`}
                          onClick={() => setRemoveService(key)}
                        >
                          <HugeiconsIcon icon={MinusIcon} />
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete ${key}`}
                        onClick={() => setDeleteService(key)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <HugeiconsIcon icon={TrashIcon} />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CollectionDialog
        open={editCollection}
        collection={collection}
        services={allServices}
        collections={collections}
        onClose={() => setEditCollection(false)}
      />
      <ServiceDialog
        target={serviceDialog}
        collectionId={collection.id}
        onClose={() => setServiceDialog(null)}
      />
      <ConfirmDeleteDialog
        open={deleteCollection}
        title={`Delete ${collection.name}?`}
        description="The collection is removed. Its service definitions and any servers created from them are not affected."
        action="Delete collection"
        onConfirm={removeCollection}
        onClose={() => setDeleteCollection(false)}
      />
      <ConfirmDeleteDialog
        open={removeService !== null}
        title={`Remove ${removeService ?? "service"}?`}
        description="The TOML file stays on disk; the service is only removed from this collection."
        action="Remove from collection"
        onConfirm={() =>
          removeService ? detachService(removeService) : Promise.resolve()
        }
        onClose={() => setRemoveService(null)}
      />
      <ConfirmDeleteDialog
        open={deleteService !== null}
        title={`Delete services/${deleteService ?? "service"}.toml?`}
        description="The TOML file is deleted and the service is removed from every collection. Servers created from it keep running."
        action="Delete service"
        onConfirm={() =>
          deleteService ? deleteFile(deleteService) : Promise.resolve()
        }
        onClose={() => setDeleteService(null)}
      />
    </div>
  );
}
