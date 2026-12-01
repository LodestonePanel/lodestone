import { softwareLabel } from "@/lib/software";
import type { ServerKind, ServiceDefinition } from "@/lib/types";

export const kindLabels: Record<ServerKind, string> = {
  minecraft: "Minecraft",
  docker: "Docker",
  blank: "Blank",
};

/** One-line description of what a service runs, e.g. "Minecraft · Paper". */
export function serviceSummary(service: ServiceDefinition) {
  if (service.kind === "minecraft" && service.software) {
    return `${kindLabels.minecraft} · ${softwareLabel(service.software)}`;
  }
  if (service.kind === "docker") {
    return `${kindLabels.docker} · ${service.image}`;
  }
  return kindLabels[service.kind];
}

/**
 * One-line form of a service validation error. TOML parse errors span several
 * lines (position, snippet, caret, reason); keep the position and the reason.
 */
export function shortServiceError(error: string) {
  const lines = error
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length <= 1) return lines[0] ?? error;
  return `${lines[0]}: ${lines[lines.length - 1]}`;
}

/** Starting point for a new service definition in the TOML editor. */
export const SERVICE_TEMPLATE = `# Service definition ("egg"). The key above becomes the file name.
name = "My service"
description = ""

# minecraft | docker | blank
kind = "minecraft"

# Minecraft only: vanilla, paper, purpur, fabric, forge or neoforge.
software = "paper"

# Docker only: the container image, and an optional command run with \`sh -c\`.
# The panel publishes the chosen host port to container port 25565.
# image = "docker.io/library/nginx:stable-alpine"
# startup_command = ""

# Optional limits; 0 or omitted uses the runtime default.
[resources]
memory_mb = 2048   # 128-16384
cpu_cores = 2      # 1-32
pids_limit = 512   # 64-4096

# Optional extra environment variables for the container.
[env]
# DIFFICULTY = "normal"
`;
