"use client";

import { useEffect, useState } from "react";
import { Boxes, Check, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createServer, getServices } from "@/lib/api";
import type { Service } from "@/lib/types";
import { cn } from "@/lib/utils";

interface CreateServerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

export function CreateServerDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateServerDialogProps) {
  const [services, setServices] = useState<Service[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(null);
    setLoading(true);
    getServices()
      .then((list) => {
        if (!active) return;
        setServices(list);
        setSelected((current) => current || list[0]?.key || "");
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error ? cause.message : "Could not load services.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  async function handleSubmit() {
    setError(null);
    if (!name.trim() || !selected) {
      setError("Give the server a name and pick a service.");
      return;
    }
    setPending(true);
    try {
      await createServer(name.trim(), selected);
      onCreated();
      setName("");
      onOpenChange(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create the server.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="pr-8">
          <DialogTitle>Create a server</DialogTitle>
          <DialogDescription>
            Pick a service, then name your Minecraft server. The panel starts a
            Podman container for it.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          <Label>Service</Label>
          {loading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              Loading services…
            </div>
          ) : (
            <div className="grid gap-2" role="radiogroup" aria-label="Service">
              {services.map((service) => (
                <button
                  key={service.key}
                  type="button"
                  role="radio"
                  aria-checked={selected === service.key}
                  onClick={() => setSelected(service.key)}
                  className={cn(
                    "flex items-center gap-3 rounded-2xl border p-3 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    selected === service.key
                      ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                      : "border-border hover:bg-muted/50",
                  )}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                    <Boxes className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{service.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {service.description || service.software}
                    </span>
                  </span>
                  {selected === service.key && (
                    <Check className="size-4 shrink-0 text-primary" />
                  )}
                </button>
              ))}
              {services.length === 0 && (
                <p className="py-4 text-sm text-muted-foreground">
                  No services available. Create one first.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="server-name">Server name</Label>
          <Input
            id="server-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="My server"
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleSubmit();
            }}
          />
        </div>

        {error && (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={pending || loading}>
            {pending && (
              <Loader2 className="animate-spin motion-reduce:animate-none" />
            )}
            Create server
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
