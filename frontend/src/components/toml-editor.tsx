"use client";

import Editor from "@monaco-editor/react";
import { monaco } from "@/lib/monaco";

monaco.editor.defineTheme("lodestone", {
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

function CodeEditor({
  value,
  onChange,
  language,
  height,
}: {
  value: string;
  onChange: (value: string) => void;
  language: string;
  height: string;
}) {
  return (
    <Editor
      height={height}
      language={language}
      theme="lodestone"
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
      }}
    />
  );
}

export function TomlEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <CodeEditor
      value={value}
      onChange={onChange}
      language="toml"
      height="520px"
    />
  );
}

export function ShellEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <CodeEditor
      value={value}
      onChange={onChange}
      language="shell"
      height="360px"
    />
  );
}
