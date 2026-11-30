import type { PluginSource } from "@/components/plugins/types";

/** Compact download counts: 1234 -> 1.2K, 1_250_000 -> 1.3M. */
export function formatDownloads(count: number) {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return String(count);
}

export function sourceLabel(source: PluginSource | "external") {
  if (source === "modrinth") return "Modrinth";
  if (source === "spigot") return "Spigot";
  return "External";
}
