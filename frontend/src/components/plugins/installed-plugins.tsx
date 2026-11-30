"use client";

import {
  LoaderCircleIcon,
  PuzzleIcon,
  RefreshIcon,
  TrashIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { PluginIcon } from "@/components/plugins/plugin-icon";
import type {
  ManagedPlugin,
  PluginsResponse,
} from "@/components/plugins/types";
import { formatDownloads, sourceLabel } from "@/components/plugins/utils";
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
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/files";

/** Plugins currently on disk, both tracked and untracked. */
export function InstalledPlugins({ serverId }: { serverId: number }) {
  const [plugins, setPlugins] = useState<ManagedPlugin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [confirmFile, setConfirmFile] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/v0/servers/${serverId}/plugins`);
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not load plugins."),
        );
      }
      const data = (await response.json()) as PluginsResponse;
      setPlugins(data.plugins);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load plugins.",
      );
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  // TabsContent mounts this component when the tab is opened, so this fetch
  // doubles as the "load on tab open" behaviour.
  useEffect(() => {
    void load();
  }, [load]);

  async function uninstall(plugin: ManagedPlugin) {
    setBusyFile(plugin.file);
    try {
      const response = await fetch(
        `/v0/servers/${serverId}/plugins/${encodeURIComponent(plugin.file)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, `Could not uninstall ${plugin.name}.`),
        );
      }
      toast.success(`${plugin.name} uninstalled`);
      setConfirmFile(null);
      await load();
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Could not uninstall plugin.",
      );
    } finally {
      setBusyFile(null);
    }
  }

  const managed = plugins.filter((plugin) => plugin.managed);
  const external = plugins.filter((plugin) => !plugin.managed);
  const pending = confirmFile
    ? plugins.find((plugin) => plugin.file === confirmFile)
    : undefined;

  return (
    <section aria-label="Installed plugins" className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {plugins.length === 0
            ? "No plugins found on this server."
            : `${managed.length} managed · ${external.length} external`}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => void load()}
        >
          <HugeiconsIcon icon={RefreshIcon} className="size-3.5" />
          Refresh
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
        >
          <HugeiconsIcon icon={TriangleAlertIcon} className="mt-0.5 size-4" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <ul className="grid gap-2" aria-label="Loading installed plugins">
          {[0, 1, 2].map((row) => (
            <li
              key={row}
              className="flex items-center gap-3 rounded-xl border bg-card p-3"
            >
              <Skeleton className="size-10 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-52 max-w-full" />
              </div>
              <Skeleton className="h-7 w-20 rounded-lg" />
            </li>
          ))}
        </ul>
      ) : plugins.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
            <HugeiconsIcon icon={PuzzleIcon} className="size-5" />
          </span>
          <h3 className="mt-4 font-medium">No plugins installed yet</h3>
          <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            Use the Installer tab to add one from Modrinth or Spigot.
          </p>
        </div>
      ) : (
        <>
          {managed.length > 0 && (
            <div className="grid gap-2">
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Managed plugins
              </h3>
              <ul className="grid gap-2">
                {managed.map((plugin) => (
                  <li
                    key={plugin.file}
                    className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-xs sm:items-center"
                  >
                    <PluginIcon src={plugin.icon} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h4 className="truncate font-medium">{plugin.name}</h4>
                        <Badge variant="secondary" className="capitalize">
                          {sourceLabel(plugin.source)}
                        </Badge>
                        {plugin.version && (
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                          >
                            v{plugin.version}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {plugin.author ? `by ${plugin.author} · ` : ""}
                        {plugin.downloads !== null
                          ? `${formatDownloads(plugin.downloads)} downloads · `
                          : ""}
                        <span className="font-mono">{plugin.file}</span>
                      </p>
                    </div>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={busyFile !== null}
                      onClick={() => setConfirmFile(plugin.file)}
                    >
                      <HugeiconsIcon icon={TrashIcon} className="size-3.5" />
                      {busyFile === plugin.file ? "Removing" : "Uninstall"}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {external.length > 0 && (
            <div className="grid gap-2">
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Found on disk
              </h3>
              <ul className="grid gap-2">
                {external.map((plugin) => (
                  <li
                    key={plugin.file}
                    className="flex items-start gap-3 rounded-xl border border-dashed bg-card/50 p-3 sm:items-center"
                  >
                    <PluginIcon src={plugin.icon} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h4 className="truncate font-medium">
                          {plugin.name || plugin.file}
                        </h4>
                        <Badge variant="outline">External Plugin</Badge>
                      </div>
                      <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
                        {plugin.file}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Found on disk but not tracked in{" "}
                        <code className="font-mono">.ls.plugins.yaml</code>.
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <p className="text-xs text-muted-foreground">
        Managed plugins are tracked in{" "}
        <code className="font-mono">.ls.plugins.yaml</code>.
      </p>

      <AlertDialog
        open={confirmFile !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmFile(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Uninstall plugin?</AlertDialogTitle>
            <AlertDialogDescription>
              {pending
                ? `This removes ${pending.name} (${pending.file}) from this server.`
                : "This removes the plugin from this server."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyFile !== null}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busyFile !== null || !pending}
              onClick={() => {
                if (pending) void uninstall(pending);
              }}
            >
              {busyFile !== null && (
                <HugeiconsIcon
                  icon={LoaderCircleIcon}
                  className="size-4 animate-spin"
                />
              )}
              Uninstall
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
