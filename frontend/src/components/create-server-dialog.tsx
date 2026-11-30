"use client";

import { LoaderCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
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

export type CreateMode = "minecraft" | "docker" | "blank";

const copy: Record<
  CreateMode,
  { title: string; description: string; action: string }
> = {
  minecraft: {
    title: "Create Minecraft server",
    description:
      "Pick software and a port. Your world starts in its own container.",
    action: "Create server",
  },
  docker: {
    title: "Create Docker service",
    description:
      "Run any container image and manage its files and logs from the panel.",
    action: "Create service",
  },
  blank: {
    title: "Create blank project",
    description:
      "Start with an empty project and describe your stack in compose.yaml.",
    action: "Create project",
  },
};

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
  mode: CreateMode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUser: User;
  users: UserSummary[];
};

export function CreateServerDialog({
  mode,
  open,
  onOpenChange,
  currentUser,
  users,
}: CreateServerDialogProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ownerId, setOwnerId] = useState(String(currentUser.id));
  const [software, setSoftware] = useState<ServerSoftware>("vanilla");
  const [image, setImage] = useState("");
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
  const text = copy[mode];

  useEffect(() => {
    if (!open) return;
    const suggestPort = async () => {
      try {
        const response = await fetch("/v0/servers/next-port");
        if (response.ok) {
          const data = (await response.json()) as PortSuggestion;
          setSuggestedPort(data.port);
          setPort((current) => current || String(data.port));
        }
      } catch {
        // Leaving the field empty lets the API pick a port.
      }
    };
    void suggestPort();
  }, [open]);

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setName("");
      setDescription("");
      setOwnerId(String(currentUser.id));
      setSoftware("vanilla");
      setImage("");
      setPort("");
      setSuggestedPort(null);
      setAcceptEula(false);
      setError(null);
      setPending(false);
    }
    onOpenChange(nextOpen);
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
      const response = await fetch("/v0/servers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          owner_id: Number(ownerId),
          software,
          kind: mode,
          ...(mode === "docker" ? { image: image.trim() } : {}),
          ...(mode === "blank" || parsedPort === null
            ? {}
            : { port: parsedPort }),
          accept_eula: mode === "minecraft" ? acceptEula : true,
        }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        throw new Error(body.error ?? "Could not create the service.");
      }

      const { server } = (await response.json()) as ServerResponse;
      if (server.kind && server.kind !== mode) {
        throw new Error(
          "The API is out of date. Restart the backend to use this template.",
        );
      }
      router.push(
        mode === "blank"
          ? `/dashboard/servers/${server.id}/settings`
          : `/dashboard/servers/${server.id}`,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not create the service.",
      );
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form method="post" onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{text.title}</DialogTitle>
            <DialogDescription>{text.description}</DialogDescription>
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
              placeholder={
                mode === "minecraft"
                  ? "Survival"
                  : mode === "docker"
                    ? "My app"
                    : "My project"
              }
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
              placeholder="What is this for?"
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
              Press ⌘/Ctrl+Enter to create.
            </p>
          </div>

          {mode === "minecraft" && (
            <div className="grid gap-2">
              <Label htmlFor="server-software">
                Software
                <RequiredMark />
              </Label>
              <Select
                items={softwareOptions}
                value={software}
                onValueChange={(value) => {
                  if (value !== null) setSoftware(value);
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
          )}

          {mode === "docker" && (
            <div className="grid gap-2">
              <Label htmlFor="server-image">
                Container image
                <RequiredMark />
              </Label>
              <Input
                id="server-image"
                name="image"
                required
                maxLength={256}
                autoComplete="off"
                spellCheck={false}
                placeholder="docker.io/library/nginx:latest"
                value={image}
                onChange={(event) => setImage(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                The image is pulled when the service is created. The panel
                publishes it on the chosen host port.
              </p>
            </div>
          )}

          {mode !== "blank" && (
            <div className="grid gap-2">
              <Label htmlFor="server-port">Host port</Label>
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
              <p
                id="server-port-hint"
                className={cn(
                  "text-xs",
                  parsedPort === "invalid"
                    ? "text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {parsedPort === "invalid"
                  ? `Choose a port between ${MIN_PORT} and ${MAX_PORT}.`
                  : "Leave it empty to use the next free port."}
              </p>
            </div>
          )}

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
                if (value !== null) setOwnerId(value);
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
                You are the only account, so you own this service.
              </p>
            )}
          </div>

          {mode === "minecraft" && (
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
          )}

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
                <HugeiconsIcon
                  icon={LoaderCircleIcon}
                  className="animate-spin"
                  data-icon="inline-start"
                />
              )}
              {text.action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
