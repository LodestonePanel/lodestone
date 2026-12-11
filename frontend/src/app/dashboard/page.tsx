"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LayoutGrid, List, Plus } from "lucide-react";

import { ServerCard } from "@/components/server-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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

type ServerView = "card" | "list";
const VIEW_STORAGE_KEY = "lodestone:server-view";

export default function Dashboard() {
  const [servers, setServers] = useState<Server[]>([]);
  const [offline, setOffline] = useState(false);
  const [view, setView] = useState<ServerView>("card");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
      if (saved === "card" || saved === "list") setView(saved);
    } catch {
      // Storage can be disabled; the toggle still works for this session.
    }
  }, []);

  function changeView(next: ServerView) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures.
    }
  }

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
        <div className="flex items-center gap-2">
          <ToggleGroup
            variant="outline"
            size="sm"
            spacing={0}
            value={[view]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "card" || next === "list") changeView(next);
            }}
            aria-label="Server layout"
          >
            <ToggleGroupItem value="list" aria-label="List view">
              <List />
            </ToggleGroupItem>
            <ToggleGroupItem value="card" aria-label="Card view">
              <LayoutGrid />
            </ToggleGroupItem>
          </ToggleGroup>
          <Button nativeButton={false} render={<Link href="/dashboard/servers/new" />}>
            <Plus data-icon="inline-start" />
            Create server
          </Button>
        </div>
      </div>

      <div className="pt-6">
        {servers.length > 0 ? (
          <ul className={view === "card" ? "grid gap-4 sm:grid-cols-2" : "divide-y divide-border"}>
            {servers.map((server) => (
              <li key={server.id}>
                <ServerCard server={server} variant={view} />
              </li>
            ))}
          </ul>
        ) : (
          !offline && (
            <Card className="px-4 py-16 text-center sm:px-6">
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
            </Card>
          )
        )}
      </div>
    </div>
  );
}
