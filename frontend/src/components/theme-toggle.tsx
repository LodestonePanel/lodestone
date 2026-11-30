"use client";

import { MoonIcon, Sun01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Switches the panel between light and dark. */
export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const label =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={label}
          />
        }
      >
        {/* Shown via CSS so the icon matches the pre-hydration theme. */}
        <HugeiconsIcon
          icon={Sun01Icon}
          aria-hidden
          className="hidden dark:block"
        />
        <HugeiconsIcon
          icon={MoonIcon}
          aria-hidden
          className="block dark:hidden"
        />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
