import type { FileEntry } from "@/lib/types";

type Cached = { entries: FileEntry[]; at: number };

/** Fresh listings are reused without a request; stale ones render immediately
 * and are revalidated in the background (stale-while-revalidate). */
const TTL = 30_000;
const store = new Map<string, Cached>();

function cacheKey(serverId: number, path: string) {
  return `${serverId}:${path}`;
}

export function cachedListing(serverId: number, path: string) {
  const hit = store.get(cacheKey(serverId, path));
  if (!hit) return null;
  return { entries: hit.entries, stale: Date.now() - hit.at > TTL };
}

export function setCachedListing(
  serverId: number,
  path: string,
  entries: FileEntry[],
) {
  store.set(cacheKey(serverId, path), { entries, at: Date.now() });
}

/** A change inside a folder alters every ancestor listing as well. */
export function invalidateListing(serverId: number, path: string) {
  const parts = path.split("/").filter(Boolean);
  const targets = [""];
  for (let i = 1; i <= parts.length; i += 1) {
    targets.push(parts.slice(0, i).join("/"));
  }
  for (const target of targets) store.delete(cacheKey(serverId, target));
}

export function clearFileCache(serverId?: number) {
  if (serverId === undefined) {
    store.clear();
    return;
  }
  const prefix = `${serverId}:`;
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}
