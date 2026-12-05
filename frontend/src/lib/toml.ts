/** Fields shared by the visual and text service editors. */
export interface ServiceDraft {
  name: string;
  description: string;
  /** Container image. Defaults to the itzg image for Minecraft services. */
  image: string;
  /** Minecraft platform. Clear this to run the image as-is. */
  software: string;
  startupCommand: string;
  containerPort: number;
  memoryMb: number;
  cpuCores: number;
  /** Raw body of the `[env]` table. */
  env: string;
}

export const DEFAULT_IMAGE = "itzg/minecraft-server";

export const SOFTWARE_OPTIONS = [
  "",
  "paper",
  "vanilla",
  "velocity",
  "purpur",
  "fabric",
  "forge",
  "neoforge",
] as const;

export const INITIAL_DRAFT: ServiceDraft = {
  name: "",
  description: "",
  image: DEFAULT_IMAGE,
  software: "paper",
  startupCommand: "",
  containerPort: 25565,
  memoryMb: 2048,
  cpuCores: 2,
  env: "",
};

const HEADER = `# Service definition ("egg"). The file name is the service key.`;

function tomlString(value: string) {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\") out += "\\\\";
    else if (char === '"') out += '\\"';
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x7f)
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += char;
  }
  return `"${out}"`;
}

function unescapeTomlString(value: string) {
  const simple: Record<string, string> = {
    b: "\b",
    t: "\t",
    n: "\n",
    f: "\f",
    r: "\r",
    '"': '"',
    "\\": "\\",
  };
  return value.replace(
    /\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g,
    (match, sequence: string) => {
      if (sequence.length > 1) {
        const code = Number.parseInt(sequence.slice(1), 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      return simple[sequence] ?? match;
    },
  );
}

export function draftToToml(draft: ServiceDraft): string {
  return [
    HEADER,
    `name = ${tomlString(draft.name)}`,
    `description = ${tomlString(draft.description)}`,
    "",
    `# Container image; leave software set for Minecraft images.`,
    `image = ${tomlString(draft.image || DEFAULT_IMAGE)}`,
    `software = ${tomlString(draft.software)}`,
    `startup_command = ${tomlString(draft.startupCommand)}`,
    `container_port = ${draft.containerPort || 25565}`,
    "",
    "[resources]",
    `memory_mb = ${draft.memoryMb || 0}`,
    `cpu_cores = ${draft.cpuCores || 0}`,
    "",
    "[env]",
    draft.env.trim(),
    "",
  ].join("\n");
}

export const SERVICE_TEMPLATE = draftToToml(INITIAL_DRAFT);

export function tomlToDraft(source: string): ServiceDraft {
  const stringValue = (key: string) => {
    const match = source.match(
      new RegExp(`^${key}\\s*=\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"`, "m"),
    );
    return match ? unescapeTomlString(match[1]) : "";
  };
  const numberValue = (key: string) => {
    const match = source.match(new RegExp(`^${key}\\s*=\\s*(\\d+)`, "m"));
    return match ? Number(match[1]) : 0;
  };

  const envLines: string[] = [];
  let inEnv = false;
  for (const line of source.split(/\r?\n/)) {
    const header = line.match(/^\s*\[\s*([^\]]+?)\s*\]\s*(?:#.*)?$/);
    if (header) inEnv = header[1] === "env";
    else if (inEnv) envLines.push(line);
  }

  return {
    name: stringValue("name"),
    description: stringValue("description"),
    image: stringValue("image") || DEFAULT_IMAGE,
    software: stringValue("software"),
    startupCommand: stringValue("startup_command"),
    containerPort: numberValue("container_port") || INITIAL_DRAFT.containerPort,
    memoryMb: numberValue("memory_mb") || INITIAL_DRAFT.memoryMb,
    cpuCores: numberValue("cpu_cores") || INITIAL_DRAFT.cpuCores,
    env: envLines.join("\n").trim(),
  };
}
