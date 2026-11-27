import { ArrowLeftIcon, CalendarIcon, PlugIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { ServerAddress } from "@/components/server-address";
import { ServerAvatar } from "@/components/server-avatar";
import { ServerStatusBadge } from "@/components/server-status-badge";
import { ServerTabs } from "@/components/server-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import type { ServerResponse } from "@/lib/types";

type Params = LayoutProps<"/dashboard/servers/[id]">["params"];

export default function ServerLayout({
  children,
  params,
}: LayoutProps<"/dashboard/servers/[id]">) {
  return (
    <div>
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeftIcon className="size-4" />
        All servers
      </Link>
      <Suspense fallback={<HeaderSkeleton />}>
        <ServerHeader params={params} />
      </Suspense>
      <div className="mt-6">{children}</div>
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border bg-card">
      <div className="space-y-3 p-4 sm:p-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
    </div>
  );
}

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof UserIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="flex items-center gap-1.5 text-muted-foreground">
        <Icon className="size-4" />
        <span className="sr-only sm:not-sr-only">{label}</span>
      </dt>
      <dd className="min-w-0 font-medium">{children}</dd>
    </div>
  );
}

async function ServerHeader({ params }: { params: Params }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    notFound();
  }
  const data = await apiGet<ServerResponse>(`/v1/servers/${id}`);
  if (!data) {
    notFound();
  }
  const { server, container_state } = data;
  const created = new Date(server.created_at * 1000).toLocaleDateString("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  });

  return (
    <section className="mt-4 overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="px-4 pt-4 sm:px-6 sm:pt-6">
        <div className="flex items-center gap-3">
          <ServerAvatar name={server.name} size="lg" />
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight sm:text-2xl">
              {server.name}
            </h1>
            <ServerStatusBadge
              status={server.status}
              containerState={container_state}
            />
          </div>
        </div>
        {server.description && (
          <p className="mt-3 max-w-prose text-sm text-muted-foreground">
            {server.description}
          </p>
        )}
        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 pb-2 text-sm">
          <Fact icon={PlugIcon} label="Address">
            <ServerAddress port={server.port} />
          </Fact>
          <Fact icon={UserIcon} label="Owner">
            {server.owner.username}
          </Fact>
          <Fact icon={CalendarIcon} label="Created">
            {created}
          </Fact>
        </dl>
      </div>
      <div className="border-t">
        <ServerTabs serverId={server.id} />
      </div>
    </section>
  );
}
