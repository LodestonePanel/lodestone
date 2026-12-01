"use client";

import { LoaderCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api";
import type { Collection } from "@/lib/types";

type CollectionDialogProps = {
  open: boolean;
  collection?: Collection;
  onSave: () => void;
  onOpenChange: (open: boolean) => void;
};

export function CollectionDialog({
  open,
  collection,
  onSave,
  onOpenChange,
}: CollectionDialogProps) {
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(collection?.name ?? "");
  const [description, setDescription] = useState(collection?.description ?? "");

  function handleOpenChange(nextOpen: boolean) {
    onOpenChange(nextOpen);
    if (nextOpen) {
      setName(collection?.name ?? "");
      setDescription(collection?.description ?? "");
    }
  }

  async function handleSubmit() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("Give the collection a name.");
      return;
    }
    if (trimmedName.length > 100) {
      toast.error("The collection name is too long.");
      return;
    }
    if (description.length > 500) {
      toast.error("The description is too long.");
      return;
    }

    setPending(true);
    try {
      if (collection) {
        await apiFetch<null>(`/v0/admin/collections/${collection.id}`, {
          method: "PATCH",
          body: { name: trimmedName, description },
        });
      } else {
        await apiFetch<null>("/v0/admin/collections", {
          method: "POST",
          body: { name: trimmedName, description },
        });
      }
      toast.success(collection ? "Collection updated" : "Collection created");
      onSave();
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : collection
            ? "Could not update the collection."
            : "Could not create the collection.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>
          {collection ? "Edit collection" : "Create collection"}
        </DialogTitle>
        <DialogDescription>
          Group service definitions together so they are offered at server
          creation time.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={(event) => event.preventDefault()} className="grid gap-3 p-4">
        <div className="grid gap-2">
          <Label htmlFor="collection-dialog-name">Name</Label>
          <Input
            id="collection-dialog-name"
            required
            maxLength={100}
            disabled={pending}
            placeholder="e.g. Minecraft templates"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="collection-dialog-description">Description</Label>
          <Textarea
            id="collection-dialog-description"
            disabled={pending}
            placeholder="What kinds of services belong here?"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="h-24"
          />
        </div>

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="ml-auto inline-flex items-center gap-2 rounded-md border border-input bg-transparent px-4 py-2 text-sm font-medium ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={pending}
            className="inline-flex items-center gap-2 rounded-md border bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
          >
            {pending && (
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="animate-spin"
                data-icon="inline-start"
              />
            )}
            {collection ? "Save changes" : "Create collection"}
          </button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
