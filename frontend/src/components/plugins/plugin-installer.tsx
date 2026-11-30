"use client";

import {
  Download01Icon,
  LoaderCircleIcon,
  Search01Icon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PluginIcon } from "@/components/plugins/plugin-icon";
import type {
  PluginResult,
  PluginSearchResponse,
  PluginSourceFilter,
} from "@/components/plugins/types";
import { formatDownloads, sourceLabel } from "@/components/plugins/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/files";
import { softwareLabel } from "@/lib/software";
import type { ServerSoftware } from "@/lib/types";

const sourceItems = {
  all: "All sources",
  modrinth: "Modrinth",
  spigot: "Spigot",
};

function resultKey(plugin: PluginResult) {
  return `${plugin.source}:${plugin.id}`;
}

function clearSearch(
  setSearchQuery: (value: string) => void,
  setPage: (value: number) => void,
  setResults: (value: PluginResult[]) => void,
  setTotal: (value: number) => void,
  setError: (value: string | null) => void,
) {
  setSearchQuery("");
  setPage(1);
  setResults([]);
  setTotal(0);
  setError(null);
}

/** Search Modrinth + Spigot and install a plugin onto this server. */
export function PluginInstaller({
  serverId,
  serverSoftware,
  minecraftVersion,
}: {
  serverId: number;
  serverSoftware: ServerSoftware;
  minecraftVersion?: string;
}) {
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [source, setSource] = useState<PluginSourceFilter>("all");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<PluginResult[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [installErrors, setInstallErrors] = useState<Record<string, string>>(
    {},
  );

  // Debounce typing, then start again at page one with an empty result list.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(query.trim());
      setPage(1);
      setResults([]);
      setTotal(0);
      setError(null);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!searchQuery) {
      setLoading(false);
      setLoadingMore(false);
      setResults([]);
      setTotal(0);
      return;
    }

    const controller = new AbortController();
    const firstPage = page === 1;
    const params = new URLSearchParams({
      query: searchQuery,
      source,
      page: String(page),
    });
    if (firstPage) setLoading(true);
    else setLoadingMore(true);
    setError(null);

    void (async () => {
      try {
        const response = await fetch(
          `/v0/servers/${serverId}/plugins/search?${params.toString()}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error(
            await errorMessage(response, "Could not search plugins."),
          );
        }
        const data = (await response.json()) as PluginSearchResponse;
        if (controller.signal.aborted) return;
        setResults((current) =>
          firstPage ? data.results : [...current, ...data.results],
        );
        setTotal(data.total);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof Error ? cause.message : "Could not search plugins.",
        );
      }
      if (!controller.signal.aborted) {
        if (firstPage) setLoading(false);
        else setLoadingMore(false);
      }
    })();

    return () => controller.abort();
  }, [searchQuery, source, page, serverId]);

  function changeSource(next: string) {
    if (next !== "all" && next !== "modrinth" && next !== "spigot") return;
    setSource(next);
    setPage(1);
    setResults([]);
    setTotal(0);
    setError(null);
  }

  async function install(plugin: PluginResult) {
    const key = resultKey(plugin);
    setPendingKey(key);
    setInstallErrors((current) => ({ ...current, [key]: "" }));
    try {
      const response = await fetch(`/v0/servers/${serverId}/plugins/install`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: plugin.source,
          id: plugin.id,
          ...(minecraftVersion ? { version: minecraftVersion } : {}),
        }),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, `Could not install ${plugin.name}.`),
        );
      }
      toast.success(`${plugin.name} installed`);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not install plugin.";
      setInstallErrors((current) => ({ ...current, [key]: message }));
      toast.error(message);
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <section aria-label="Plugin installer" className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="plugin-search">Search plugins</Label>
          <div className="relative">
            <HugeiconsIcon
              icon={Search01Icon}
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="plugin-search"
              type="search"
              value={query}
              placeholder="Try EssentialsX or LuckPerms"
              autoComplete="off"
              className="pl-8"
              onChange={(event) => {
                const next = event.target.value;
                setQuery(next);
                if (!next.trim()) {
                  clearSearch(
                    setSearchQuery,
                    setPage,
                    setResults,
                    setTotal,
                    setError,
                  );
                }
              }}
            />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="plugin-source">Source</Label>
          <Select
            items={sourceItems}
            value={source}
            onValueChange={(value) => value && changeSource(value)}
          >
            <SelectTrigger id="plugin-source" className="w-full sm:w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(sourceItems).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <p aria-live="polite" className="text-xs text-muted-foreground">
        Searching Modrinth and Spigot for {softwareLabel(serverSoftware)}
        {minecraftVersion ? ` on Minecraft ${minecraftVersion}` : ""}.
      </p>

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
        <ul className="grid gap-2" aria-label="Loading plugins">
          {[0, 1, 2, 3].map((row) => (
            <li
              key={row}
              className="flex items-center gap-3 rounded-xl border bg-card p-3"
            >
              <Skeleton className="size-10 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-64 max-w-full" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-7 w-20 rounded-lg" />
            </li>
          ))}
        </ul>
      ) : results.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
            <HugeiconsIcon icon={Search01Icon} className="size-5" />
          </span>
          <h3 className="mt-4 font-medium">
            {searchQuery
              ? "No plugins found"
              : "Search Modrinth and Spigot for plugins"}
          </h3>
          <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            {searchQuery
              ? `Nothing matched “${searchQuery}”. Try another name or change the source.`
              : "Enter a plugin name to find releases compatible with this server."}
          </p>
          {searchQuery && (
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => {
                setQuery("");
                clearSearch(
                  setSearchQuery,
                  setPage,
                  setResults,
                  setTotal,
                  setError,
                );
              }}
            >
              Clear search
            </Button>
          )}
        </div>
      ) : (
        <>
          <p aria-live="polite" className="text-xs text-muted-foreground">
            Showing {results.length} of {total} result{total === 1 ? "" : "s"}
          </p>
          <ul className="terminal-scroll grid max-h-[36rem] gap-2 overflow-y-auto pr-1">
            {results.map((plugin) => {
              const key = resultKey(plugin);
              const pending = pendingKey === key;
              const installError = installErrors[key];
              return (
                <li
                  key={key}
                  className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-xs sm:items-center"
                >
                  <PluginIcon src={plugin.icon} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="truncate font-medium">{plugin.name}</h3>
                      <Badge variant="secondary" className="capitalize">
                        {sourceLabel(plugin.source)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      by {plugin.author} · {formatDownloads(plugin.downloads)}{" "}
                      downloads
                    </p>
                    <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">
                      {plugin.description}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {plugin.gameVersions.slice(0, 4).map((version) => (
                        <Badge
                          key={version}
                          variant="outline"
                          className="font-mono text-[10px]"
                        >
                          {version}
                        </Badge>
                      ))}
                      {plugin.gameVersions.length > 4 && (
                        <Badge variant="ghost" className="text-[10px]">
                          +{plugin.gameVersions.length - 4}
                        </Badge>
                      )}
                      {plugin.loaders.slice(0, 3).map((loader) => (
                        <Badge
                          key={loader}
                          variant="secondary"
                          className="text-[10px] capitalize"
                        >
                          {loader}
                        </Badge>
                      ))}
                    </div>
                    {installError && (
                      <p role="alert" className="mt-2 text-xs text-destructive">
                        {installError}
                      </p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    disabled={pendingKey !== null}
                    onClick={() => void install(plugin)}
                  >
                    {pending && (
                      <HugeiconsIcon
                        icon={LoaderCircleIcon}
                        className="size-3.5 animate-spin"
                      />
                    )}
                    {pending ? "Installing" : "Install"}
                  </Button>
                </li>
              );
            })}
          </ul>
          {results.length < total && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                disabled={loadingMore}
                onClick={() => setPage((current) => current + 1)}
              >
                {loadingMore && (
                  <HugeiconsIcon
                    icon={LoaderCircleIcon}
                    className="size-3.5 animate-spin"
                  />
                )}
                Load more
              </Button>
            </div>
          )}
        </>
      )}

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon icon={Download01Icon} className="size-3.5" />
        Downloads come from the source marketplace and are updated on each
        search.
      </p>
    </section>
  );
}
