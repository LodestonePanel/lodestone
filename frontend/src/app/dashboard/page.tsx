"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Plus, Server as ServerIcon, SlidersHorizontal } from "lucide-react";

import { CreateServerDialog } from "@/components/create-server-dialog";
import { ServerCard } from "@/components/server-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { getServers } from "@/lib/api";
import type { Server } from "@/lib/types";

export default function Dashboard() {
  const [servers, setServers] = useState<Server[]>([]);
  const [offline, setOffline] = useState(false);
  const [serverDialogOpen, setServerDialogOpen] = useState(false);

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

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          nativeButton={false}
          render={<Link href="/admin" />}
        >
          <SlidersHorizontal data-icon="inline-start" />
          Admin
        </Button>
        <Button onClick={() => setServerDialogOpen(true)}>
          <Plus data-icon="inline-start" />
          Create server
        </Button>
      </div>

      <header className="mt-8">
        <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">
          Servers
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {servers.length === 0
            ? "No servers yet."
            : `${servers.length} Minecraft ${servers.length === 1 ? "server" : "servers"}.`}
        </p>
        {offline && (
          <p className="mt-1 text-xs text-muted-foreground">
            Panel API is offline — start the backend with <code>cargo run</code>
            .
          </p>
        )}
      </header>

      {servers.length > 0 && (
        <Card className="mt-8 gap-0 py-0">
          <ul className="divide-y divide-border/70">
            {servers.map((server) => (
              <li key={server.id}>
                <ServerCard server={server} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {servers.length === 0 && (
        <Empty className="mt-8">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ServerIcon />
            </EmptyMedia>
            <EmptyTitle>No servers yet</EmptyTitle>
            <EmptyDescription>
              Choose a service and create your first Minecraft server.
            </EmptyDescription>
          </EmptyHeader>
          {!offline && (
            <EmptyContent>
              <Button onClick={() => setServerDialogOpen(true)}>
                <Plus data-icon="inline-start" />
                Create server
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}

      <CreateServerDialog
        open={serverDialogOpen}
        onOpenChange={setServerDialogOpen}
        onCreated={() => void refresh()}
      />
    </div>
  );
}
