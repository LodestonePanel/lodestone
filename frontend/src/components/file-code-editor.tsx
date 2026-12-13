"use client";

import Editor from "@monaco-editor/react";
import { monaco } from "@/lib/monaco";

export type FileLanguage =
  | "plaintext"
  | "properties"
  | "toml"
  | "json"
  | "yaml"
  | "shell"
  | "dockerfile";

monaco.editor.defineTheme("lodestone-file", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "71717a" },
    { token: "string", foreground: "bef264" },
    { token: "number", foreground: "93c5fd" },
    { token: "keyword", foreground: "c4b5fd" },
  ],
  colors: {
    "editor.background": "#1c1c1f",
    "editor.foreground": "#fafafa",
    "editorLineNumber.foreground": "#71717a",
    "editor.lineHighlightBackground": "#ffffff0d",
    "editorCursor.foreground": "#fafafa",
    "editorWidget.background": "#27272a",
  },
});

export function FileCodeEditor({
  value,
  onChange,
  language,
}: {
  value: string;
  onChange: (value: string) => void;
  language: FileLanguage;
}) {
  return (
    <Editor
      height="65vh"
      language={language}
      theme="lodestone-file"
      value={value}
      onChange={(next) => onChange(next ?? "")}
      options={{
        fontFamily: "JetBrains Mono Variable, monospace",
        fontSize: 13,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        lineNumbersMinChars: 3,
        padding: { top: 12 },
        tabSize: 2,
        wordWrap: "on",
      }}
    />
  );
}
