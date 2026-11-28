import type { Diagnostic } from "@codemirror/lint";
import Ajv, { type ValidateFunction } from "ajv";
import { parseDocument } from "yaml";
import { languageForPath } from "./languages";

const ajv = new Ajv({ allErrors: true, strict: false });
const schemas: Array<{ pattern: RegExp; validate: ValidateFunction }> = [];

/** Register an optional JSON schema for a set of config files. */
export function registerJsonSchema(pattern: string, schema: object) {
  const source = pattern
    .split("")
    .map((char) => {
      if (char === "*") return ".*";
      return /[\\^$+?.()|[\]{}]/.test(char) ? `\\${char}` : char;
    })
    .join("");
  schemas.push({
    pattern: new RegExp(`^${source}$`),
    validate: ajv.compile(schema),
  });
}

function jsonOffset(content: string, message: string) {
  const byPosition = /position (\d+)/.exec(message);
  if (byPosition) return Math.min(Number(byPosition[1]), content.length);
  const byLine = /line (\d+) column (\d+)/.exec(message);
  if (byLine) {
    const line = Math.max(1, Number(byLine[1]));
    const column = Math.max(1, Number(byLine[2]));
    const start = content
      .split("\n")
      .slice(0, line - 1)
      .reduce((total, part) => total + part.length + 1, 0);
    return Math.min(start + column - 1, content.length);
  }
  return Math.max(0, content.length - 1);
}

/** Best-effort position for an Ajv instance path in the original text. */
function pointerOffset(content: string, pointer: string) {
  let offset = 0;
  for (const raw of pointer.split("/").filter(Boolean)) {
    const token = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    const quoted = content.indexOf(`"${token}"`, offset);
    if (quoted >= 0) {
      offset = quoted;
      continue;
    }
    const bracket = content.indexOf("[", offset);
    if (bracket >= 0 && /^\d+$/.test(token)) {
      offset = bracket + 1;
      for (let index = 0; index < Number(token); index += 1) {
        const next = content.indexOf(",", offset);
        offset = next < 0 ? content.length : next + 1;
      }
      offset = content.indexOf(":", offset);
      if (offset < 0) offset = content.length;
    }
  }
  return Math.min(Math.max(offset, 0), content.length);
}

function yamlDiagnostics(content: string): Diagnostic[] {
  const document = parseDocument(content, { prettyErrors: false });
  return document.errors.map((error) => {
    const location = error.linePos?.[0];
    const lineStart = location
      ? content
          .split("\n")
          .slice(0, location.line - 1)
          .reduce((total, part) => total + part.length + 1, 0)
      : 0;
    const from = Math.min(
      content.length,
      lineStart + (location ? Math.max(0, location.col - 1) : 0),
    );
    return {
      from,
      to: Math.min(content.length, from + 1),
      severity: error.name === "YAMLWarning" ? "warning" : "error",
      source: "YAML",
      message: error.message.split("\n")[0] || error.code,
    } satisfies Diagnostic;
  });
}

function jsonDiagnostics(path: string, content: string): Diagnostic[] {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch (cause) {
    const from = jsonOffset(
      content,
      cause instanceof Error ? cause.message : "",
    );
    return [
      {
        from,
        to: Math.min(content.length, from + 1),
        severity: "error",
        source: "JSON",
        message: cause instanceof Error ? cause.message : "Invalid JSON.",
      },
    ];
  }

  const diagnostics: Diagnostic[] = [];
  for (const schema of schemas) {
    if (!schema.pattern.test(path) || schema.validate(value)) continue;
    for (const error of schema.validate.errors ?? []) {
      const from = pointerOffset(content, error.instancePath);
      diagnostics.push({
        from,
        to: Math.min(content.length, from + 1),
        severity: "error",
        source: "JSON schema",
        message: `${error.instancePath || "/"}: ${error.message}`,
      });
    }
  }
  return diagnostics;
}

/** Immediate client-side diagnostics for the languages Granite understands. */
export function diagnosticsFor(path: string, content: string): Diagnostic[] {
  const { language } = languageForPath(path, content);
  if (language === "yaml") return yamlDiagnostics(content);
  if (language === "json") return jsonDiagnostics(path, content);
  return [];
}
