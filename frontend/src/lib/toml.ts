/**
 * Service ("egg") definition: Visual form <-> TOML source.
 *
 * The visible fields mirror Pelican's Egg creator. A few extra keys
 * (`software`, `image`, `startup_command`, `container_port`, `[resources]`,
 * `[env]`) are preserved for the Podman backend and for existing services;
 * they are not exposed in the form.
 */

export interface NamedImage {
  name: string;
  image: string;
}

export interface NamedCommand {
  name: string;
  command: string;
}

export interface ServiceDraft {
  // General
  name: string;
  author: string;
  description: string;
  startupCommands: NamedCommand[];
  fileDenylist: string[];
  features: string[];
  forceOutgoingIp: boolean;
  tags: string[];
  updateUrl: string;
  dockerImages: NamedImage[];

  // Process management
  copyProcessFrom: string;
  stopCommand: string;
  startConfig: string;
  configFiles: string;
  logConfig: string;

  // Install script
  copyInstallFrom: string;
  scriptContainer: string;
  scriptEntry: string;
  installScript: string;

  // Backend settings kept in the TOML but not shown in the form.
  software: string;
  containerPort: number;
  memoryMb: number;
  cpuCores: number;
  env: string;
}

export const INITIAL_DRAFT: ServiceDraft = {
  name: "",
  author: "",
  description: "",
  startupCommands: [{ name: "Default", command: "" }],
  fileDenylist: [],
  features: [],
  forceOutgoingIp: false,
  tags: [],
  updateUrl: "",
  dockerImages: [{ name: "Default", image: "" }],
  copyProcessFrom: "",
  stopCommand: "",
  startConfig: "{}",
  configFiles: "{}",
  logConfig: "{}",
  copyInstallFrom: "",
  scriptContainer: "ghcr.io/pelican-eggs/installers:debian",
  scriptEntry: "bash",
  installScript: "",
  software: "",
  containerPort: 25565,
  memoryMb: 2048,
  cpuCores: 2,
  env: "",
};

const HEADER = `# Service definition ("egg"). The file name is the service key.`;

/** Fields that must be filled before a service can be saved. */
export const REQUIRED_FIELDS = [
  "name",
  "author",
  "startupCommands",
  "stopCommand",
  "scriptContainer",
  "scriptEntry",
] as const;

export function missingRequiredFields(draft: ServiceDraft): string[] {
  const missing: string[] = [];
  if (!draft.name.trim()) missing.push("Name");
  if (!draft.author.trim()) missing.push("Author");
  if (!draft.startupCommands.some((entry) => entry.command.trim()))
    missing.push("Startup Commands");
  if (!draft.stopCommand.trim()) missing.push("Stop command");
  if (!draft.scriptContainer.trim()) missing.push("Script Container");
  if (!draft.scriptEntry.trim()) missing.push("Script Entry");
  return missing;
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

function tomlString(value: string): string {
  return `"${value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    .replace(
      /[\x00-\x08\x0b\x0c\x0e-\x1f]/g,
      (character) =>
        `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
    )}"`;
}

function tomlMultiline(value: string): string {
  const normalized = value.replace(/\r\n/g, "\n");
  // Literal strings keep shell backslashes intact. Fall back to a quoted
  // string for the rare script containing three single quotes.
  if (normalized.includes("'''")) return tomlString(normalized);
  return `'''${normalized}'''`;
}

function tomlArray(values: string[]): string {
  return `[${values.map(tomlString).join(", ")}]`;
}

