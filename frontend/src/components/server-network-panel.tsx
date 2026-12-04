"use client";

import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Copy01Icon,
  LockIcon,
  PlusIcon,
  TrashIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Globe } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
import type { Server } from "@/lib/types";

/** Ports shown on a single page before pagination kicks in. */
const PAGE_SIZE = 10;

type NetworkEntry = {
  id: number;
  port: number;
  note: string;
};

function isEntry(value: unknown): value is NetworkEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<NetworkEntry>;
  return (
    typeof entry.id === "number" &&
    typeof entry.port === "number" &&
    typeof entry.note === "string"
  );
}

function formatAddress(host: string, port: number): string {
  return `${host}:${port}`;
}

function storageKey(serverId: number): string {
  return `lodestone:network:${serverId}`;
}

/**
 * Lists the ports a server listens on. The port list is the main content of the
 * page; each row carries an editable note (for example a domain) so it stays
 * clear what a port is for. New ports are added from the header button.
 */
export function ServerNetworkPanel({
  server,
  canManage,
}: {
  server: Server;
  canManage: boolean;
}) {
  const isPrivate = server.exposure === "private";
  const privateHost = "127.0.0.1";

  const [host, setHost] = useState(isPrivate ? privateHost : "localhost");
  const [entries, setEntries] = useState<NetworkEntry[]>(() => [
    { id: server.port, port: server.port, note: "" },
  ]);
  const [hydrated, setHydrated] = useState(false);
  const [page, setPage] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newPort, setNewPort] = useState("");
  const [newNote, setNewNote] = useState("");
  const key = storageKey(server.id);

  // Resolve the reachable host and restore any saved ports/notes on the client.
  useEffect(() => {
    if (!isPrivate) {
      setHost(window.location.hostname || "localhost");
    }

    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        const stored = Array.isArray(parsed) ? parsed.filter(isEntry) : [];
        if (stored.length > 0) setEntries(stored);
      }
    } catch {
      // Storage can be unavailable (private mode); fall back to defaults.
    }

    setHydrated(true);
  }, [isPrivate, key]);

  // Persist ports and notes locally so they survive navigation.
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(entries));
    } catch {
      // Ignore storage failures.
    }
  }, [entries, hydrated, key]);

  const pageCount = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = useMemo(
    () => entries.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE),
    [entries, safePage],
  );

  function addEntry() {
    const port = Number(newPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      toast.error("Enter a port between 1 and 65535.");
      return;
    }
    if (entries.some((entry) => entry.port === port)) {
      toast.error("That port is already listed.");
      return;
    }

    const next = [...entries, { id: Date.now(), port, note: newNote.trim() }];
    setEntries(next);
    setPage(Math.floor((next.length - 1) / PAGE_SIZE));
    setNewPort("");
    setNewNote("");
    setDialogOpen(false);
    toast.success(`Added port ${port}.`);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    addEntry();
  }

  function removeEntry(id: number) {
    setEntries((current) => current.filter((entry) => entry.id !== id));
  }

  function updateNote(id: number, note: string) {
    setEntries((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, note } : entry)),
    );
  }

  async function copyAddress(port: number) {
    try {
      await navigator.clipboard.writeText(formatAddress(host, port));
      toast.success("Address copied.");
    } catch {
      toast.error("Could not copy the address.");
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-[-0.03em]">Network</h1>
          <p className="max-w-prose text-sm text-muted-foreground">
            Every port this server listens on. Attach a note to a port to
            remember what it is for, for example a domain.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setDialogOpen(true)}
          disabled={!canManage}
          title={canManage ? undefined : "Only admins can add ports"}
        >
          <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
          Add port
        </Button>
      </header>

      <section
        aria-labelledby="ports-heading"
        className="overflow-hidden rounded-xl border bg-card shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <h2
              id="ports-heading"
              className="text-sm font-medium tracking-tight"
            >
              Ports
            </h2>
            <Badge variant="secondary">{entries.length}</Badge>
          </div>
          <Badge variant={isPrivate ? "secondary" : "outline"}>
            {isPrivate ? <HugeiconsIcon icon={LockIcon} /> : <Globe />}
            {isPrivate ? "Private" : "Public"}
          </Badge>
        </div>

        {visible.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            No ports yet. Add one to get started.
          </p>
        ) : (
          <ul className="divide-y">
            {visible.map((entry) => {
              const address = formatAddress(host, entry.port);
              return (
                <li
                  key={entry.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                      <Globe className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-mono text-sm font-medium tabular-nums">
                        {address}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Port {entry.port}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void copyAddress(entry.port)}
                      aria-label={`Copy ${address}`}
                      title="Copy address"
                      className="shrink-0 text-muted-foreground"
                    >
                      <HugeiconsIcon icon={Copy01Icon} />
                    </Button>
                  </div>

                  <div className="flex items-center gap-2 sm:w-[22rem]">
                    <Input
                      value={entry.note}
                      onChange={(event) =>
                        updateNote(entry.id, event.target.value)
                      }
                      placeholder="Add a note, e.g. play.example.com"
                      aria-label={`Note for ${address}`}
                      className="h-8"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => removeEntry(entry.id)}
                      aria-label={`Remove ${address}`}
                      title="Remove port"
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <HugeiconsIcon icon={TrashIcon} />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {pageCount > 1 && (
          <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5">
            <p className="text-xs text-muted-foreground">
              Page {safePage + 1} of {pageCount}
            </p>
            <div className="flex gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage((current) => Math.max(0, current - 1))}
                disabled={safePage === 0}
              >
                <HugeiconsIcon
                  icon={ArrowLeft01Icon}
                  data-icon="inline-start"
                />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setPage((current) => Math.min(pageCount - 1, current + 1))
                }
                disabled={safePage >= pageCount - 1}
              >
                Next
                <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
              </Button>
            </div>
          </div>
        )}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSubmit} className="contents">
            <DialogHeader>
              <DialogTitle>Add port</DialogTitle>
              <DialogDescription>
                Add another port this server listens on. Notes are a good place
                to record what the port is for, such as a domain.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <label
                  htmlFor="new-port"
                  className="text-xs font-medium text-foreground"
                >
                  Port
                </label>
                <Input
                  id="new-port"
                  value={newPort}
                  onChange={(event) => setNewPort(event.target.value)}
                  placeholder="25566"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </div>
              <div className="grid gap-1.5">
                <label
                  htmlFor="new-port-note"
                  className="text-xs font-medium text-foreground"
                >
                  Note <span className="text-muted-foreground">(optional)</span>
                </label>
                <Input
                  id="new-port-note"
                  value={newNote}
                  onChange={(event) => setNewNote(event.target.value)}
                  placeholder="play.example.com"
                  autoComplete="off"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!newPort.trim()}>
                <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
                Add port
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
