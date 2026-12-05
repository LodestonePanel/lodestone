import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminDashboard } from "@/components/admin-dashboard";
import { PanelShell } from "@/components/panel-shell";
import { InlineError, PageSkeleton } from "@/components/state-views";
import { apiGet } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { can, canAny, canOpenAdmin } from "@/lib/permissions";
import type {
  CollectionsResponse,
  NodesResponse,
  RolesResponse,
  ServersResponse,
  ServicesResponse,
  User,
  UsersResponse,
} from "@/lib/types";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <PanelShell>
      <Suspense fallback={<AdminSkeleton />}>
        <Admin />
      </Suspense>
    </PanelShell>
  );
}

function AdminSkeleton() {
  return <PageSkeleton rows={3} />;
}

async function Admin() {
  const user = await getCurrentUser();
  if (!user || !canOpenAdmin(user)) redirect("/dashboard");

  // Only load what the account's role may see; the API enforces the same.
  const loadsTemplates = canAny(user, [
    "collections.manage",
    "services.manage",
  ]);
  const loadsRoles = canAny(user, [
    "roles.manage",
    "users.view",
    "users.invite",
  ]);
  const [
    userData,
    serverData,
    collectionData,
    serviceData,
    roleData,
    nodeData,
  ] = await Promise.all([
    can(user, "users.view")
      ? apiGet<UsersResponse>("/v0/users")
      : Promise.resolve(EMPTY_USERS),
    can(user, "servers.view_all")
      ? apiGet<ServersResponse>("/v0/servers")
      : Promise.resolve(EMPTY_SERVERS),
    loadsTemplates
      ? apiGet<CollectionsResponse>("/v0/admin/collections")
      : Promise.resolve(EMPTY_COLLECTIONS),
    loadsTemplates
      ? apiGet<ServicesResponse>("/v0/admin/services")
      : Promise.resolve(EMPTY_SERVICES),
    loadsRoles
      ? apiGet<RolesResponse>("/v0/admin/roles")
      : Promise.resolve(EMPTY_ROLES),
    can(user, "nodes.manage")
      ? apiGet<NodesResponse>("/v0/admin/nodes")
      : Promise.resolve(EMPTY_NODES),
  ]);
  // Accounts with `users.view` receive full user records.
  const users = (userData?.users ?? []) as User[];
  const servers = serverData?.servers ?? [];
  const collections = collectionData?.collections ?? [];

  return (
    <div>
      {(!userData ||
        !serverData ||
        !collectionData ||
        !serviceData ||
        !roleData ||
        !nodeData) && (
        <InlineError
          className="mb-6"
          message="Couldn't load all admin data. Refresh the page to try again."
        />
      )}
      <AdminDashboard
        currentUser={user}
        users={users}
        servers={servers}
        collections={collections}
        services={serviceData?.services ?? []}
        roles={roleData?.roles ?? []}
        permissionCatalogue={roleData?.permissions ?? []}
        nodes={nodeData ?? EMPTY_NODES}
      />
    </div>
  );
}

const EMPTY_USERS: UsersResponse = { users: [] };
const EMPTY_SERVERS: ServersResponse = { servers: [] };
const EMPTY_COLLECTIONS: CollectionsResponse = { collections: [] };
const EMPTY_SERVICES: ServicesResponse = { services: [], invalid: [] };
const EMPTY_ROLES: RolesResponse = { roles: [], permissions: [] };
const EMPTY_NODES: NodesResponse = { nodes: [], defaultNodeId: null };
