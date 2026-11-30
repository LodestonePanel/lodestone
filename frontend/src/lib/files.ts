import {
  DatabaseIcon,
  File01Icon,
  FileArchiveIcon,
  FileBoxIcon,
  FileBracesIcon,
  FileCogIcon,
  FileImageIcon,
  FileTerminalIcon,
  FileTextIcon,
  Folder01Icon,
  MapIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import type { ApiErrorBody, FileEntry } from "@/lib/types";

/** Join path segments below the server's data directory. */
export function joinPath(...parts: string[]) {
  return parts
    .flatMap((part) => part.split("/"))
    .filter(Boolean)
    .join("/");
}

export function parentPath(path: string) {
  const parts = path.split("/").filter(Boolean);
  return parts.slice(0, -1).join("/");
}

export function filesUrl(serverId: number, endpoint = "", params = {}) {
  const query = new URLSearchParams(params).toString();
  return `/v0/servers/${serverId}/files${endpoint}${query ? `?${query}` : ""}`;
}

/** The API's error message, or `fallback` if the body has none. */
export async function errorMessage(response: Response, fallback: string) {
  const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
  return body.error ?? fallback;
}

const sizeFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export function formatSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${sizeFormat.format(value)}\u00a0${units[unit]}`;
}

const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatModified(seconds: number) {
  return dateFormat.format(new Date(seconds * 1000));
}

function extension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

const CONFIG = new Set(["properties", "toml", "cfg", "conf", "ini", "env"]);
const STRUCTURED = new Set(["json", "json5", "yml", "yaml", "mcmeta", "snbt"]);
const TEXT = new Set(["txt", "md", "log", "csv", "xml", "html", "lang"]);
const SCRIPTS = new Set(["sh", "bat", "cmd", "js", "ts", "py", "mcfunction"]);
const ARCHIVES = new Set(["zip", "gz", "tgz", "tar", "xz", "7z", "rar"]);
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "ico"]);

export function iconFor(entry: FileEntry): IconSvgElement {
  if (entry.kind === "directory") {
    return Folder01Icon;
  }
  const ext = extension(entry.name);
  if (CONFIG.has(ext)) return FileCogIcon;
  if (STRUCTURED.has(ext)) return FileBracesIcon;
  if (TEXT.has(ext)) return FileTextIcon;
  if (SCRIPTS.has(ext)) return FileTerminalIcon;
  if (ARCHIVES.has(ext)) return FileArchiveIcon;
  if (IMAGES.has(ext)) return FileImageIcon;
  if (ext === "jar") return FileBoxIcon;
  if (ext === "mca" || ext === "mcr") return MapIcon;
  if (ext === "dat" || ext === "nbt" || ext === "dat_old") return DatabaseIcon;
  return File01Icon;
}

/**
 * Whether clicking the file should open the editor rather than download it.
 * Files without an extension (e.g. `.rcon-cli.env`-like dotfiles) are tried as
 * text; the API refuses binary files anyway.
 */
export function opensInEditor(entry: FileEntry) {
  if (entry.kind !== "file") {
    return false;
  }
  const ext = extension(entry.name);
  return (
    ext === "" ||
    CONFIG.has(ext) ||
    STRUCTURED.has(ext) ||
    TEXT.has(ext) ||
    SCRIPTS.has(ext)
  );
}

/** Validate a single file or folder name typed by the user. */
export function nameError(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name.";
  if (trimmed === "." || trimmed === "..") return "Choose a different name.";
  if (trimmed.includes("/")) return "Names cannot contain “/”.";
  if (trimmed.length > 255) return "Names can be at most 255 characters.";
  return null;
}
