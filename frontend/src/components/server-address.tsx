"use client";

import { CheckIcon, CopyIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** The address players join with, using the host the panel is opened on. */
export function ServerAddress({
  port,
  exposure = "public",
}: {
  port: number;
  /** Private servers are only reachable on the panel host itself. */
  exposure?: "public" | "private";
}) {
  const [host, setHost] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setHost(exposure === "private" ? "127.0.0.1" : window.location.hostname);
  }, [exposure]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timeout = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const address = host ? `${host}:${port}` : `:${port}`;

  async function copy() {
    await navigator.clipboard.writeText(address);
    setCopied(true);
  }

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span className="truncate tabular-nums">{address}</span>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={copy}
              disabled={!host}
              aria-label="Copy server address"
              className="text-muted-foreground"
            />
          }
        >
          {copied ? (
            <HugeiconsIcon
              icon={CheckIcon}
              className="text-emerald-600 dark:text-emerald-400"
            />
          ) : (
            <HugeiconsIcon icon={CopyIcon} />
          )}
        </TooltipTrigger>
        <TooltipContent>{copied ? "Copied" : "Copy address"}</TooltipContent>
      </Tooltip>
    </span>
  );
}
