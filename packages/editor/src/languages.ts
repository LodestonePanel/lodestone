import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import { StreamLanguage } from "@codemirror/language";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import type { Extension } from "@codemirror/state";
import { skriptLanguage } from "./skript";

export type EditorLanguage =
  | "yaml"
  | "json"
  | "properties"
  | "toml"
  | "skript"
  | "text";

export type LanguageMatch = {
  language: EditorLanguage;
  extensions: Extension[];
};

function extensionOf(path: string) {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/**
 * `.conf` files are not one syntax. Look at the first meaningful lines and
 * pick the closest match rather than guessing from the extension alone.
 */
function detectConfiguration(content: string): EditorLanguage {
  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && !line.startsWith("!"))
    .slice(0, 40);

  if (lines.length === 0) return "text";
  if (lines.some((line) => /^\[[^\]]+\]\s*$/.test(line))) {
    return "properties";
  }
  if (lines.some((line) => /^[^{}[\s][^:=]*[=:]/.test(line))) {
    return "properties";
  }
  if (lines.some((line) => /^\s*-\s|\S:\s/.test(line))) {
    return "yaml";
  }
  if (/^\s*[{[]/.test(lines[0])) {
    return "json";
  }
  return "text";
}

/** Choose the CodeMirror language extensions for a server file. */
export function languageForPath(path: string, content = ""): LanguageMatch {
  const ext = extensionOf(path);
  switch (ext) {
    case "yml":
    case "yaml":
      return { language: "yaml", extensions: [yaml()] };
    case "json":
    case "mcmeta":
      return { language: "json", extensions: [json()] };
    case "properties":
      return {
        language: "properties",
        extensions: [StreamLanguage.define(properties)],
      };
    case "toml":
      return { language: "toml", extensions: [StreamLanguage.define(toml)] };
    case "sk":
      return { language: "skript", extensions: [skriptLanguage] };
    case "conf":
    case "cfg":
    case "ini":
    case "env": {
      const detected = detectConfiguration(content);
      if (detected === "yaml") {
        return { language: "yaml", extensions: [yaml()] };
      }
      if (detected === "json") {
        return { language: "json", extensions: [json()] };
      }
      if (detected === "properties") {
        return {
          language: "properties",
          extensions: [StreamLanguage.define(properties)],
        };
      }
      return { language: "text", extensions: [] };
    }
    default:
      return { language: "text", extensions: [] };
  }
}
