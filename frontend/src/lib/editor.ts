import { joinPath } from "@/lib/files";

export function editorBase(serverId: number) {
  return `/dashboard/servers/${serverId}/files`;
}

/** Build an editor URL. Each segment is encoded so spaces, `#` and `?` work. */
export function fileHref(serverId: number, path: string) {
  const segments = joinPath(path)
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment));
  return `${editorBase(serverId)}/${segments.join("/")}`;
}

/**
 * Catch-all params arrive still percent-encoded (`a%20b.txt`), so decode each
 * segment before joining, and reject paths the backend would refuse anyway.
 */
export function filePathFromParams(segments: string[] | undefined) {
  if (!segments?.length) return null;
  let decoded: string[];
  try {
    decoded = segments.map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }
  const parts = decoded.flatMap((segment) => segment.split("/"));
  const path = joinPath(...parts);
  if (
    !path ||
    parts.some(
      (part) =>
        part === ".." ||
        Array.from(part).some((char) => char.charCodeAt(0) < 32),
    )
  ) {
    return null;
  }
  return path;
}

export function fileName(path: string) {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

export function parentOf(path: string) {
  const parts = path.split("/").filter(Boolean);
  return parts.slice(0, -1).join("/");
}