export function draftToToml(draft: ServiceDraft, key?: string): string {
  const firstImage =
    draft.dockerImages.find((entry) => entry.image.trim())?.image.trim() ?? "";
  const firstCommand =
    draft.startupCommands
      .find((entry) => entry.command.trim())
      ?.command.trim() ?? "";

  const lines: string[] = [
    HEADER,
    "",
    `name = ${tomlString(draft.name.trim())}`,
    `author = ${tomlString(draft.author.trim())}`,
    `description = ${tomlString(draft.description.trim())}`,
    `update_url = ${tomlString(draft.updateUrl.trim())}`,
    `force_outgoing_ip = ${draft.forceOutgoingIp}`,
    `file_denylist = ${tomlArray(draft.fileDenylist)}`,
    `features = ${tomlArray(draft.features)}`,
    `tags = ${tomlArray(draft.tags)}`,
    "",
    "# Podman backend settings (not shown in the service editor).",
    `software = ${tomlString(draft.software.trim())}`,
    `image = ${tomlString(firstImage)}`,
    `startup_command = ${tomlString(firstCommand)}`,
    `container_port = ${draft.containerPort || INITIAL_DRAFT.containerPort}`,
    "",
    "[resources]",
    `memory_mb = ${draft.memoryMb || 0}`,
    `cpu_cores = ${draft.cpuCores || 0}`,
    "",
    "[env]",
  ];

  for (const line of draft.env.split("\n")) {
    if (line.trim()) lines.push(line.trim());
  }

  for (const image of draft.dockerImages) {
    lines.push(
      "",
      "[[docker_images]]",
      `name = ${tomlString(image.name.trim() || "Default")}`,
      `image = ${tomlString(image.image.trim())}`,
    );
  }

  for (const command of draft.startupCommands) {
    lines.push(
      "",
      "[[startup_commands]]",
      `name = ${tomlString(command.name.trim() || "Default")}`,
      `command = ${tomlString(command.command.trim())}`,
    );
  }

  lines.push(
    "",
    "[process]",
    `copy_from = ${tomlString(draft.copyProcessFrom)}`,
    `stop = ${tomlString(draft.stopCommand)}`,
    `start_config = ${tomlString(draft.startConfig.trim() || "{}")}`,
    `config_files = ${tomlString(draft.configFiles.trim() || "{}")}`,
    `log_config = ${tomlString(draft.logConfig.trim() || "{}")}`,
    "",
    "[install]",
    `copy_from = ${tomlString(draft.copyInstallFrom)}`,
    `container = ${tomlString(draft.scriptContainer)}`,
    `entry = ${tomlString(draft.scriptEntry)}`,
    `script = ${tomlMultiline(draft.installScript)}`,
  );

  if (key) lines.unshift(`# Key: ${key}`);
  return `${lines.join("\n")}\n`;
}

export const SERVICE_TEMPLATE = draftToToml(INITIAL_DRAFT);

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

function unescapeTomlString(value: string): string {
  return value.replace(
    /\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[btnfr"\\])/g,
    (match, code: string) => {
      switch (code) {
        case "b":
          return "\b";
        case "t":
          return "\t";
        case "n":
          return "\n";
        case "f":
          return "\f";
        case "r":
          return "\r";
        case '"':
          return '"';
        case "\\":
          return "\\";
        default: {
          const point = Number.parseInt(code.slice(1), 16);
          return point <= 0x10ffff ? String.fromCodePoint(point) : match;
        }
      }
    },
  );
}

/** Remove a trailing TOML comment without touching `#` inside a string. */
function stripComment(raw: string): string {
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < raw.length; index += 1) {
    const character = raw[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\" && quoted) {
      escaped = true;
      continue;
    }
    if (character === '"') quoted = !quoted;
    if (character === "#" && !quoted) return raw.slice(0, index).trim();
  }
  return raw.trim();
}

function parseValue(raw: string): string | number | boolean | string[] {
  const value = stripComment(raw).trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    return unescapeTomlString(value.slice(1, -1));
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
  if (value === "true") return true;
  if (value === "false") return false;
  if (value.startsWith("[")) {
    const matches = value.match(/"((?:[^"\\]|\\.)*)"/g) ?? [];
    return matches.map((item) => unescapeTomlString(item.slice(1, -1)));
  }
  if (/^-?\d+$/.test(value)) return Number(value);
  return value;
}

function asText(
  value: string | number | boolean | string[] | undefined,
): string {
  if (value === undefined) return "";
  return typeof value === "string" ? value : String(value);
}

function asArray(
  value: string | number | boolean | string[] | undefined,
): string[] {
  return Array.isArray(value) ? value : [];
}

function parseNamedBlock(
  lines: string[],
  valueKey: string,
): { name: string; value: string }[] {
  const entries: { name: string; value: string }[] = [];
  for (const line of lines) {
    const equals = line.indexOf("=");
    if (equals === -1) continue;
    const key = line.slice(0, equals).trim();
    const value = asText(parseValue(line.slice(equals + 1)));
    if (key === "name") {
      entries.push({ name: value, value: "" });
    } else if (key === valueKey && entries.length > 0) {
      entries[entries.length - 1].value = value;
    }
  }
  return entries.filter((entry) => entry.name || entry.value);
}

