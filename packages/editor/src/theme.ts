import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

export type EditorThemeMode = "light" | "dark";

const light = HighlightStyle.define([
  { tag: t.comment, color: "#78716c", fontStyle: "italic" },
  { tag: [t.keyword, t.modifier], color: "#9a3412", fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: "#15803d" },
  { tag: [t.number, t.bool, t.null], color: "#a16207" },
  { tag: [t.propertyName, t.attributeName], color: "#1d4ed8" },
  { tag: [t.typeName, t.className, t.namespace], color: "#7c3aed" },
  { tag: [t.variableName, t.definition(t.variableName)], color: "#0f172a" },
  { tag: [t.function(t.variableName), t.macroName], color: "#0e7490" },
  { tag: t.heading, color: "#9a3412", fontWeight: "600" },
  { tag: t.invalid, color: "#dc2626" },
]);

const dark = HighlightStyle.define([
  { tag: t.comment, color: "#a8a29e", fontStyle: "italic" },
  { tag: [t.keyword, t.modifier], color: "#fca5a5", fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: "#86efac" },
  { tag: [t.number, t.bool, t.null], color: "#fcd34d" },
  { tag: [t.propertyName, t.attributeName], color: "#93c5fd" },
  { tag: [t.typeName, t.className, t.namespace], color: "#c4b5fd" },
  { tag: [t.variableName, t.definition(t.variableName)], color: "#f5f5f4" },
  { tag: [t.function(t.variableName), t.macroName], color: "#67e8f9" },
  { tag: t.heading, color: "#fdba74", fontWeight: "600" },
  { tag: t.invalid, color: "#f87171" },
]);

/**
 * Granite's CodeMirror theme reads the app's CSS variables so it follows the
 * same light/dark tokens as the rest of the dashboard.
 */
export function graniteTheme(mode: EditorThemeMode): Extension[] {
  const isDark = mode === "dark";
  return [
    EditorView.theme(
      {
        "&": {
          height: "100%",
          color: "var(--foreground)",
          backgroundColor: "var(--background)",
        },
        "&.cm-focused": { outline: "none" },
        "&, .cm-scroller, .cm-content, .cm-gutters, .cm-line": {
          fontFamily:
            "var(--font-jetbrains-mono), var(--font-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontVariantLigatures: "none",
          fontSize: "0.8125rem",
          lineHeight: "1.6",
        },
        ".cm-content": { caretColor: "var(--granite-clay)" },
        ".cm-cursor, .cm-dropCursor": {
          borderLeftColor: "var(--granite-clay)",
        },
        ".cm-gutters": {
          backgroundColor: "var(--muted)",
          color: "var(--muted-foreground)",
          borderRight: "1px solid var(--border)",
          fontVariantNumeric: "tabular-nums",
        },
        ".cm-lineNumbers .cm-gutterElement": { padding: "0 0.75rem 0 1rem" },
        ".cm-activeLine": {
          backgroundColor:
            "color-mix(in oklab, var(--accent) 55%, transparent)",
        },
        ".cm-activeLineGutter": {
          backgroundColor:
            "color-mix(in oklab, var(--accent) 80%, transparent)",
          color: "var(--foreground)",
        },
        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection":
          {
            backgroundColor:
              "color-mix(in oklab, var(--ring) 40%, transparent) !important",
          },
        ".cm-foldPlaceholder": {
          backgroundColor: "var(--muted)",
          border: "1px solid var(--border)",
          color: "var(--muted-foreground)",
          padding: "0 0.35rem",
        },
        ".cm-matchingBracket": {
          backgroundColor:
            "color-mix(in oklab, var(--granite-clay) 30%, transparent)",
          outline: "1px solid var(--granite-clay)",
        },
        ".cm-panels": {
          backgroundColor: "var(--card)",
          color: "var(--card-foreground)",
          borderBottom: "1px solid var(--border)",
        },
        ".cm-panel.cm-search input, .cm-panel.cm-search button": {
          color: "var(--foreground)",
          backgroundColor: "var(--background)",
          border: "1px solid var(--border)",
          borderRadius: "0.375rem",
          padding: "0.2rem 0.4rem",
        },
        ".cm-tooltip": {
          backgroundColor: "var(--popover)",
          color: "var(--popover-foreground)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
        },
        ".cm-tooltipAutocomplete .cm-completionLabel": {
          fontFamily: "var(--font-mono)",
        },
        ".cm-diagnostic": {
          padding: "0.35rem 0.5rem",
          borderLeft: "3px solid var(--destructive)",
        },
        ".cm-diagnostic-warning": {
          borderLeftColor: "#d97706",
        },
        ".cm-lintRange-error": {
          backgroundImage: "none",
          textDecoration: "underline wavy var(--destructive)",
        },
        ".cm-lintRange-warning": {
          backgroundImage: "none",
          textDecoration: "underline wavy #d97706",
        },
      },
      { dark: isDark },
    ),
    syntaxHighlighting(isDark ? dark : light),
  ];
}
