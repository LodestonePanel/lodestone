"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Boxes,
  Loader2,
  Pencil,
  Plus,
  Server as ServerIcon,
  Trash2,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { deleteService, getServices } from "@/lib/api";
import type { Service } from "@/lib/types";

export default function AdminPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [offline, setOffline] = useState(false);
  const [deleting, setDeleting] = useState<Service | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setServices(await getServices());
      setOffline(false);
    } catch {
      setServices([]);
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      await deleteService(deleting.key);
      setDeleting(null);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the service.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" nativeButton={false} render={<Link href="/dashboard" />}>
          <ArrowLeft data-icon="inline-start" />
          Dashboard
        </Button>
      </div>

      <Tabs defaultValue="services" className="mt-8">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="services">Services</TabsTrigger>
          <TabsTrigger value="nodes">
            <ServerIcon className="mr-1.5 h-4 w-4" />
            Nodes
          </TabsTrigger>
        </TabsList>

        <TabsContent value="services">
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <header>
              <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">
                Services
              </h1>
              <p className="mt-3 text-sm text-muted-foreground">
                Templates offered when creating a Minecraft server.
              </p>
              {offline && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Panel API is offline — start the backend with <code>cargo run</code>.
                </p>
              )}
            </header>
            <Button nativeButton={false} render={<Link href="/admin/services/new" />}>
              <Plus data-icon="inline-start" />
              New service
            </Button>
          </div>

          {error && (
            <p
              className="mt-6 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              role="alert"
            >
              {error}
            </p>
          )}

          {services.length > 0 ? (
            <Card className="mt-8 gap-0 py-0">
              <ul className="divide-y divide-border/70">
                {services.map((service) => (
                  <li
                    key={service.key}
                    className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground ring-1 ring-foreground/5">
                      <Boxes className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-medium">{service.name}</h2>
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          {service.software ? service.software : "docker"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {service.description || "No description"}
                      </p>
                      <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                        {service.image} · {service.containerPort} · {service.memoryMb} MB ·{" "}
                        {service.cpuCores} CPU
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        nativeButton={false}
                        render={<Link href={`/admin/services/${service.key}`} />}
                        aria-label={`Edit ${service.name}`}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDeleting(service)}
                        aria-label={`Delete ${service.name}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            !offline && (
              <Empty className="mt-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Boxes />
                  </EmptyMedia>
                  <EmptyTitle>No services yet</EmptyTitle>
                  <EmptyDescription>
                    Add a Minecraft platform or a Docker image to offer it when creating servers.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button nativeButton={false} render={<Link href="/admin/services/new" />}>
                    <Plus data-icon="inline-start" />
                    New service
                  </Button>
                </EmptyContent>
              </Empty>
            )
          )}
        </TabsContent>

        <TabsContent value="nodes">
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <header>
              <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">Nodes</h1>
              <p className="mt-3 text-sm text-muted-foreground">
                Registered daemons. Authentication keys are stored privately and never shown here.
              </p>
            </header>
            <Button nativeButton={false} render={<Link href="/admin/nodes" />}>
              <Plus data-icon="inline-start" />
              Add node
            </Button>
          </div>

          <p className="mt-8 text-center text-muted-foreground">
            Node management is available on the dedicated Nodes page.
          </p>
        </TabsContent>
      </Tabs>

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The TOML file is removed. Servers already using this service keep running.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete} disabled={busy}>
              {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
