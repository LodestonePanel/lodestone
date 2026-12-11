"use client";

import { Eclipse, Moon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isBlack = theme === "black";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={toggleTheme}
      aria-label={isBlack ? "Switch to grey theme" : "Switch to black theme"}
      title={isBlack ? "Grey theme" : "Black theme"}
      className="text-muted-foreground transition-colors hover:text-foreground"
    >
      <span className="relative grid size-4 place-items-center" aria-hidden>
        <Moon
          className={cn(
            "absolute size-4 transition-all duration-300 ease-out motion-reduce:transition-none",
            isBlack ? "rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100",
          )}
        />
        <Eclipse
          className={cn(
            "absolute size-4 transition-all duration-300 ease-out motion-reduce:transition-none",
            isBlack ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-50 opacity-0",
          )}
        />
      </span>
    </Button>
  );
}
