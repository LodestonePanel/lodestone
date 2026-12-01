"use client";

import { LoaderCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiRequest, causeMessage } from "@/lib/client-api";
import type { User } from "@/lib/types";

type Role = "user" | "admin";

const roleOptions: Array<{ value: Role; label: string; description: string }> =
  [
    {
      value: "user",
      label: "User",
      description: "Uses the servers they own or were added to.",
    },
    {
      value: "admin",
      label: "Admin",
      description:
        "Manages users, collections, services and every server on the panel.",
    },
  ];

/** Promote or demote one account. `user === null` keeps the dialog closed. */
export function RoleDialog({
  user,
  currentUser,
  adminCount,
  onClose,
}: {
  user: User | null;
  currentUser: User;
  adminCount: number;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={user !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        {user && (
          <RoleForm
            key={user.id}
            user={user}
            currentUser={currentUser}
            adminCount={adminCount}
            onDone={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RoleForm({
  user,
  currentUser,
  adminCount,
  onDone,
}: {
  user: User;
  currentUser: User;
  adminCount: number;
  onDone: () => void;
}) {
  const router = useRouter();
  const currentRole: Role = user.role === "admin" ? "admin" : "user";
  const [role, setRole] = useState<Role>(currentRole);
  const [pending, setPending] = useState(false);

  const isSelf = user.id === currentUser.id;
  const isLastAdmin = currentRole === "admin" && adminCount <= 1;
  const locked = isSelf || isLastAdmin;
  const demoting = currentRole === "admin" && role === "user";
  const name = user.display_name || user.username;

  async function save() {
    if (role === currentRole) {
      onDone();
      return;
    }
    setPending(true);
    try {
      await apiRequest<User>(`/v0/admin/users/${user.id}/role`, {
        method: "PATCH",
        body: { role },
        fallbackError: "Could not change the role.",
      });
      toast.success(
        role === "admin" ? `${name} is now an admin` : `${name} is now a user`,
      );
      onDone();
      router.refresh();
    } catch (cause) {
      toast.error(causeMessage(cause, "Could not change the role."));
      setPending(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <DialogHeader>
        <DialogTitle>Change role</DialogTitle>
        <DialogDescription>
          Set the panel-wide role for {name} (@{user.username}).
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor="role-dialog-role">Role</Label>
        <Select
          items={roleOptions}
          value={role}
          disabled={pending || locked}
          onValueChange={(value) => {
            if (value === "user" || value === "admin") setRole(value);
          }}
        >
          <SelectTrigger id="role-dialog-role" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {roleOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                <span className="flex flex-col">
                  <span>{option.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isSelf ? (
          <p className="text-xs text-muted-foreground">
            You cannot change your own role.
          </p>
        ) : isLastAdmin ? (
          <p className="text-xs text-muted-foreground">
            This is the only administrator. Promote someone else first.
          </p>
        ) : null}
      </div>

      {demoting && (
        <p
          role="alert"
          className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {name} loses admin access and is signed out of every session
          immediately.
        </p>
      )}

      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={pending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={pending || locked}>
          {pending && (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          )}
          Save role
        </Button>
      </DialogFooter>
    </form>
  );
}
