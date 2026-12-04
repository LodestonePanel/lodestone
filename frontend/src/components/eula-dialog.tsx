"use client";

import { FileTextIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** Confirm the Minecraft EULA the first time a server is started. */
export function EulaDialog({
  open,
  onOpenChange,
  serverName,
  onAccept,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverName?: string;
  onAccept: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <span className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
            <HugeiconsIcon icon={FileTextIcon} className="size-5" />
          </span>
          <DialogTitle className="mt-2">Accept the Minecraft EULA</DialogTitle>
          <DialogDescription>
            Before starting{" "}
            {serverName ? <strong>{serverName}</strong> : "this server"}, you
            must agree to the{" "}
            <a
              href="https://aka.ms/MinecraftEULA"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-3"
            >
              Minecraft End User License Agreement
            </a>
            . This server runs software provided by Mojang Studios.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onAccept}>I accept and start</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
