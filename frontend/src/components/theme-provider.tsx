"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

/** `grey` is the original panel palette; `black` is the pitch-black obsidian one. */
export type Theme = "grey" | "black";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "lodestone:theme";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Always start as grey on both server and client so hydration matches. The
  // saved preference is applied after mount via the first effect below.
  const [theme, setThemeState] = useState<Theme>("grey");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      // `gray` was the old neutral option — it is now replaced by `black`.
      if (saved === "black" || saved === "gray") setThemeState("black");
      else if (saved === "grey") setThemeState("grey");
    } catch {
      // Storage can be disabled; the in-memory theme still works.
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("theme-black", theme === "black");
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next = current === "grey" ? "black" : "grey";
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage failures.
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
