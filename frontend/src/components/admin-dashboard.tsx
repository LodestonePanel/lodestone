"use client";

import {
  ChevronRightIcon,
  PlusIcon,
  ServerIcon,
  Shield01Icon,
  TrashIcon,
  UsersIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import { CreateUserDialog } from "@/components/admin/create-user-dialog";
import { CollectionServicesDialog } from "@/components/admin/collection-services-dialog";
import { CollectionDialog } from "@/components/admin/collection-dialog";
import { RoleDialog } from "@/components/admin/role-dialog";
import { ServerAvatar } from "@/components/server-avatar";
import { ServerStatusBadge } from "@/components/server-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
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
import { softwareLabel } from "@/lib/software";
import type {
  Collection,
  ServerWithState,
  User,
} from "@/lib/types";
import { cn } from "@/lib/utils";

type Tab = "users" | "servers" | "collections";

export function AdminDashboard({
  users,
  servers,
  collections,
}: {
  currentUser: User;
  users: User[];
  servers: ServerWithState[];
  collections: Collection[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: Tab =
    tabParam === "servers" || tabParam === "collections"
      ? tabParam
      : "users";

  const [openRoleDialog, setOpenRoleDialog] = useState<User | null>(null);
  const [deleteUserId, setDeleteUserId] = useState<number | null>(null);
  const [openCollectionDialog, setOpenCollectionDialog] = useState<
    Collection | null
  >(null);
  const [manageCollection, setManageCollection] = useState<Collection | null>(
    null,
  );
  const [deleteCollectionId, setDeleteCollectionId] = useState<number | null>(
    null,
  );

  function selectTab(next: Tab) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const tabs: Array<{
    value: Tab;
    label: string;
    icon: IconSvgElement;
    count: number;
  }> = [
    { value: "users", label: "Users", icon: UsersIcon, count: users.length },
    {
      value: "servers",
      label: "Servers",
      icon: ServerIcon,
      count: servers.length,
    },
    {
      value: "collections",
      label: "Collections",
      icon: ChevronRightIcon,
      count: collections.length,
    },
  ];

  const adminCount = users.filter((u) => u.role === "admin").length;

  async function handleDeleteUser(userId: number) {
    const response = await apiDelete<null>(`/v0/admin/users/${userId}`);
    if (response === null) {
      toast.error("Could not delete that user. Try again.");
      return;
    }
    setDeleteUserId(null);
    toast.success("User deleted");
    router.refresh();
  }

  async function handleDeleteCollection(collectionId: number) {
    const response = await apiDelete<null>(
      `/v0/admin/collections/${collectionId}`,
    );
    if (response === null) {
      toast.error("Could not delete that collection. Try again.");
      return;
    }
    setDeleteCollectionId(null);
    toast.success("Collection deleted");
    router.refresh();
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <HugeiconsIcon
              icon={Shield01Icon}
              className="size-6 text-[var(--granite-clay)]"
            />
            <h1 className="text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">
              Admin
            </h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage users and every service on this panel.
          </p>
        </div>
        {tab === "users" ? (
          <CreateUserDialog />
        ) : tab === "collections" ? (
          <Button type="button" onClick={() => setOpenCollectionDialog(null)}>
            <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
            Create collection
          </Button>
        ) : (
          <Link
            href="/create"
            className="inline-flex items-center gap-2 rounded-md border bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
          >
            <HugeiconsIcon icon={PlusIcon} className="size-4" data-icon="inline-start" />
            Create server
          </Link>
        )}
      </div>

      <div
        className="mt-8 flex gap-1 border-b"
        role="tablist"
        aria-label="Admin sections"
      >
        {tabs.map(({ value, label, icon: Icon, count }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => selectTab(value)}
            className={cn(
              "relative inline-flex h-11 items-center gap-2 px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              tab === value
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <HugeiconsIcon icon={Icon} className="size-4" />
            {label}
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
              {count}
            </span>
            {tab === value && (
              <span
                aria-hidden
                className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[var(--granite-clay)]"
              />
            )}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="mt-6">
        {tab === "users" ? (
          <UsersPanel
            users={users}
            currentUser={currentUser}
            adminCount={adminCount}
            openRoleDialog={openRoleDialog !== null}
            editingUser={openRoleDialog}
            onCloseRoleDialog={() => setOpenRoleDialog(null)}
            onSelectUser={setOpenRoleDialog}
            deleteUserId={deleteUserId}
            setDeleteUserId={setDeleteUserId}
            handleDeleteUser={handleDeleteUser}
          />
        ) : tab === "collections" ? (
          <CollectionsPanel
            collections={collections}
            openCollectionDialog={openCollectionDialog !== null}
            editingCollection={openCollectionDialog}
            onCloseCollectionDialog={() => setOpenCollectionDialog(null)}
            onSelectCollection={setOpenCollectionDialog}
            manageCollection={manageCollection !== null}
            editingCollectionForServices={manageCollection}
            onCloseManageCollection={() => setManageCollection(null)}
            onSelectManageCollection={setManageCollection}
            deleteCollectionId={deleteCollectionId}
            setDeleteCollectionId={setDeleteCollectionId}
            handleDeleteCollection={handleDeleteCollection}
          />
        ) : servers.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
            <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
              <HugeiconsIcon icon={ServerIcon} className="size-5" />
            </span>
            <h2 className="mt-4 font-medium">No servers yet</h2>
            <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
              Create a server to get started. Only administrators can do this.
            </p>
            <Link href="/create" className="mt-5 inline-flex items-center gap-2 rounded-md border bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50">
              <HugeiconsIcon icon={PlusIcon} className="size-4" data-icon="inline-start" />
              Create server
            </Link>
          </div>
        ) : (
          <ul className="grid gap-2">
            {servers.map((server) => (
              <li key={server.id}>
                <Link
                  href={
                    server.kind === "blank"
                      ? `/dashboard/servers/${server.id}/settings`
                      : `/dashboard/servers/${server.id}`
                  }
                  className="group flex items-center gap-3 rounded-xl border bg-card px-3 py-3 outline-none transition-colors hover:border-foreground/20 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4"
                >
                  <ServerAvatar
                    name={server.name}
                    icon={server.icon}
                    src={
                      server.avatar_key
                        ? `/v0/avatars/servers/${server.id}`
                        : undefined
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">
                        {server.name}
                      </span>
                      <ServerStatusBadge
                        status={server.status}
                        containerState={server.container_state}
                        installing={server.installing}
                      />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {server.description || "No description"}
                    </p>
                  </div>
                  <div className="hidden shrink-0 text-right text-xs text-muted-foreground sm:block">
                    <div className="font-medium text-foreground">
                      {server.kind === "blank"
                        ? "Project"
                        : server.kind === "docker"
                          ? (server.image ?? "Docker")
                          : softwareLabel(server.software)}
                    </div>
                    <div>@{server.owner.username}</div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <RoleDialog
        open={openRoleDialog !== null}
        user={openRoleDialog ?? undefined}
        currentUser={currentUser}
        adminCount={adminCount}
        onClose={() => setOpenRoleDialog(null)}
        onOpenChange={(open) => setOpenRoleDialog(open ? openRoleDialog : null)}
      />
      <CollectionDialog
        open={openCollectionDialog !== null}
        collection={openCollectionDialog ?? undefined}
        onSave={() => router.refresh()}
        onOpenChange={(open) =>
          setOpenCollectionDialog(open ? openCollectionDialog : null)
        }
      />
      <CollectionServicesDialog
        open={manageCollection !== null}
        collection={manageCollection ?? undefined}
        onClose={() => setManageCollection(null)}
        onOpenChange={(open) => setManageCollection(open ? manageCollection : null)}
      />

      {deleteUserId !== null && (
        <Dialog open onOpenChange={(open) => setDeleteUserId(open ? null : null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Delete user?</DialogTitle>
              <DialogDescription>
                This cannot be undone. Any servers the user owns will need to be
                reassigned first.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteUserId(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => handleDeleteUser(deleteUserId)}>
                Delete user
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {deleteCollectionId !== null && (
        <Dialog open onOpenChange={(open) => setDeleteCollectionId(open ? null : null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Delete collection?</DialogTitle>
              <DialogDescription>
                The collection will be removed. Service definitions on disk are
                not affected.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteCollectionId(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => handleDeleteCollection(deleteCollectionId)}>
                Delete collection
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function UsersPanel({
  users,
  currentUser,
  adminCount,
  openRoleDialog,
  editingUser,
  onCloseRoleDialog,
  onSelectUser,
  deleteUserId,
  setDeleteUserId,
  handleDeleteUser,
}: {
  users: User[];
  currentUser: User;
  adminCount: number;
  openRoleDialog: boolean;
  editingUser: User | null;
  onCloseRoleDialog: () => void;
  onSelectUser: (user: User | null) => void;
  deleteUserId: number | null;
  setDeleteUserId: (id: number | null) => void;
  handleDeleteUser: (id: number) => Promise<void>;
}) {
  return (
    <div className="overflow-hidden rounded-xl border">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-medium">User</th>
            <th className="px-4 py-3 font-medium">Email</th>
            <th className="px-4 py-3 font-medium">Role</th>
            <th className="px-4 py-3 font-medium text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className="border-b last:border-0">
              <td className="px-4 py-3">
                <div className="font-medium">{u.display_name || u.username}</div>
                <div className="text-xs text-muted-foreground">@{u.username}</div>
              </td>
              <td className="px-4 py-3 text-muted-foreground">{u.email}</td>
              <td className="px-4 py-3">
                <Badge
                  variant={u.role === "admin" ? "default" : "secondary"}
                >
                  {u.role === "admin" && (
                    <HugeiconsIcon
                      icon={Shield01Icon}
                      className="size-3"
                    />
                  )}
                  {u.role}
                </Badge>
              </td>
              <td className="px-4 py-3 text-right">
                <div className="flex items-center gap-2 justify-end">
                  {u.id !== currentUser.id && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onSelectUser(u)}
                    >
                      Change role
                    </Button>
                  )}
                  {u.id !== currentUser.id && adminCount > 1 && (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => setDeleteUserId(u.id)}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CollectionsPanel({
  collections,
  openCollectionDialog,
  editingCollection,
  onCloseCollectionDialog,
  onSelectCollection,
  manageCollection,
  editingCollectionForServices,
  onCloseManageCollection,
  onSelectManageCollection,
  deleteCollectionId,
  setDeleteCollectionId,
  handleDeleteCollection,
}: {
  collections: Collection[];
  openCollectionDialog: boolean;
  editingCollection: Collection | null;
  onCloseCollectionDialog: () => void;
  onSelectCollection: (collection: Collection | null) => void;
  manageCollection: boolean;
  editingCollectionForServices: Collection | null;
  onCloseManageCollection: () => void;
  onSelectManageCollection: (collection: Collection | null) => void;
  deleteCollectionId: number | null;
  setDeleteCollectionId: (id: number | null) => void;
  handleDeleteCollection: (id: number) => Promise<void>;
}) {
  if (collections.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
        <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
          <HugeiconsIcon icon={ChevronRightIcon} className="size-5" />
        </span>
        <h2 className="mt-4 font-medium">No collections yet</h2>
        <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
          Collections group service definitions together. Create one to start
          organising templates.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-medium">Collection</th>
            <th className="px-4 py-3 font-medium">Description</th>
            <th className="px-4 py-3 font-medium">Services</th>
            <th className="px-4 py-3 font-medium text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {collections.map((c) => (
            <tr key={c.id} className="border-b last:border-0">
              <td className="px-4 py-3">
                <div className="font-medium">{c.name}</div>
              </td>
              <td className="px-4 py-3 text-muted-foreground truncate max-w-xs">
                {c.description || "No description"}
              </td>
              <td className="px-4 py-3">
                <Badge variant="outline">{c.serviceCount}</Badge>
              </td>
              <td className="px-4 py-3 text-right">
                <div className="flex items-center gap-2 justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onSelectManageCollection(c)}
                  >
                    Manage services
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onSelectCollection(c)}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => setDeleteCollectionId(c.id)}
                  >
                    Delete
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
