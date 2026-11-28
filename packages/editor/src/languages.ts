export type EditorLanguage =
  | "yaml"
  | "json"
  | "properties"
  | "toml"
  | "skript"
  | "text";

function extensionOf(path: string) {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** `.conf` files are not one syntax — sniff the first meaningful lines. */
function detectConfiguration(content: string): EditorLanguage {
  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && !line.startsWith("!"))
    .slice(0, 40);

  if (lines.length === 0) return "text";
  if (lines.some((line) => /^\[[^\]]+\]\s*$/.test(line))) return "properties";
  if (lines.some((line) => /^[^{}[\s][^:=]*[=:]/.test(line))) {
    return "properties";
  }
  if (lines.some((line) => /^\s*-\s|\S:\s/.test(line))) return "yaml";
  if (/^\s*[{[]/.test(lines[0])) return "json";
  return "text";
}

/** Choose a syntax for a server file. */
export function languageForPath(path: string, content = ""): EditorLanguage {
  switch (extensionOf(path)) {
    case "yml":
    case "yaml":
      return "yaml";
    case "json":
    case "mcmeta":
      return "json";
    case "properties":
      return "properties";
    case "toml":
      return "toml";
    case "sk":
      return "skript";
    case "conf":
    case "cfg":
    case "ini":
    case "env":
      return detectConfiguration(content);
    default:
      return "text";
  }
}
