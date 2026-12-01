"use client";

import {
  FileCodeIcon,
  Layers01Icon,
  PencilEdit02Icon,
  PlusIcon,
  TrashIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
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

/** Collections of service templates, and the TOML service definitions. */
export function CollectionsPanel({
  collections,
  services,
  invalidServices,
  canManageCollections,
  canManageServices,
}: {
  collections: Collection[];
  services: ServiceDefinition[];
  invalidServices: InvalidService[];
  /** Create, edit and delete collections (`collections.manage`). */
  canManageCollections: boolean;
  /** Read and change TOML definitions (`services.manage`). */
  canManageServices: boolean;
}) {
  const router = useRouter();
  const [collectionDialog, setCollectionDialog] = useState<{
    collection: Collection | null;
  } | null>(null);
  const [deleteCollection, setDeleteCollection] = useState<Collection | null>(
    null,
  );
  const [serviceDialog, setServiceDialog] = useState<ServiceDialogTarget>(null);
  const [deleteService, setDeleteService] = useState<string | null>(null);

  const servicesByKey = new Map(
    services.map((service) => [service.key, service]),
  );
  const collectionsFor = (key: string) =>
    collections.filter((collection) => collection.services.includes(key));

  async function removeCollection(collection: Collection) {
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
    router.refresh();
  }

  async function removeService(key: string) {
    try {
      await apiRequest(`/v0/admin/services/${key}`, {
        method: "DELETE",
        fallbackError: "Could not delete the service.",
      });
    } catch (cause) {
      toast.error(causeMessage(cause, "Could not delete the service."));
      throw cause;
    }
    toast.success(`Deleted ${servicesByKey.get(key)?.name ?? key}`);
    router.refresh();
  }

  const deleteServiceUsage = deleteService
    ? collectionsFor(deleteService).map((collection) => collection.name)
    : [];

  return (
    <div className="grid gap-10">
      <section className="grid gap-4">
        <SectionHeader
          title="Collections"
          description="Groups of services offered together on the create-server page."
          action={
            canManageCollections && (
              <Button
                type="button"
                size="sm"
                onClick={() => setCollectionDialog({ collection: null })}
              >
                <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
                New collection
              </Button>
            )
          }
        />

        {collections.length === 0 ? (
          <EmptyState
            icon={Layers01Icon}
            title="No collections yet"
            text="Create a collection to group services, for example all Minecraft templates."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {collections.map((collection) => (
              <li
                key={collection.id}
                className="flex flex-col gap-3 rounded-xl border bg-card p-4"
              >
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--granite-clay)]/10 text-[var(--granite-clay)]">
                    <HugeiconsIcon icon={Layers01Icon} className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-medium">{collection.name}</h3>
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {collection.description || "No description"}
                    </p>
                  </div>
                  <div
                    className="flex shrink-0 gap-1"
                    hidden={!canManageCollections}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${collection.name}`}
                      onClick={() => setCollectionDialog({ collection })}
                    >
                      <HugeiconsIcon icon={PencilEdit02Icon} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${collection.name}`}
                      onClick={() => setDeleteCollection(collection)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <HugeiconsIcon icon={TrashIcon} />
                    </Button>
                  </div>
                </div>
                {collection.services.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No services yet.
                  </p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {collection.services.map((key) => {
                      const service = servicesByKey.get(key);
                      return (
                        <li key={key}>
                          <Badge
                            variant={service ? "secondary" : "destructive"}
                            title={
                              service
                                ? serviceSummary(service)
                                : "This definition is missing or invalid."
                            }
                          >
                            {service?.name ?? key}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-4">
        <SectionHeader
          title="Services"
          description={
            <>
              Server templates defined as TOML files in the API&apos;s{" "}
              <code className="font-mono">services/</code> directory, like
              Pterodactyl eggs.
            </>
          }
          action={
            canManageServices && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setServiceDialog({ key: null })}
              >
                <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
                New service
              </Button>
            )
          }
        />

        {services.length === 0 && invalidServices.length === 0 ? (
          <EmptyState
            icon={FileCodeIcon}
            title="No services yet"
            text="Add a service definition to offer it as a template."
          />
        ) : (
          <ul className="grid gap-2">
            {services.map((service) => {
              const usedIn = collectionsFor(service.key);
              return (
                <ServiceRow
                  key={service.key}
                  serviceKey={service.key}
                  title={service.name}
                  editable={canManageServices}
                  onEdit={() => setServiceDialog({ key: service.key })}
                  onDelete={() => setDeleteService(service.key)}
                >
                  <span>{serviceSummary(service)}</span>
                  {usedIn.length > 0 && (
                    <span>
                      {" "}
                      · in {usedIn.map((item) => item.name).join(", ")}
                    </span>
                  )}
                </ServiceRow>
              );
            })}
            {invalidServices.map((service) => (
              <ServiceRow
                key={service.key}
                serviceKey={service.key}
                title={service.key}
                invalid
                editable={canManageServices}
                onEdit={() => setServiceDialog({ key: service.key })}
                onDelete={() => setDeleteService(service.key)}
              >
                <span className="text-destructive">
                  {shortServiceError(service.error)}
                </span>
              </ServiceRow>
            ))}
          </ul>
        )}
      </section>

      <CollectionDialog
        open={collectionDialog !== null}
        collection={collectionDialog?.collection ?? null}
        services={services}
        onClose={() => setCollectionDialog(null)}
      />
      <ServiceDialog
        target={serviceDialog}
        onClose={() => setServiceDialog(null)}
      />
      <ConfirmDeleteDialog
        open={deleteCollection !== null}
        title={`Delete ${deleteCollection?.name ?? "collection"}?`}
        description="The collection is removed. Its service definitions and any servers created from them are not affected."
        action="Delete collection"
        onConfirm={() =>
          deleteCollection
            ? removeCollection(deleteCollection)
            : Promise.resolve()
        }
        onClose={() => setDeleteCollection(null)}
      />
      <ConfirmDeleteDialog
        open={deleteService !== null}
        title={`Delete ${
          (deleteService && servicesByKey.get(deleteService)?.name) ??
          deleteService ??
          "service"
        }?`}
        description={
          <>
            <code className="font-mono">services/{deleteService}.toml</code> is
            deleted
            {deleteServiceUsage.length > 0
              ? ` and removed from ${deleteServiceUsage.join(", ")}`
              : ""}
            . Servers created from it keep running.
          </>
        }
        action="Delete service"
        onConfirm={() =>
          deleteService ? removeService(deleteService) : Promise.resolve()
        }
        onClose={() => setDeleteService(null)}
      />
    </div>
  );
}

function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="font-medium">{title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

function EmptyState({
  icon,
  title,
  text,
}: {
  icon: IconSvgElement;
  title: string;
  text: string;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
        <HugeiconsIcon icon={icon} className="size-5" />
      </span>
      <h3 className="mt-4 font-medium">{title}</h3>
      <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
        {text}
      </p>
    </div>
  );
}

function ServiceRow({
  serviceKey,
  title,
  invalid = false,
  editable,
  onEdit,
  onDelete,
  children,
}: {
  serviceKey: string;
  title: string;
  invalid?: boolean;
  editable: boolean;
  onEdit: () => void;
  onDelete: () => void;
  children: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3 sm:px-4">
      <span
        className={
          invalid
            ? "grid size-9 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive"
            : "grid size-9 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground"
        }
      >
        <HugeiconsIcon
          icon={invalid ? TriangleAlertIcon : FileCodeIcon}
          className="size-4"
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{title}</span>
          <code className="font-mono text-xs text-muted-foreground">
            {serviceKey}.toml
          </code>
          {invalid && <Badge variant="destructive">Invalid</Badge>}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {children}
        </p>
      </div>
      <div className="flex shrink-0 gap-1" hidden={!editable}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Edit ${title}`}
          onClick={onEdit}
        >
          <HugeiconsIcon icon={PencilEdit02Icon} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete ${title}`}
          onClick={onDelete}
          className="text-muted-foreground hover:text-destructive"
        >
          <HugeiconsIcon icon={TrashIcon} />
        </Button>
      </div>
    </li>
  );
}
