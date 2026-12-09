"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";

import { ServerCard } from "@/components/server-card";
import { Button } from "@/components/ui/button";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { getServers } from "@/lib/api";
import { notifyError } from "@/lib/toast";
import type { Server } from "@/lib/types";

export default function Dashboard() {
  const [servers, setServers] = useState<Server[]>([]);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setServers(await getServers());
      setOffline(false);
    } catch {
      setServers([]);
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (offline)
      notifyError("Start the backend with cargo run to load servers.", "Panel API offline");
  }, [offline]);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <Breadcrumb className="mb-7">
        <BreadcrumbList className="gap-1.5 text-[13px] sm:gap-2">
          <BreadcrumbItem>
            <BreadcrumbPage>Dashboard</BreadcrumbPage>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Servers</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-medium tracking-[-0.03em] sm:text-[28px]">Servers</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {servers.length === 0
              ? "No servers yet."
              : `${servers.length} Minecraft ${servers.length === 1 ? "server" : "servers"}.`}
          </p>
        </div>
        <Button nativeButton={false} render={<Link href="/dashboard/servers/new" />}>
          <Plus data-icon="inline-start" />
          Create server
        </Button>
      </div>

      <div className="pt-6">
        {servers.length > 0 ? (
          <ul className="divide-y divide-border">
            {servers.map((server) => (
              <li key={server.id}>
                <ServerCard server={server} />
              </li>
            ))}
          </ul>
        ) : (
          !offline && (
            <div className="border-y py-16 text-center">
              <p className="text-sm font-medium">No servers yet</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                Choose a service and create your first Minecraft server.
              </p>
              <Button
                className="mt-5"
                nativeButton={false}
                render={<Link href="/dashboard/servers/new" />}
              >
                <Plus data-icon="inline-start" />
                Create server
              </Button>
            </div>
          )
        )}
      </div>
    </div>
  );
}
