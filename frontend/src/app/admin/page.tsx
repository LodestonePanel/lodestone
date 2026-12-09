"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";

import { AdminNav, AdminShell } from "@/components/admin-shell";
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
import { deleteService, getServices } from "@/lib/api";
import type { Service } from "@/lib/types";

function ErrorLine({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive"
      role="alert"
    >
      {children}
    </p>
  );
}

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
    <AdminShell
      crumbs={[{ label: "Services" }]}
      title="Services"
      description="Templates offered when creating a Minecraft server. Changes are saved as TOML files."
      actions={
        <Button nativeButton={false} render={<Link href="/admin/services/new" />}>
          <Plus data-icon="inline-start" />
          New service
        </Button>
      }
    >
      <AdminNav current="services" />

      {offline && <ErrorLine>Panel API is offline. Start the backend with cargo run.</ErrorLine>}
      {error && <ErrorLine>{error}</ErrorLine>}

      {services.length > 0 ? (
        <ul className="divide-y divide-border">
          {services.map((service) => (
            <li key={service.key} className="group flex flex-wrap items-center gap-4 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium">{service.name}</span>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {service.software || "docker"}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted-foreground">{service.key}</span>
                </div>
                <p className="mt-1 truncate text-sm text-muted-foreground">
                  {service.description || "No description"}
                </p>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                  {service.image} · {service.containerPort} · {service.memoryMb} MB ·{" "}
                  {service.cpuCores} CPU
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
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
      ) : (
        !offline && (
          <div className="border-y py-16 text-center">
            <p className="text-sm font-medium">No services yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Add a Minecraft platform or Docker image to offer it when creating servers.
            </p>
            <Button
              className="mt-5"
              nativeButton={false}
              render={<Link href="/admin/services/new" />}
            >
              <Plus data-icon="inline-start" />
              New service
            </Button>
          </div>
        )
      )}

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
    </AdminShell>
  );
}
