"use client";

import { Shield01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDeleteDialog } from "@/components/admin/confirm-delete-dialog";
import { RoleDialog } from "@/components/admin/role-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest, causeMessage } from "@/lib/client-api";
import { can, covers } from "@/lib/permissions";
import {
  ADMIN_ROLE_ID,
  type Role,
  type ServerWithState,
  type User,
} from "@/lib/types";

/** Users table with role changes and account deletion. */
export function UsersPanel({
  currentUser,
  users,
  servers,
  roles,
}: {
  currentUser: User;
  users: User[];
  servers: ServerWithState[];
  roles: Role[];
}) {
  const router = useRouter();
  const [roleUser, setRoleUser] = useState<User | null>(null);
  const [deleteUser, setDeleteUser] = useState<User | null>(null);

  const adminCount = users.filter(
    (user) => user.role_id === ADMIN_ROLE_ID,
  ).length;
  const canAssign = can(currentUser, "users.assign_roles");
  const canDelete = can(currentUser, "users.delete");

  if (!can(currentUser, "users.view")) {
    return (
      <p className="rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
        Your role may invite new accounts but not view the user directory.
      </p>
    );
  }
  const ownedServers = new Map<number, number>();
  for (const server of servers) {
    ownedServers.set(
      server.owner.id,
      (ownedServers.get(server.owner.id) ?? 0) + 1,
    );
  }

  async function removeUser(user: User) {
    try {
      await apiRequest(`/v0/admin/users/${user.id}`, {
        method: "DELETE",
        fallbackError: "Could not delete the user.",
      });
    } catch (cause) {
      toast.error(causeMessage(cause, "Could not delete the user."));
      throw cause;
    }
    toast.success(`Deleted ${user.display_name || user.username}`);
    router.refresh();
  }

  return (
    <>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="hidden px-4 py-3 font-medium md:table-cell">
                Email
              </th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="hidden px-4 py-3 font-medium sm:table-cell">
                Servers
              </th>
              <th className="px-4 py-3 text-right font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const isSelf = user.id === currentUser.id;
              const isAdmin = user.role_id === ADMIN_ROLE_ID;
              const isLastAdmin = isAdmin && adminCount <= 1;
              const outranks = !covers(
                currentUser.permissions,
                user.permissions,
              );
              const owned = ownedServers.get(user.id) ?? 0;
              const roleBlocker = isSelf
                ? "You cannot change your own role."
                : outranks
                  ? "This account has permissions you do not hold."
                  : null;
              const deleteBlocker = isSelf
                ? "You cannot delete your own account."
                : outranks
                  ? "This account has permissions you do not hold."
                  : isLastAdmin
                    ? "The last administrator cannot be deleted."
                    : owned > 0
                      ? "Reassign or delete this user's servers first."
                      : null;
              return (
                <tr key={user.id} className="border-b last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 font-medium">
                      {user.display_name || user.username}
                      {isSelf && (
                        <span className="text-xs font-normal text-muted-foreground">
                          (you)
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      @{user.username}
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">
                    {user.email}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={isAdmin ? "default" : "secondary"}>
                      {isAdmin && (
                        <HugeiconsIcon icon={Shield01Icon} className="size-3" />
                      )}
                      {user.role || "no role"}
                    </Badge>
                  </td>
                  <td className="hidden px-4 py-3 tabular-nums text-muted-foreground sm:table-cell">
                    {owned}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {canAssign && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={roleBlocker !== null}
                          title={roleBlocker ?? undefined}
                          onClick={() => setRoleUser(user)}
                        >
                          Change role
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={deleteBlocker !== null}
                          title={deleteBlocker ?? undefined}
                          onClick={() => setDeleteUser(user)}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        Roles decide what each account may do; manage them on the Roles tab.
        Losing a permission signs the account out everywhere; at least one
        account always keeps the admin role.
      </p>

      <RoleDialog
        user={roleUser}
        currentUser={currentUser}
        roles={roles}
        adminCount={adminCount}
        onClose={() => setRoleUser(null)}
      />
      <ConfirmDeleteDialog
        open={deleteUser !== null}
        title={`Delete ${deleteUser?.display_name || deleteUser?.username || "user"}?`}
        description="The account, its sessions, its sub-user access and its entries in server activity logs are removed. Servers it created for other owners are handed to you. This cannot be undone."
        action="Delete user"
        onConfirm={() =>
          deleteUser ? removeUser(deleteUser) : Promise.resolve()
        }
        onClose={() => setDeleteUser(null)}
      />
    </>
  );
}
