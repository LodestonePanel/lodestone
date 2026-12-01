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
import { covers } from "@/lib/permissions";
import { ADMIN_ROLE_ID, type Role, type User } from "@/lib/types";

/** Move one account to another role. `user === null` keeps it closed. */
export function RoleDialog({
  user,
  currentUser,
  roles,
  adminCount,
  onClose,
}: {
  user: User | null;
  currentUser: User;
  roles: Role[];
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
            roles={roles}
            adminCount={adminCount}
            onDone={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A role the caller may hand out: they hold all of its permissions. */
export function assignableRoles(currentUser: User, roles: Role[]) {
  return roles.filter((role) =>
    covers(currentUser.permissions, role.permissions),
  );
}

function RoleForm({
  user,
  currentUser,
  roles,
  adminCount,
  onDone,
}: {
  user: User;
  currentUser: User;
  roles: Role[];
  adminCount: number;
  onDone: () => void;
}) {
  const router = useRouter();
  const [roleId, setRoleId] = useState(String(user.role_id));
  const [pending, setPending] = useState(false);

  const assignable = assignableRoles(currentUser, roles);
  const items = assignable.map((role) => ({
    value: String(role.id),
    label: role.name,
    description: role.description,
  }));
  const selected = roles.find((role) => String(role.id) === roleId);
  const isSelf = user.id === currentUser.id;
  const isLastAdmin = user.role_id === ADMIN_ROLE_ID && adminCount <= 1;
  const outranks = !covers(currentUser.permissions, user.permissions);
  const locked = isSelf || isLastAdmin || outranks;
  const losesPermissions =
    selected !== undefined && !covers(selected.permissions, user.permissions);
  const name = user.display_name || user.username;

  async function save() {
    if (!selected || selected.id === user.role_id) {
      onDone();
      return;
    }
    setPending(true);
    try {
      await apiRequest<User>(`/v0/admin/users/${user.id}/role`, {
        method: "PATCH",
        body: { roleId: selected.id },
        fallbackError: "Could not change the role.",
      });
      toast.success(`${name} now has the ${selected.name} role`);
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
          Choose the panel-wide role for {name} (@{user.username}). Currently:{" "}
          {user.role || "none"}.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor="role-dialog-role">Role</Label>
        <Select
          items={items}
          value={roleId}
          disabled={pending || locked}
          onValueChange={(value) => {
            if (typeof value === "string") setRoleId(value);
          }}
        >
          <SelectTrigger id="role-dialog-role" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                <span className="flex flex-col">
                  <span>{option.label}</span>
                  {option.description && (
                    <span className="text-xs text-muted-foreground">
                      {option.description}
                    </span>
                  )}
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
            This is the only administrator. Give someone else the admin role
            first.
          </p>
        ) : outranks ? (
          <p className="text-xs text-muted-foreground">
            {name} has permissions you do not hold, so you cannot change their
            role.
          </p>
        ) : assignable.length < roles.length ? (
          <p className="text-xs text-muted-foreground">
            Roles with permissions you do not hold are not listed.
          </p>
        ) : null}
      </div>

      {!locked && losesPermissions && selected?.id !== user.role_id && (
        <p
          role="alert"
          className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {name} loses permissions and is signed out of every session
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
