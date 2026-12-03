"use client";

import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Download01Icon,
  LoaderCircleIcon,
  Search01Icon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useRef, useState } from "react";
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

const pageSizeItems: Record<string, string> = {
  "10": "10 results",
  "25": "25 results",
  "50": "50 results",
  "100": "100 results",
  "250": "250 results",
  "500": "500 results",
};

function resultKey(plugin: PluginResult) {
  return `${plugin.source}:${plugin.id}`;
}

/** Search plugin registries and install results onto this server. */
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
  const [source, setSource] = useState<PluginSourceFilter>("modrinth");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [results, setResults] = useState<PluginResult[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [installErrors, setInstallErrors] = useState<Record<string, string>>(
    {},
  );
  const listRef = useRef<HTMLUListElement>(null);

  function clear() {
    setQuery("");
    setSearchQuery("");
    setPage(1);
    setResults([]);
    setTotal(0);
    setHasMore(false);
    setError(null);
  }

  // Debounce typing, then start again at page one with an empty result list.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(query.trim());
      setPage(1);
      setResults([]);
      setTotal(0);
      setHasMore(false);
      setError(null);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  // An empty query still fetches: it lists the top plugins on the registry.
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      query: searchQuery,
      source,
      page: String(page),
      limit: String(pageSize),
    });
    setLoading(true);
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
        setResults(data.results);
        setTotal(data.total);
        setHasMore(data.hasMore);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof Error ? cause.message : "Could not search plugins.",
        );
      }
      if (!controller.signal.aborted) setLoading(false);
    })();

    return () => controller.abort();
  }, [searchQuery, source, page, pageSize, serverId]);

  function changeSource(next: string) {
    if (next !== "all" && next !== "modrinth" && next !== "spigot") return;
    setSource(next);
    setPage(1);
    setResults([]);
    setTotal(0);
    setHasMore(false);
    setError(null);
    listRef.current?.scrollTo({ top: 0 });
  }

  function changePageSize(next: string) {
    if (!pageSizeItems[next]) return;
    setPageSize(Number(next));
    setPage(1);
    setResults([]);
    setTotal(0);
    setHasMore(false);
    setError(null);
    listRef.current?.scrollTo({ top: 0 });
  }

  function goToPage(next: number) {
    if (next < 1 || (next > page && !hasMore) || loading) return;
    setPage(next);
    listRef.current?.scrollTo({ top: 0 });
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

  const sourceName =
    source === "modrinth"
      ? "Modrinth"
      : source === "spigot"
        ? "Spigot"
        : "Modrinth and Spigot";
  const target = `${softwareLabel(serverSoftware)}${minecraftVersion ? ` on Minecraft ${minecraftVersion}` : ""}`;

  return (
    <section aria-label="Plugin installer" className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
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
                  setSearchQuery("");
                  setPage(1);
                  setResults([]);
                  setTotal(0);
                  setHasMore(false);
                  setError(null);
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
        <div className="grid gap-1.5">
          <Label htmlFor="plugin-page-size">Per page</Label>
          <Select
            items={pageSizeItems}
            value={String(pageSize)}
            onValueChange={(value) => value && changePageSize(value)}
          >
            <SelectTrigger id="plugin-page-size" className="w-full sm:w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(pageSizeItems).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <p aria-live="polite" className="text-xs text-muted-foreground">
        {searchQuery
          ? `Searching ${sourceName} for ${target}.`
          : `Top plugins on ${sourceName} for ${target}.`}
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
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
          <span>
            {searchQuery
              ? `No plugins matched “${searchQuery}”.`
              : "No plugins are available right now."}
          </span>
          {searchQuery && (
            <Button variant="ghost" size="sm" onClick={clear}>
              Clear search
            </Button>
          )}
        </div>
      ) : (
        <>
          <p aria-live="polite" className="text-xs text-muted-foreground">
            Showing {total} result{total === 1 ? "" : "s"} · page {page}
          </p>
          <ul
            ref={listRef}
            className="terminal-scroll grid max-h-[36rem] gap-2 overflow-y-auto pr-1"
          >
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <span className="text-xs text-muted-foreground">Page {page}</span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => goToPage(page - 1)}
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} className="size-3.5" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!hasMore || loading}
                onClick={() => goToPage(page + 1)}
              >
                Next
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  data-icon="inline-end"
                  className="size-3.5"
                />
              </Button>
            </div>
          </div>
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
