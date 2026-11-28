import { parseDocument } from "yaml";
import type { EditorLanguage } from "./languages";

export type Diagnostic = {
  /** Character offsets into the document. */
  from: number;
  to: number;
  message: string;
  severity: "error" | "warning";
};

function offsetAt(content: string, line: number, column: number) {
  const lines = content.split("\n");
  let offset = 0;
  for (let i = 0; i < Math.min(line, lines.length); i++) {
    offset += lines[i].length + 1;
  }
  return Math.min(offset + column, content.length);
}

function jsonDiagnostics(content: string): Diagnostic[] {
  try {
    JSON.parse(content);
    return [];
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Invalid JSON";
    const match = /position\s+(\d+)/.exec(message);
    const from = match ? Number(match[1]) : 0;
    return [
      {
        from,
        to: Math.min(from + 1, content.length),
        message,
        severity: "error",
      },
    ];
  }
}

function yamlDiagnostics(content: string): Diagnostic[] {
  try {
    const document = parseDocument(content);
    return document.errors.map((error) => {
      const position = error.linePos?.[0];
      const from = position
        ? offsetAt(content, position.line - 1, position.col - 1)
        : 0;
      return {
        from,
        to: Math.min(from + 1, content.length),
        message: error.message.replace(
          /\s+at line \d+, column \d+:[\s\S]*$/,
          "",
        ),
        severity: "error" as const,
      };
    });
  } catch {
    return [];
  }
}

function configDiagnostics(content: string): Diagnostic[] {
  const issues: Diagnostic[] = [];
  content.split("\n").forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) return;
    const quotes = (trimmed.match(/"/g) ?? []).length;
    if (quotes % 2 !== 0) {
      const from = offsetAt(content, index, line.length);
      issues.push({
        from,
        to: from,
        message: "Unclosed quote",
        severity: "warning",
      });
    }
  });
  return issues;
}

/** Lightweight validation for server config files. */
export function diagnosticsFor(
  content: string,
  language: EditorLanguage,
): Diagnostic[] {
  if (!content.trim()) return [];
  switch (language) {
    case "json":
      return jsonDiagnostics(content);
    case "yaml":
      return yamlDiagnostics(content);
    case "properties":
    case "toml":
      return configDiagnostics(content);
    default:
      return [];
  }
}

export { offsetAt };
