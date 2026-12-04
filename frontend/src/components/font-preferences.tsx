"use client";

import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

const STORAGE_KEY = "lodestone-fonts";
const MONO =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

/** Fonts offered in user settings. `cssVar` is read from the root layout. */
export const FONT_OPTIONS = [
  { id: "mono", label: "Monospace default", value: MONO },
  { id: "jetbrains", label: "JetBrains Mono", cssVar: "--font-jetbrains-mono" },
  { id: "inter", label: "Inter", cssVar: "--font-inter" },
  {
    id: "system",
    label: "System UI",
    value: "system-ui, -apple-system, sans-serif",
  },
  { id: "serif", label: "Serif", value: "Georgia, 'Times New Roman', serif" },
] as const;

export type FontId = (typeof FONT_OPTIONS)[number]["id"];

export function isFontId(value: unknown): value is FontId {
  return FONT_OPTIONS.some((option) => option.id === value);
}

function fontStack(id: FontId) {
  const option = FONT_OPTIONS.find((item) => item.id === id);
  if (!option) return MONO;
  if ("value" in option) return option.value;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(option.cssVar)
    .trim();
  return value || MONO;
}

type FontPreferences = {
  editorFont: string;
  consoleFont: string;
  editorFontId: FontId;
  consoleFontId: FontId;
  setEditorFontId: (id: FontId) => void;
  setConsoleFontId: (id: FontId) => void;
};

const FontPreferencesContext = createContext<FontPreferences | null>(null);

/**
 * Per-browser font choices for the code editor and the console. Like the
 * theme, preferences are applied before use and never read during rendering,
 * so pages stay statically prerenderable under Cache Components.
 */
export function FontPreferencesProvider({ children }: { children: ReactNode }) {
  const [editorFontId, setEditorId] = useState<FontId>("mono");
  const [consoleFontId, setConsoleId] = useState<FontId>("mono");
  const [editorFont, setEditorStack] = useState(MONO);
  const [consoleFont, setConsoleStack] = useState(MONO);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Record<string, unknown>;
      if (isFontId(saved.editor)) setEditorId(saved.editor);
      if (isFontId(saved.console)) setConsoleId(saved.console);
    } catch {
      // Storage can be unavailable; the defaults still apply.
    }
  }, []);

  useEffect(() => {
    const stack = fontStack(editorFontId);
    setEditorStack(stack);
    document.documentElement.style.setProperty("--font-editor", stack);
  }, [editorFontId]);

  useEffect(() => {
    const stack = fontStack(consoleFontId);
    setConsoleStack(stack);
    document.documentElement.style.setProperty("--font-console", stack);
  }, [consoleFontId]);

  const persist = useCallback((next: { editor: FontId; console: FontId }) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // The choice still applies to this browser session.
    }
  }, []);

  const setEditorFontId = useCallback(
    (id: FontId) => {
      setEditorId(id);
      persist({ editor: id, console: consoleFontId });
    },
    [consoleFontId, persist],
  );

  const setConsoleFontId = useCallback(
    (id: FontId) => {
      setConsoleId(id);
      persist({ editor: editorFontId, console: id });
    },
    [editorFontId, persist],
  );

  const value = useMemo(
    () => ({
      editorFont,
      consoleFont,
      editorFontId,
      consoleFontId,
      setEditorFontId,
      setConsoleFontId,
    }),
    [
      editorFont,
      consoleFont,
      editorFontId,
      consoleFontId,
      setEditorFontId,
      setConsoleFontId,
    ],
  );

  return (
    <FontPreferencesContext value={value}>{children}</FontPreferencesContext>
  );
}

export function useFontPreferences() {
  const context = use(FontPreferencesContext);
  if (!context) {
    throw new Error(
      "useFontPreferences must be used inside <FontPreferencesProvider>.",
    );
  }
  return context;
}
