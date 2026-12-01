"use client";

import {
  BlocksIcon,
  ChevronLeftIcon,
  ContainerIcon,
  FileCodeIcon,
  LoaderCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { RequiredMark } from "@/components/required-mark";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
const MIN_MEMORY = 128;
const MAX_MEMORY = 16384;
const MIN_CPU = 1;
const MAX_CPU = 32;
const MIN_PIDS = 64;
const MAX_PIDS = 4096;

export type CreateMode = "minecraft" | "docker" | "blank";

const modes: Array<{
  mode: CreateMode;
  label: string;
  hint: string;
  icon: IconSvgElement;
}> = [
  {
    mode: "minecraft",
    label: "Minecraft server",
    hint: "Vanilla, Paper, Fabric and more",
    icon: BlocksIcon,
  },
  {
    mode: "docker",
    label: "Docker image",
    hint: "Run any container image",
    icon: ContainerIcon,
  },
  {
    mode: "blank",
    label: "Blank",
    hint: "Start with an empty compose.yaml",
    icon: FileCodeIcon,
  },
];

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

/** `null` when the field is empty (the API then picks a default). */
function parseOptionalInt(
  value: string,
  min: number,
  max: number,
): number | null | "invalid" {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : "invalid";
}

function LimitField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  unitHint,
  invalid,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  unitHint: string;
  invalid: boolean;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        placeholder="Default"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-hint`}
      />
      <p
        id={`${id}-hint`}
        className={cn(
          "text-xs",
          invalid ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {invalid
          ? `Enter a whole number from ${min} to ${max}${unitHint}, or leave it empty.`
          : `${min}–${max}${unitHint} · empty uses the default`}
      </p>
    </div>
  );
}

export function CreateServerForm({
  currentUser,
  users,
}: {
  currentUser: User;
  users: UserSummary[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<CreateMode>("minecraft");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ownerId, setOwnerId] = useState(String(currentUser.id));
  const [software, setSoftware] = useState<ServerSoftware>("vanilla");
  const [image, setImage] = useState("");
  const [port, setPort] = useState("");
  const [suggestedPort, setSuggestedPort] = useState<number | null>(null);
  const [acceptEula, setAcceptEula] = useState(false);
  const [memoryMb, setMemoryMb] = useState("");
  const [cpuCores, setCpuCores] = useState("");
  const [pidsLimit, setPidsLimit] = useState("");
  const [validated, setValidated] = useState(false);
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

  const parsedPort = parseOptionalInt(port, MIN_PORT, MAX_PORT);
  const portInvalid = mode !== "blank" && parsedPort === "invalid";
  const parsedMemory = parseOptionalInt(memoryMb, MIN_MEMORY, MAX_MEMORY);
  const parsedCpu = parseOptionalInt(cpuCores, MIN_CPU, MAX_CPU);
  const parsedPids = parseOptionalInt(pidsLimit, MIN_PIDS, MAX_PIDS);
  const text = copy[mode];

  useEffect(() => {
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
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidated(true);
    if (
      portInvalid ||
      parsedMemory === "invalid" ||
      parsedCpu === "invalid" ||
      parsedPids === "invalid"
    ) {
      return;
    }
    if (mode === "minecraft" && !acceptEula) {
      toast.error("Accept the Minecraft EULA to create this server.");
      return;
    }

    setError(null);
    setPending(true);

    try {
      const response = await fetch("/v0/servers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          owner_id: Number(ownerId),
          software,
          kind: mode,
          ...(mode === "docker" ? { image: image.trim() } : {}),
          ...(mode !== "blank" && parsedPort !== null
            ? { port: parsedPort }
            : {}),
          accept_eula: mode === "minecraft" ? acceptEula : true,
          ...(parsedMemory !== null ? { memoryMb: parsedMemory } : {}),
          ...(parsedCpu !== null ? { cpuCores: parsedCpu } : {}),
          ...(parsedPids !== null ? { pidsLimit: parsedPids } : {}),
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
      toast.success("Service created");
      router.push(
        mode === "blank"
          ? `/dashboard/servers/${server.id}/settings`
          : `/dashboard/servers/${server.id}`,
      );
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not create the service.";
      setError(message);
      toast.error(message);
      setPending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <HugeiconsIcon icon={ChevronLeftIcon} className="size-4" />
        Back to servers
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">
        Create a service
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Only administrators can create servers and services.
      </p>

      <form method="post" onSubmit={handleSubmit} className="mt-8 grid gap-5">
        <section className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs sm:p-5">
          <div>
            <h2 className="font-medium">What are you creating?</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Pick the kind of workload for this service.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {modes.map(({ mode: option, label, hint, icon: Icon }) => (
              <Button
                key={option}
                type="button"
                variant="outline"
                aria-pressed={mode === option}
                onClick={() => {
                  setMode(option);
                  setError(null);
                }}
                className={cn(
                  "relative h-auto flex-col items-center gap-2 rounded-xl p-4 text-left",
                  mode === option
                    ? "border-[var(--granite-clay)] bg-[var(--granite-clay)]/5 ring-1 ring-[var(--granite-clay)]/25"
                    : "hover:border-foreground/20",
                )}
              >
                {mode === option && (
                  <span
                    aria-hidden
                    className="absolute top-2.5 right-2.5 size-1.5 rounded-full bg-[var(--granite-clay)]"
                  />
                )}
                <span
                  className={cn(
                    "grid size-10 place-items-center rounded-lg bg-muted/50 text-muted-foreground",
                    mode === option &&
                      "bg-[var(--granite-clay)]/10 text-[var(--granite-clay)]",
                  )}
                >
                  <HugeiconsIcon icon={Icon} className="size-5" />
                </span>
                <span className="font-medium">{label}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {hint}
                </span>
              </Button>
            ))}
          </div>
        </section>

        <section className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs sm:p-5">
          <div>
            <h2 className="font-medium">{text.title}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {text.description}
            </p>
          </div>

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
              rows={4}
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
                aria-invalid={validated && portInvalid ? true : undefined}
                aria-describedby="server-port-hint"
              />
              <p
                id="server-port-hint"
                className={cn(
                  "text-xs",
                  validated && portInvalid
                    ? "text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {validated && portInvalid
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
                onCheckedChange={(checked) => setAcceptEula(checked === true)}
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
        </section>

        <section className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs sm:p-5">
          <div>
            <h2 className="font-medium">Resource limits</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Optional. Leave a field empty to use the runtime defaults for this
              service.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <LimitField
              id="resource-memory"
              label="Memory (MB)"
              value={memoryMb}
              onChange={setMemoryMb}
              min={MIN_MEMORY}
              max={MAX_MEMORY}
              unitHint=" MB"
              invalid={validated && parsedMemory === "invalid"}
            />
            <LimitField
              id="resource-cpu"
              label="CPU cores"
              value={cpuCores}
              onChange={setCpuCores}
              min={MIN_CPU}
              max={MAX_CPU}
              unitHint=" cores"
              invalid={validated && parsedCpu === "invalid"}
            />
            <LimitField
              id="resource-pids"
              label="PIDs limit"
              value={pidsLimit}
              onChange={setPidsLimit}
              min={MIN_PIDS}
              max={MAX_PIDS}
              unitHint=" processes"
              invalid={validated && parsedPids === "invalid"}
            />
          </div>
        </section>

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

        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" disabled={pending}>
            {pending && (
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="animate-spin"
                data-icon="inline-start"
              />
            )}
            {text.action}
          </Button>
          <Link
            href="/dashboard"
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
