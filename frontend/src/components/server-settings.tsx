"use client";

import { Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { ServerAvatar } from "@/components/server-avatar";
import { Button } from "@/components/ui/button";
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
import { errorMessage } from "@/lib/files";
import type { Server, UserSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const MIN_PORT = 1024;
const MAX_PORT = 65535;

type IconChoice = Server["icon"];

export function ServerSettings({
  server,
  users,
  canManage,
}: {
  server: Server;
  users: UserSummary[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description);
  const [port, setPort] = useState(String(server.port));
  const [ownerId, setOwnerId] = useState(String(server.owner.id));
  const [icon, setIcon] = useState<IconChoice>(server.icon);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const portRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const ownerItems = users.map((user) => ({
    value: String(user.id),
    label:
      user.id === server.owner.id
        ? `${user.username} (current)`
        : user.username,
  }));

  function fail(message: string, focus?: "name" | "port") {
    setError(message);
    if (focus === "name") nameRef.current?.focus();
    else if (focus === "port") portRef.current?.focus();
    else errorRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) {
      fail("Only the owner can change server settings.");
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      fail("Enter a server name.", "name");
      return;
    }
    const parsedPort = Number(port);
    if (
      !Number.isInteger(parsedPort) ||
      parsedPort < MIN_PORT ||
      parsedPort > MAX_PORT
    ) {
      fail(`Choose a port between ${MIN_PORT} and ${MAX_PORT}.`, "port");
      return;
    }

    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/v1/servers/${server.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          description: description.trim(),
          port: parsedPort,
          owner_id: Number(ownerId),
          icon,
        }),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not save the settings."),
        );
      }
      toast.success("Server settings saved");
      router.refresh();
    } catch (cause) {
      fail(
        cause instanceof Error ? cause.message : "Could not save the settings.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="settings-heading" className="max-w-2xl">
      <h2
        id="settings-heading"
        className="text-lg font-medium tracking-[-0.02em]"
      >
        Settings
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Change how this server appears and who owns it.
      </p>

      {!canManage && (
        <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          Only the owner can change these settings.
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-5 grid gap-5">
        <div className="grid gap-2">
          <Label htmlFor="settings-name">Name</Label>
          <Input
            ref={nameRef}
            id="settings-name"
            name="name"
            required
            maxLength={64}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={!canManage}
            aria-invalid={error !== null && !name.trim()}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="settings-description">Description</Label>
          <Textarea
            id="settings-description"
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
            disabled={!canManage}
          />
          <p className="text-xs text-muted-foreground">
            Press ⌘/Ctrl+Enter to save.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="settings-port">Port</Label>
            <Input
              ref={portRef}
              id="settings-port"
              name="port"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              value={port}
              onChange={(event) => setPort(event.target.value)}
              disabled={!canManage}
              aria-invalid={
                error !== null &&
                (Number(port) < MIN_PORT || Number(port) > MAX_PORT)
              }
            />
            <p className="text-xs text-muted-foreground">
              A changed port takes effect when the container is recreated.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="settings-owner">Owner</Label>
            <Select
              items={ownerItems}
              value={ownerId}
              onValueChange={(value) => value !== null && setOwnerId(value)}
              disabled={!canManage}
            >
              <SelectTrigger id="settings-owner" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ownerItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <fieldset disabled={!canManage} className="grid gap-2">
          <legend className="text-sm font-medium">Server icon</legend>
          <div className="grid grid-cols-2 gap-3">
            {(["letter", "logo"] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                aria-pressed={icon === choice}
                onClick={() => setIcon(choice)}
                className={cn(
                  "flex min-h-16 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50",
                  icon === choice &&
                    "border-[var(--granite-clay)] bg-accent/50",
                )}
              >
                <ServerAvatar name={name} icon={choice} />
                <span className="text-sm font-medium">
                  {choice === "letter" ? "First letter" : "Lodestone logo"}
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        {error && (
          <p
            ref={errorRef}
            role="alert"
            tabIndex={-1}
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none"
          >
            {error}
          </p>
        )}
        <p aria-live="polite" className="sr-only">
          {pending ? "Saving settings" : ""}
        </p>

        <div>
          <Button type="submit" disabled={!canManage || pending}>
            {pending && (
              <Loader2Icon
                className="animate-spin motion-reduce:animate-none"
                data-icon="inline-start"
              />
            )}
            Save settings
          </Button>
        </div>
      </form>
    </section>
  );
}
