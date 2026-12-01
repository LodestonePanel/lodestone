"use client";

import {
  LoaderCircleIcon,
  PlusIcon,
  TrashIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiDelete, apiFetch } from "@/lib/api";
import type { Collection, ServiceDefinition } from "@/lib/types";

type CollectionServicesDialogProps = {
  open: boolean;
  collection?: Collection;
  onClose: () => void;
  onOpenChange: (open: boolean) => void;
};

export function CollectionServicesDialog({
  open,
  collection,
  onClose,
  onOpenChange,
}: CollectionServicesDialogProps) {
  const [members, setMembers] = useState<string[]>([]);
  const [available, setAvailable] = useState<ServiceDefinition[]>([]);
  const [pending, setPending] = useState(false);
  const [selectedService, setSelectedService] = useState<string>("");

  const load = useCallback(async () => {
    if (!collection) return;
    setPending(true);
    try {
      const [memberList, serviceList] = await Promise.all([
        apiFetch<string[]>(`/v0/admin/collections/${collection.id}/services`),
        apiFetch<ServiceDefinition[]>("/v0/services"),
      ]);
      setMembers(memberList ?? []);
      setAvailable(serviceList ?? []);
      setSelectedService("");
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Could not load services.",
      );
    } finally {
      setPending(false);
    }
  }, [collection]);

  useEffect(() => {
    if (open && collection) load();
  }, [open, collection, load]);

  async function addService() {
    if (!collection || !selectedService) return;
    if (members.includes(selectedService)) {
      toast.error("That service is already in the collection.");
      return;
    }
    setPending(true);
    try {
      await apiFetch<null>(`/v0/admin/collections/${collection.id}/services`, {
        method: "POST",
        body: { serviceId: selectedService },
      });
      toast.success("Service added");
      await load();
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Could not add the service.",
      );
    } finally {
      setPending(false);
    }
  }

  async function removeService(serviceId: string) {
    if (!collection) return;
    setPending(true);
    try {
      await apiDelete<null>(
        `/v0/admin/collections/${collection.id}/services/${serviceId}`,
      );
      toast.success("Service removed");
      await load();
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Could not remove the service.",
      );
    } finally {
      setPending(false);
    }
  }

  if (!collection) return null;

  const notYetAdded = available.filter((s) => !members.includes(s.key));

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Manage services in {collection.name}</DialogTitle>
        <DialogDescription>
          Add or remove service definitions ("eggs") from this collection.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-3 p-4">
        {pending ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin size-4"
            />
            Loading…
          </div>
        ) : (
          <>
            <div className="grid gap-2">
              <Label htmlFor="collection-service-select">Add service</Label>
              <div className="flex gap-2">
                <Select
                  value={selectedService}
                  onValueChange={(value) => setSelectedService(value ?? "")}
                  disabled={pending || notYetAdded.length === 0}
                >
                  <SelectTrigger
                    id="collection-service-select"
                    className="flex-1"
                  >
                    <SelectValue placeholder="Choose a service…" />
                  </SelectTrigger>
                  <SelectContent>
                    {notYetAdded.map((service) => (
                      <SelectItem key={service.key} value={service.key}>
                        {service.name}
                        <span className="ml-auto text-xs text-muted-foreground">
                          {service.kind}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <button
                  type="button"
                  onClick={addService}
                  disabled={
                    pending ||
                    notYetAdded.length === 0 ||
                    !selectedService
                  }
                  className="inline-flex items-center gap-2 rounded-md border bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
                >
                  <HugeiconsIcon
                    icon={PlusIcon}
                    className="size-4"
                    data-icon="inline-start"
                  />
                  Add
                </button>
              </div>
              {notYetAdded.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Every available service is already in this collection.
                </p>
              )}
            </div>

            <div className="border-t pt-3">
              <Label>Services in collection</Label>
              <div className="mt-2 space-y-1">
                {members.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No services yet. Add one above.
                  </p>
                ) : (
                  members.map((serviceId) => {
                    const service = available.find((s) => s.key === serviceId);
                    return (
                      <div
                        key={serviceId}
                        className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                      >
                        <span
                          className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs"
                        >
                          {serviceId.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium truncate">
                            {service?.name ?? serviceId}
                          </div>
                          <div className="text-xs text-muted-foreground truncate">
                            {service?.kind ?? ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeService(serviceId)}
                          disabled={pending}
                          aria-label={`Remove ${serviceId}`}
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
                        >
                          <HugeiconsIcon
                            icon={Trash02Icon}
                            className="size-4"
                          />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <DialogFooter>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-md border border-input bg-transparent px-4 py-2 text-sm font-medium ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
        >
          Done
        </button>
      </DialogFooter>
    </DialogContent>
  );
}
