import type { ServerKind, ServiceDefinition } from "@/lib/types";

export const kindLabels: Record<ServerKind, string> = {
  minecraft: "Minecraft",
  docker: "Docker",
  blank: "Blank",
};

/** Default JAR API used by Minecraft-style service definitions. */
export const DEFAULT_JAR_API = "https://mcutils.com/api/server-jars";

/** One-line description of what a service runs, e.g. "Minecraft · Paper". */
export function serviceSummary(service: ServiceDefinition) {
  if (service.kind === "minecraft") {
    const platform = service.software || "server";
    return `${kindLabels.minecraft} · ${platform}`;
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
export const SERVICE_TEMPLATE = `# Service definition ("egg"). The file name is the service key.
name = "My service"
description = ""

# Where to download the server JAR. Versions are chosen when creating a server.
jar_api = "https://mcutils.com/api/server-jars"

# Platform key used by the JAR API, e.g. paper, purpur, velocity, fabric.
software = "paper"

# Optional limits; 0 or omitted uses the runtime default.
[resources]
memory_mb = 2048   # 128-16384
cpu_cores = 2      # 1-32
pids_limit = 512   # 64-4096

# Optional extra environment variables for the container.
[env]
# DIFFICULTY = "normal"
`;

/** Fields edited by the visual service creator. */
export type ServiceDraft = {
  name: string;
  description: string;
  jarApi: string;
  software: string;
  memoryMb: number;
  cpuCores: number;
  pidsLimit: number;
};

/** Convert the visual form into a TOML definition. */
export function draftToToml(draft: ServiceDraft): string {
  const quote = (value: string) =>
    value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  return [
    `# Service definition ("egg"). The file name is the service key.`,
    `name = "${quote(draft.name)}"`,
    `description = "${quote(draft.description)}"`,
    "",
    "# Where to download the server JAR. Versions are chosen when creating a server.",
    `jar_api = "${quote(draft.jarApi || DEFAULT_JAR_API)}"`,
    "",
    "# Platform key used by the JAR API, e.g. paper, purpur, velocity, fabric.",
    `software = "${quote(draft.software)}"`,
    "",
    "[resources]",
    `memory_mb = ${draft.memoryMb}`,
    `cpu_cores = ${draft.cpuCores}`,
    `pids_limit = ${draft.pidsLimit}`,
    "",
    "[env]",
    "",
  ].join("\n");
}

/** Read the fields we understand back out of a TOML definition. */
export function tomlToDraft(source: string): ServiceDraft {
  const value = (key: string) => {
    const match = source.match(
      new RegExp(`^${key}\\s*=\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"`, "m"),
    );
    if (!match) return "";
    return match[1].replaceAll('\\"', '"').replaceAll("\\\\", "\\");
  };
  const number = (key: string) => {
    const match = source.match(new RegExp(`^${key}\\s*=\\s*(\\d+)`, "m"));
    return match ? Number(match[1]) : 0;
  };
  return {
    name: value("name"),
    description: value("description"),
    jarApi: value("jar_api") || DEFAULT_JAR_API,
    software: value("software") || "paper",
    memoryMb: number("memory_mb"),
    cpuCores: number("cpu_cores"),
    pidsLimit: number("pids_limit"),
  };
}
