"use client";

import {
  LoaderCircleIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  TriangleAlertIcon,
  UsersIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { RequiredMark } from "@/components/required-mark";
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
import { errorMessage } from "@/lib/files";
import type { Permission, SubUser } from "@/lib/types";

const permissionGroups = [
  {
    label: "Power",
    items: [
      { key: "power_start", label: "Start the server" },
      { key: "power_stop", label: "Stop the server" },
      { key: "power_restart", label: "Restart the server" },
    ],
  },
  {
    label: "Console",
    items: [{ key: "console_command", label: "Run console commands" }],
  },
  {
    label: "Files",
    items: [
      { key: "file_read", label: "Browse and read files" },
      { key: "file_write", label: "Create, edit and delete files" },
    ],
  },
] as const satisfies readonly {
  label: string;
  items: readonly { key: Permission; label: string }[];
}[];

const shortLabels: Record<Permission, string> = {
  power_start: "Start",
  power_stop: "Stop",
  power_restart: "Restart",
  console_command: "Commands",
  file_read: "Read files",
  file_write: "Write files",
};

type DialogState = { mode: "add" } | { mode: "edit"; user: SubUser };

export function SubUsers({ serverId }: { serverId: number }) {
  const [subusers, setSubusers] = useState<SubUser[]>([]);
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [username, setUsername] = useState("");
  const [selected, setSelected] = useState<Permission[]>(["file_read"]);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<SubUser | null>(null);
  const [removing, setRemoving] = useState(false);
  const focusError = useCallback(
    (node: HTMLElement | null) => node?.focus(),
    [],
  );

  const load = useCallback(async () => {
    const [subuserResponse, meResponse] = await Promise.all([
      fetch(`/v0/servers/${serverId}/subusers`),
      fetch("/v0/auth/me"),
    ]);
    if (!subuserResponse.ok) {
      throw new Error(
        await errorMessage(subuserResponse, "Could not load subusers."),
      );
    }
    // Older API builds may still return role-based records without a
    // `permissions` array. Normalize them so the list can never crash.
    const data = (await subuserResponse.json()) as {
      subusers?: Partial<SubUser>[];
    };
    setSubusers(
      (data.subusers ?? []).map((entry) => ({
        id: entry.id ?? 0,
        username: entry.username ?? "Unknown",
        owner: Boolean(entry.owner),
        permissions: Array.isArray(entry.permissions) ? entry.permissions : [],
      })),
    );
    if (meResponse.ok) {
      const me = (await meResponse.json()) as {
        user: { username: string };
      };
      setCurrentUser(me.user.username);
    }
  }, [serverId]);

  useEffect(() => {
    load()
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load subusers.",
        );
      })
      .finally(() => setLoading(false));
  }, [load]);

  const canManage = subusers.some(
    (subuser) => subuser.owner && subuser.username === currentUser,
  );
  const editing = dialog?.mode === "edit" ? dialog.user : null;

  function openEdit(user: SubUser) {
    setDialog({ mode: "edit", user });
    setUsername(user.username);
    setSelected(user.permissions);
    setFormError(null);
  }

  function toggle(permission: Permission) {
    setSelected((previous) =>
      previous.includes(permission)
        ? previous.filter((item) => item !== permission)
        : [...previous, permission],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setPending(true);

    try {
      const url = editing
        ? `/v0/servers/${serverId}/subusers/${editing.id}`
        : `/v0/servers/${serverId}/subusers`;
      const response = await fetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editing
            ? { permissions: selected }
            : { username: username.trim(), permissions: selected },
        ),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not save the sub-user."),
        );
      }
      await load();
      toast.success(
        editing
          ? `Permissions updated for ${editing.username}`
          : `${username.trim()} was added`,
      );
      setDialog(null);
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not save the sub-user.",
      );
    } finally {
      setPending(false);
    }
  }

  async function handleRemove() {
    if (!confirmRemove) {
      return;
    }
    setRemoving(true);
    try {
      const response = await fetch(
        `/v0/servers/${serverId}/subusers/${confirmRemove.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not remove the sub-user."),
        );
      }
      await load();
      toast.success(`${confirmRemove.username} no longer has access`);
      setConfirmRemove(null);
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not remove the sub-user.",
      );
    } finally {
      setRemoving(false);
    }
  }

  const open = dialog !== null;

  return (
    <section aria-labelledby="subusers-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="subusers-heading"
            className="text-lg font-medium tracking-[-0.02em]"
          >
            Subusers
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Give people only the access they need. The owner always has full
            access.
          </p>
        </div>

        {canManage && (
          <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
              if (nextOpen) {
                if (dialog === null) {
                  setUsername("");
                  setSelected(["file_read"]);
                  setFormError(null);
                  setDialog({ mode: "add" });
                }
              } else {
                setDialog(null);
                setFormError(null);
                setPending(false);
              }
            }}
          >
            <DialogTrigger render={<Button />}>
              <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
              Add
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <form
                method="post"
                onSubmit={handleSubmit}
                className="grid gap-5"
              >
                <DialogHeader>
                  <DialogTitle>
                    {editing ? "Edit permissions" : "Add a sub-user"}
                  </DialogTitle>
                  <DialogDescription>
                    {editing
                      ? `Choose what ${editing.username} can do on this server.`
                      : "Find someone by username and choose what they can do."}
                  </DialogDescription>
                </DialogHeader>

                {!editing && (
                  <div className="grid gap-2">
                    <Label htmlFor="subuser-username">
                      Username
                      <RequiredMark />
                    </Label>
                    <Input
                      id="subuser-username"
                      name="username"
                      required
                      maxLength={32}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="their username…"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                    />
                  </div>
                )}

                <div className="grid gap-4">
                  {permissionGroups.map((group) => (
                    <fieldset key={group.label} className="grid gap-2">
                      <legend className="text-xs font-medium text-muted-foreground">
                        {group.label}
                      </legend>
                      {group.items.map((item) => {
                        const id = `permission-${item.key}`;
                        return (
                          <div
                            key={item.key}
                            className="flex items-center gap-2.5"
                          >
                            <Checkbox
                              id={id}
                              name={item.key}
                              checked={selected.includes(item.key)}
                              onCheckedChange={() => toggle(item.key)}
                            />
                            <Label
                              htmlFor={id}
                              className="text-sm leading-5 text-foreground"
                            >
                              {item.label}
                            </Label>
                          </div>
                        );
                      })}
                    </fieldset>
                  ))}
                </div>

                {formError && (
                  <p
                    role="alert"
                    aria-live="polite"
                    tabIndex={-1}
                    ref={focusError}
                    className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive outline-none"
                  >
                    <HugeiconsIcon
                      icon={TriangleAlertIcon}
                      className="mt-0.5 size-4 shrink-0"
                    />
                    <span>{formError}</span>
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
                    {editing ? "Save permissions" : "Add sub-user"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </div>

      {error ? (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="size-5 text-destructive"
          />
          <p className="mt-3 text-sm text-muted-foreground">{error}</p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => {
              setError(null);
              setLoading(true);
              void load()
                .catch((cause: unknown) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not load subusers.",
                  );
                })
                .finally(() => setLoading(false));
            }}
          >
            Try again
          </Button>
        </div>
      ) : loading ? (
        <div className="mt-6 space-y-2" aria-busy>
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="flex h-14 items-center gap-3 rounded-xl border px-4"
            >
              <div className="size-8 animate-pulse rounded-full bg-muted" />
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-6 overflow-hidden rounded-xl border bg-card shadow-xs">
          <ul aria-label="Subusers" className="divide-y">
            {subusers.map((subuser) => (
              <li
                key={subuser.id}
                className="flex flex-wrap items-center gap-3 px-4 py-3"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground font-mono text-xs font-semibold text-background">
                  {Array.from(subuser.username.trim())[0]?.toUpperCase() ?? "?"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{subuser.username}</p>
                  {subuser.owner ? (
                    <p className="text-xs text-muted-foreground">Full access</p>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {subuser.permissions.map((permission) => (
                        <Badge
                          key={permission}
                          variant="outline"
                          className="font-mono text-[0.65rem]"
                        >
                          {shortLabels[permission]}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                {subuser.owner ? (
                  <Badge variant="secondary" className="font-mono text-xs">
                    Owner
                  </Badge>
                ) : (
                  canManage && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit permissions for ${subuser.username}`}
                        onClick={() => openEdit(subuser)}
                      >
                        <HugeiconsIcon icon={PencilIcon} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${subuser.username}`}
                        onClick={() => setConfirmRemove(subuser)}
                      >
                        <HugeiconsIcon icon={TrashIcon} />
                      </Button>
                    </div>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon icon={UsersIcon} className="size-3.5" />
        Permissions are enforced by the API. Only the owner can add, change or
        remove subusers.
      </p>

      <AlertDialog
        open={confirmRemove !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setConfirmRemove(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove {confirmRemove?.username}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They will lose access to this server immediately. You can add them
              back later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep access</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={removing}
              onClick={() => void handleRemove()}
            >
              {removing && (
                <HugeiconsIcon
                  icon={LoaderCircleIcon}
                  className="animate-spin"
                />
              )}
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
