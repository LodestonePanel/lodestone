"use client";

import {
  ContainerIcon,
  Database01Icon,
  FileCodeIcon,
  InfoIcon,
  LayoutTemplateIcon,
  ServerIcon,
  TrashIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { AvatarPicker } from "@/components/avatar-picker";
import { ComposeEditor } from "@/components/compose-editor";
import { ServerAvatar } from "@/components/server-avatar";
import { ServerNetworkAccess } from "@/components/server-network-access";
import { ServerSftp } from "@/components/server-sftp";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/files";
import { syncMinecraftIcon } from "@/lib/minecraft-icon";
import { runtimeLabel } from "@/lib/software";
import type { Server, ServerResponse, UserSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const MIN_PORT = 1024;
const MAX_PORT = 65535;

type IconChoice = Server["icon"];

function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function AdminNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
      <HugeiconsIcon icon={InfoIcon} className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** A service's settings, grouped into General, Access, Network and Advanced. */
export function ServerSettings({
  server,
  users,
  canManage,
  canAdminister = false,
}: {
  server: Server;
  users: UserSummary[];
  canManage: boolean;
  canAdminister?: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState("general");
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description);
  const [port, setPort] = useState(String(server.port));
  const [ownerId, setOwnerId] = useState(String(server.owner.id));
  const [icon, setIcon] = useState<IconChoice>(server.icon);
  const [memoryMb, setMemoryMb] = useState(String(server.memoryMb ?? 0));
  const [cpuCores, setCpuCores] = useState(String(server.cpuCores ?? 0));
  const [pidsLimit, setPidsLimit] = useState(String(server.pidsLimit ?? 0));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const portRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const ownerItems = users.map((user) => ({
    value: String(user.id),
    label:
      user.id === Number(ownerId)
        ? `${user.username} (current)`
        : user.username,
  }));

  /** Mirror the panel icon into Minecraft's server list. */
  async function updateMinecraftIcon(
    source: Parameters<typeof syncMinecraftIcon>[0],
  ) {
    if (server.kind !== "minecraft") return;
    try {
      await syncMinecraftIcon(source);
      toast.success("Minecraft server icon updated", {
        description: "Players see it after the next server restart.",
      });
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not update the Minecraft icon.",
      );
    }
  }

  function fail(message: string, focus?: "name" | "port") {
    setError(message);
    if (focus === "name") nameRef.current?.focus();
    else if (focus === "port") portRef.current?.focus();
    else errorRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) {
      fail("Only the owner can change these settings.");
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setTab("general");
      fail("Enter a service name.", "name");
      return;
    }

    const parsedPort = Number(port);
    if (
      server.kind !== "blank" &&
      (!Number.isInteger(parsedPort) ||
        parsedPort < MIN_PORT ||
        parsedPort > MAX_PORT)
    ) {
      setTab("network");
      fail(`Choose a port between ${MIN_PORT} and ${MAX_PORT}.`, "port");
      return;
    }

    const limits = {
      memoryMb: Number(memoryMb),
      cpuCores: Number(cpuCores),
      pidsLimit: Number(pidsLimit),
    };
    if (
      canAdminister &&
      Object.values(limits).some(
        (value) => !Number.isInteger(value) || value < 0 || value > 1_000_000,
      )
    ) {
      setTab("advanced");
      fail("Resource limits must be whole numbers of 0 or more.");
      return;
    }

    setError(null);
    setPending(true);
    try {
      const response = await window.fetch(`/v0/servers/${server.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          description: description.trim(),
          port: server.kind === "blank" ? server.port : parsedPort,
          owner_id: Number(ownerId),
          icon,
          ...limits,
        }),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not save the settings."),
        );
      }
      const updated = (await response.json()) as ServerResponse;
      setName(updated.server.name);
      setDescription(updated.server.description);
      setPort(String(updated.server.port));
      setOwnerId(String(updated.server.owner.id));
      setIcon(updated.server.icon);
      setMemoryMb(String(updated.server.memoryMb ?? 0));
      setCpuCores(String(updated.server.cpuCores ?? 0));
      setPidsLimit(String(updated.server.pidsLimit ?? 0));
      toast.success("Settings saved");
      if (
        !updated.server.avatar_key &&
        (updated.server.icon !== server.icon ||
          updated.server.name !== server.name)
      ) {
        void updateMinecraftIcon(updated.server);
      }
      router.refresh();
    } catch (cause) {
      fail(
        cause instanceof Error ? cause.message : "Could not save the settings.",
      );
    } finally {
      setPending(false);
    }
  }

  async function removeServer() {
    setDeleting(true);
    try {
      const response = await window.fetch(`/v0/servers/${server.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not delete the service."),
        );
      }
      toast.success("Service deleted");
      router.push("/dashboard");
      router.refresh();
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not delete the service.",
      );
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const RuntimeIcon =
    server.kind === "docker"
      ? ContainerIcon
      : server.kind === "blank"
        ? FileCodeIcon
        : server.kind === "database"
          ? Database01Icon
          : ServerIcon;
  const runtimeText =
    server.kind === "blank" ? "Blank project" : runtimeLabel(server);
  const isBlank = server.kind === "blank";

  return (
    <div className="mx-auto w-full max-w-4xl">
      <Tabs value={tab} onValueChange={setTab} className="grid gap-5">
        <header className="flex items-start gap-4">
          <ServerAvatar
            name={server.name}
            icon={server.icon}
            size="lg"
            src={
              server.avatar_key ? `/v0/avatars/servers/${server.id}` : undefined
            }
          />
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-[-0.02em]">
              {server.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Badge variant="outline">{runtimeText}</Badge>
              <span className="capitalize">
                {server.installing ? "Installing" : server.status}
              </span>
              {!isBlank && (
                <span className="font-mono text-xs tabular-nums">
                  :{server.port}
                </span>
              )}
            </div>
          </div>
        </header>

        <div className="rounded-xl border bg-card shadow-xs">
          <div className="overflow-x-auto border-b px-3 py-2">
            <TabsList className="border-0 bg-transparent p-0">
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="access">Access</TabsTrigger>
              {!isBlank && <TabsTrigger value="network">Network</TabsTrigger>}
              <TabsTrigger value="advanced">Advanced</TabsTrigger>
            </TabsList>
          </div>

          <form method="post" onSubmit={handleSubmit}>
            <TabsContent value="general" className="grid gap-6 p-5">
              <fieldset disabled={!canManage} className="grid gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name" htmlFor="settings-name">
                    <Input
                      ref={nameRef}
                      id="settings-name"
                      name="name"
                      required
                      maxLength={64}
                      autoComplete="off"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      aria-invalid={error !== null && !name.trim()}
                    />
                  </Field>
                  <Field
                    label="Description"
                    htmlFor="settings-description"
                    hint="Press ⌘/Ctrl+Enter to save."
                  >
                    <Textarea
                      id="settings-description"
                      name="description"
                      maxLength={500}
                      rows={1}
                      placeholder="What is this service for?"
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          (event.metaKey || event.ctrlKey)
                        ) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />
                  </Field>
                </div>

                <div className="border-t pt-4">
                  <p className="text-sm font-medium">Icon</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Used when no picture is uploaded.
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {(["letter", "logo"] as const).map((choice) => (
                      <Button
                        key={choice}
                        type="button"
                        variant="outline"
                        aria-pressed={icon === choice}
                        onClick={() => setIcon(choice)}
                        className={cn(
                          "h-auto min-h-14 cursor-pointer justify-start gap-3 px-3 py-2 text-left",
                          icon === choice &&
                            "border-[var(--lodestone-clay)] bg-accent/50 ring-1 ring-[var(--lodestone-clay)]",
                        )}
                      >
                        <ServerAvatar name={name} icon={choice} />
                        <span className="text-sm font-medium">
                          {choice === "letter"
                            ? "First letter"
                            : "Lodestone logo"}
                        </span>
                      </Button>
                    ))}
                  </div>
                </div>
              </fieldset>

              <div className="border-t pt-5">
                <p className="text-sm font-medium">Picture</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Shown next to this service throughout the panel.
                </p>
                <div className="mt-3">
                  <AvatarPicker
                    endpoint={`servers/${server.id}`}
                    name={server.name}
                    src={
                      server.avatar_key
                        ? `/v0/avatars/servers/${server.id}`
                        : undefined
                    }
                    canEdit={canManage}
                    onUploaded={(key) => {
                      router.refresh();
                      void updateMinecraftIcon({ ...server, avatar_key: key });
                    }}
                    onRemoved={() => {
                      router.refresh();
                      void updateMinecraftIcon({
                        ...server,
                        avatar_key: undefined,
                      });
                    }}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="access" className="grid gap-6 p-5">
              <section className="grid gap-3">
                <h2 className="text-sm font-medium">Ownership</h2>
                {canAdminister ? (
                  <Field
                    label="Owner"
                    htmlFor="settings-owner"
                    hint="The owner can manage this service and its sub-users."
                  >
                    <Select
                      items={ownerItems}
                      value={ownerId}
                      onValueChange={(value) =>
                        value !== null && setOwnerId(value)
                      }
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
                  </Field>
                ) : (
                  <div className="grid gap-2">
                    <p className="text-sm">
                      Owned by{" "}
                      <span className="font-medium">
                        {server.owner.username}
                      </span>
                      .
                    </p>
                    <AdminNote>
                      Only a panel admin can transfer ownership.
                    </AdminNote>
                  </div>
                )}
              </section>

              <div className="border-t pt-5">
                {server.status === "ready" ? (
                  <ServerSftp
                    serverId={server.id}
                    canManage={canManage}
                    embedded
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    SFTP access is available once the service is ready.
                  </p>
                )}
              </div>
            </TabsContent>

            <TabsContent value="network" className="grid gap-6 p-5">
              <section className="grid gap-4">
                {canAdminister ? (
                  <>
                    <ServerNetworkAccess server={server} canManage embedded />
                    <Field
                      label="Host port"
                      htmlFor="settings-port"
                      hint="A changed port takes effect when the container is recreated."
                    >
                      <Input
                        ref={portRef}
                        id="settings-port"
                        name="port"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        value={port}
                        onChange={(event) => setPort(event.target.value)}
                        aria-invalid={
                          error !== null &&
                          (Number(port) < MIN_PORT || Number(port) > MAX_PORT)
                        }
                      />
                    </Field>
                  </>
                ) : (
                  <>
                    <ServerNetworkAccess
                      server={server}
                      canManage={false}
                      embedded
                    />
                    <AdminNote>
                      Only a panel admin can change the port or expose the
                      service publicly.
                    </AdminNote>
                  </>
                )}
              </section>
            </TabsContent>

            <TabsContent value="advanced" className="grid gap-6 p-5">
              {isBlank ? (
                <section className="grid gap-3">
                  <h2 className="text-sm font-medium">Definition</h2>
                  <p className="text-sm text-muted-foreground">
                    Describe the services this project runs in{" "}
                    <code className="font-mono text-foreground">
                      compose.yaml
                    </code>
                    .
                  </p>
                  <ComposeEditor serverId={server.id} embedded />
                </section>
              ) : (
                <section className="grid gap-3 text-sm">
                  <h2 className="text-sm font-medium">Runtime</h2>
                  <div className="flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-muted/50 text-muted-foreground">
                      <HugeiconsIcon icon={RuntimeIcon} className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-mono font-medium">
                        {runtimeText}
                      </p>
                      <p className="text-xs text-muted-foreground capitalize">
                        {server.kind} service
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {!isBlank && (
                <section className="grid gap-3 border-t pt-5">
                  <h2 className="text-sm font-medium">Resource limits</h2>
                  {canAdminister ? (
                    <>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Memory (MB)" htmlFor="settings-memory">
                          <Input
                            id="settings-memory"
                            inputMode="numeric"
                            value={memoryMb}
                            onChange={(event) =>
                              setMemoryMb(event.target.value)
                            }
                          />
                        </Field>
                        <Field label="CPU cores" htmlFor="settings-cpu">
                          <Input
                            id="settings-cpu"
                            inputMode="numeric"
                            value={cpuCores}
                            onChange={(event) =>
                              setCpuCores(event.target.value)
                            }
                          />
                        </Field>
                        <Field label="Process limit" htmlFor="settings-pids">
                          <Input
                            id="settings-pids"
                            inputMode="numeric"
                            value={pidsLimit}
                            onChange={(event) =>
                              setPidsLimit(event.target.value)
                            }
                          />
                        </Field>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Use 0 to keep the runtime default. Changes apply when
                        the container is recreated.
                      </p>
                    </>
                  ) : (
                    <AdminNote>
                      Only a panel admin can change resource limits.
                    </AdminNote>
                  )}
                </section>
              )}

              {server.service && (
                <section className="grid gap-3 border-t pt-5">
                  <h2 className="flex items-center gap-2 text-sm font-medium">
                    <HugeiconsIcon
                      icon={LayoutTemplateIcon}
                      className="size-4 text-muted-foreground"
                    />
                    Template
                  </h2>
                  <dl className="grid gap-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Service</dt>
                      <dd className="truncate font-medium">
                        {server.service.name}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Key</dt>
                      <dd className="truncate font-mono text-xs">
                        {server.service.key}
                      </dd>
                    </div>
                    {server.service.collection && (
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">Collection</dt>
                        <dd className="truncate">
                          {server.service.collection}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {server.service.available === false && (
                    <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
                      <HugeiconsIcon
                        icon={TriangleAlertIcon}
                        className="mt-0.5 size-4 shrink-0"
                      />
                      This template no longer exists or is invalid. The server
                      keeps the settings it was created with.
                    </p>
                  )}
                </section>
              )}

              {canAdminister && (
                <section className="grid gap-3 border-t border-destructive/30 pt-5">
                  <h2 className="text-sm font-medium text-destructive">
                    Danger zone
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Deleting {server.name} removes its container, files, and
                    activity permanently. This cannot be undone.
                  </p>
                  <Button
                    type="button"
                    variant="destructive"
                    className="w-fit"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <HugeiconsIcon icon={TrashIcon} data-icon="inline-start" />
                    Delete service
                  </Button>
                </section>
              )}
            </TabsContent>

            {tab !== "advanced" && (
              <footer className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t bg-card/95 px-5 py-3 backdrop-blur">
                <div className="min-w-0">
                  {error ? (
                    <p
                      ref={errorRef}
                      role="alert"
                      tabIndex={-1}
                      className="text-sm text-destructive"
                    >
                      {error}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {canManage
                        ? "Changes are saved to this service only."
                        : "You do not have permission to change these settings."}
                    </p>
                  )}
                </div>
                {canManage && (
                  <Button type="submit" disabled={pending}>
                    {pending ? "Saving…" : "Save changes"}
                  </Button>
                )}
              </footer>
            )}
          </form>
        </div>
      </Tabs>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {server.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its container, files, and activity will be removed permanently.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep service</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void removeServer();
              }}
            >
              {deleting ? "Deleting…" : "Delete service"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