function assign(
  draft: ServiceDraft,
  section: string,
  key: string,
  value: string | number | boolean | string[],
): void {
  if (section === "") {
    switch (key) {
      case "name":
        draft.name = asText(value);
        break;
      case "author":
        draft.author = asText(value);
        break;
      case "description":
        draft.description = asText(value);
        break;
      case "update_url":
        draft.updateUrl = asText(value);
        break;
      case "force_outgoing_ip":
        draft.forceOutgoingIp = value === true;
        break;
      case "file_denylist":
        draft.fileDenylist = asArray(value);
        break;
      case "features":
        draft.features = asArray(value);
        break;
      case "tags":
        draft.tags = asArray(value);
        break;
      case "software":
        draft.software = asText(value);
        break;
      case "image":
        if (draft.dockerImages.every((entry) => !entry.image))
          draft.dockerImages = [{ name: "Default", image: asText(value) }];
        break;
      case "startup_command":
        if (draft.startupCommands.every((entry) => !entry.command))
          draft.startupCommands = [{ name: "Default", command: asText(value) }];
        break;
      case "container_port": {
        const port = Number(value);
        if (Number.isFinite(port) && port > 0) draft.containerPort = port;
        break;
      }
    }
    return;
  }

  if (section === "resources") {
    if (key === "memory_mb") draft.memoryMb = Number(value) || 0;
    if (key === "cpu_cores") draft.cpuCores = Number(value) || 0;
    return;
  }

  if (section === "process") {
    switch (key) {
      case "copy_from":
        draft.copyProcessFrom = asText(value);
        break;
      case "stop":
        draft.stopCommand = asText(value);
        break;
      case "start_config":
        draft.startConfig = asText(value);
        break;
      case "config_files":
        draft.configFiles = asText(value);
        break;
      case "log_config":
        draft.logConfig = asText(value);
        break;
    }
    return;
  }

  if (section === "install") {
    switch (key) {
      case "copy_from":
        draft.copyInstallFrom = asText(value);
        break;
      case "container":
        draft.scriptContainer = asText(value);
        break;
      case "entry":
        draft.scriptEntry = asText(value);
        break;
      case "script":
        draft.installScript = asText(value);
        break;
    }
  }
}

export function tomlToDraft(source: string): ServiceDraft {
  const draft: ServiceDraft = structuredClone(INITIAL_DRAFT);
  draft.startConfig = "";
  draft.configFiles = "";
  draft.logConfig = "";
  draft.scriptContainer = "";

  const lines = source.replace(/\r\n/g, "\n").split("\n");
  let section = "";
  const envLines: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const arrayHeader = trimmed.match(/^\[\[([^\]]+)\]\]$/);
    const tableHeader = trimmed.match(/^\[([^\]]+)\]$/);
    if (arrayHeader || tableHeader) {
      section = (arrayHeader?.[1] ?? tableHeader?.[1] ?? "").trim();
      if (arrayHeader) {
        const block: string[] = [];
        while (
          index + 1 < lines.length &&
          !/^\s*\[\[?[^\]]+\]\]?\s*(?:#.*)?$/.test(lines[index + 1])
        ) {
          block.push(lines[++index].trim());
        }
        const entries = parseNamedBlock(
          block,
          section === "docker_images" ? "image" : "command",
        );
        if (section === "docker_images") {
          draft.dockerImages = entries.map((entry) => ({
            name: entry.name,
            image: entry.value,
          }));
        } else if (section === "startup_commands") {
          draft.startupCommands = entries.map((entry) => ({
            name: entry.name,
            command: entry.value,
          }));
        }
      }
      continue;
    }

    if (section === "env") {
      envLines.push(trimmed);
      continue;
    }

    const equals = trimmed.indexOf("=");
    if (equals === -1) continue;
    const key = trimmed.slice(0, equals).trim();
    let raw = trimmed.slice(equals + 1).trim();

    if (raw.startsWith("'''") || raw.startsWith('"""')) {
      const delimiter = raw.slice(0, 3);
      let rest = raw.slice(3);
      let value = "";
      const closing = rest.indexOf(delimiter);
      if (closing >= 0) {
        value = rest.slice(0, closing);
      } else {
        value = rest;
        while (index + 1 < lines.length) {
          const next = lines[++index];
          const end = next.indexOf(delimiter);
          if (end >= 0) {
            value += `\n${next.slice(0, end)}`;
            break;
          }
          value += `\n${next}`;
        }
      }
      assign(
        draft,
        section,
        key,
        delimiter === "'''" ? value : unescapeTomlString(value),
      );
      continue;
    }

    assign(draft, section, key, parseValue(raw));
  }

  draft.env = envLines.join("\n").trim();
  if (draft.dockerImages.length === 0)
    draft.dockerImages = structuredClone(INITIAL_DRAFT.dockerImages);
  if (draft.startupCommands.length === 0)
    draft.startupCommands = structuredClone(INITIAL_DRAFT.startupCommands);
  return draft;
}
