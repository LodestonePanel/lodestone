"use client";

import { LoaderCircleIcon, Shield01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { toast } from "sonner";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api";
import type { User } from "@/lib/types";

type Role = "user" | "admin";

type RoleDialogProps = {
  open: boolean;
  user?: User;
  currentUser: User;
  adminCount: number;
  onClose: () => void;
  onOpenChange: (open: boolean) => void;
};

const roleOptions: Array<{ value: Role; label: string }> = [
  { value: "user", label: "User" },
  { value: "admin", label: "Admin" },
];

export function RoleDialog({
  open,
  user,
  currentUser,
  adminCount,
  onClose,
  onOpenChange,
}: RoleDialogProps) {
  const [pending, setPending] = useState(false);
  const [role, setRole] = useState<Role>(user?.role === "admin" ? "admin" : "user");

  if (!user) return null;

  const cannotEditSelf = user.id === currentUser.id;
  const isLastAdmin = user.role === "admin" && adminCount <= 1;

  function handleOpenChange(nextOpen: boolean) {
    onOpenChange(nextOpen);
    if (nextOpen) {
      setRole(user.role === "admin" ? "admin" : "user");
    }
  }

  async function handleSubmit() {
    if (!role) return;
    setPending(true);
    try {
      const response = await apiFetch<User>(`/v0/admin/users/${user.id}/role`, {
        method: "PATCH",
        body: { role },
      });
      if (response === null) {
        toast.error("Could not change the role. Try again.");
        return;
      }
      toast.success("Role updated");
      onClose();
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Could not change the role.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>Change role</DialogTitle>
        <DialogDescription>
          Set the global role for <b>{user.display_name || user.username}</b>
          (@{user.username}).
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-3 p-4">
        <div className="grid gap-2">
          <Label htmlFor="role-dialog-role">New role</Label>
          <Select
            value={role}
            onValueChange={(value) => {
              if (value === "user" || value === "admin") setRole(value);
            }}
            disabled={pending || cannotEditSelf || isLastAdmin}
          >
            <SelectTrigger id="role-dialog-role" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roleOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {cannotEditSelf && (
            <p className="text-xs text-muted-foreground">
              You cannot change your own role.
            </p>
          )}
          {isLastAdmin && (
            <p className="text-xs text-muted-foreground">
              At least one administrator must remain.
            </p>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          Demoting an administrator signs them out of every session immediately.
        </p>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-transparent px-4 py-2 text-sm font-medium ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={pending || cannotEditSelf || isLastAdmin}
            className="inline-flex items-center gap-2 rounded-md border bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
          >
            {pending && (
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="animate-spin"
                data-icon="inline-start"
              />
            )}
            Save role
          </button>
        </div>
      </div>
    </DialogContent>
  );
}
