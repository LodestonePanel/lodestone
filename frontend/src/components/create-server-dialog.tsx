"use client";

import { Loader2Icon, PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { softwareOptions } from "@/lib/software";
import type {
  ApiErrorBody,
  PortSuggestion,
  ServerResponse,
  ServerSoftware,
  User,
  UserSummary,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const MIN_PORT = 1024;
const MAX_PORT = 65535;

/** `null` when the field is empty (the API then picks a port). */
function parsePort(value: string): number | null | "invalid" {
  if (!value.trim()) {
    return null;
  }
  const port = Number(value);
  return Number.isInteger(port) && port >= MIN_PORT && port <= MAX_PORT
    ? port
    : "invalid";
}

type CreateServerDialogProps = {
  currentUser: User;
  users: UserSummary[];
};

export function CreateServerDialog({
  currentUser,
  users,
}: CreateServerDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ownerId, setOwnerId] = useState(String(currentUser.id));
  const [software, setSoftware] = useState<ServerSoftware>("vanilla");
  const [port, setPort] = useState("");
  const [suggestedPort, setSuggestedPort] = useState<number | null>(null);
  const [acceptEula, setAcceptEula] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const focusError = useCallback(
    (node: HTMLElement | null) => node?.focus(),
    [],
  );

  const owners = users.map((user) => ({
    value: String(user.id),
    label:
      user.id === currentUser.id ? `${user.username} (you)` : user.username,
  }));

  const parsedPort = parsePort(port);

  async function suggestPort() {
    try {
      const response = await fetch("/v1/servers/next-port");
      if (response.ok) {
        const data = (await response.json()) as PortSuggestion;
        setSuggestedPort(data.port);
        // Prefill unless the user already typed a port.
        setPort((current) => current || String(data.port));
      }
    } catch {
      // Leaving the field empty lets the API pick a port.
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      void suggestPort();
    } else {
      setName("");
      setDescription("");
      setOwnerId(String(currentUser.id));
      setSoftware("vanilla");
      setPort("");
      setSuggestedPort(null);
      setAcceptEula(false);
      setError(null);
      setPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (parsedPort === "invalid") {
      setError(`Choose a port between ${MIN_PORT} and ${MAX_PORT}.`);
      return;
    }
    setError(null);
    setPending(true);

    try {
      const response = await fetch("/v1/servers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          owner_id: Number(ownerId),
          software,
          ...(parsedPort === null ? {} : { port: parsedPort }),
          accept_eula: acceptEula,
        }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        throw new Error(body.error ?? "Could not create the server.");
      }

      const { server } = (await response.json()) as ServerResponse;
      router.push(`/dashboard/servers/${server.id}`);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create the server.",
      );
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create server
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create server</DialogTitle>
            <DialogDescription>
              Pick software and a port. The server starts in its own container
              as soon as you create it.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label htmlFor="server-name">
              Name
              <RequiredMark />
            </Label>
            <Input
              id="server-name"
              name="name"
              required
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
              placeholder="Survival"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="server-description">Description</Label>
            <Textarea
              id="server-description"
              name="description"
              maxLength={500}
              placeholder="What is this server for?"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <p className="text-xs text-muted-foreground">
              Press ⌘/Ctrl+Enter to create the server.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <div className="grid gap-2">
              <Label htmlFor="server-software">
                Software
                <RequiredMark />
              </Label>
              <Select
                items={softwareOptions}
                value={software}
                onValueChange={(value) => {
                  if (value !== null) {
                    setSoftware(value);
                  }
                }}
              >
                <SelectTrigger id="server-software" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {softwareOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <span className="flex flex-col">
                        <span>{option.label}</span>
                        <span className="text-xs text-muted-foreground">
                          {option.description}
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="server-port">Port</Label>
              <Input
                id="server-port"
                name="port"
                type="number"
                inputMode="numeric"
                min={MIN_PORT}
                max={MAX_PORT}
                placeholder={suggestedPort ? String(suggestedPort) : "Auto"}
                value={port}
                onChange={(event) => setPort(event.target.value)}
                aria-invalid={parsedPort === "invalid" || undefined}
                aria-describedby="server-port-hint"
              />
            </div>
            <p
              id="server-port-hint"
              className={cn(
                "-mt-2 text-xs sm:col-span-2",
                parsedPort === "invalid"
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
            >
              {parsedPort === "invalid"
                ? `Choose a port between ${MIN_PORT} and ${MAX_PORT}.`
                : "Players join on this port. Leave it empty to use the next free one."}
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="server-owner">
              Owner
              <RequiredMark />
            </Label>
            <Select
              items={owners}
              value={ownerId}
              disabled={owners.length === 1}
              onValueChange={(value) => {
                if (value !== null) {
                  setOwnerId(value);
                }
              }}
            >
              <SelectTrigger id="server-owner" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {owners.map((owner) => (
                  <SelectItem key={owner.value} value={owner.value}>
                    {owner.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {owners.length === 1 && (
              <p className="text-xs text-muted-foreground">
                You are the only account, so you own this server.
              </p>
            )}
          </div>

          <Label className="items-start font-normal leading-snug">
            <Checkbox
              checked={acceptEula}
              onCheckedChange={(checked) => setAcceptEula(checked)}
              className="mt-0.5"
            />
            <span>
              I accept the{" "}
              <a
                href="https://aka.ms/MinecraftEULA"
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-3"
              >
                Minecraft EULA
              </a>{" "}
              for this server.
              <RequiredMark />
            </span>
          </Label>

          {error && (
            <p
              role="alert"
              aria-live="polite"
              tabIndex={-1}
              ref={focusError}
              className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none"
            >
              {error}
            </p>
          )}

          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending && (
                <Loader2Icon
                  className="animate-spin"
                  data-icon="inline-start"
                />
              )}
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
