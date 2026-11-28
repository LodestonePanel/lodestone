"use client";

import {
  Loader2Icon,
  PlusIcon,
  TriangleAlertIcon,
  UsersIcon,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { RequiredMark } from "@/components/required-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { errorMessage } from "@/lib/files";
import type { SubUser, SubUserRole, SubUsersResponse } from "@/lib/types";

const roleOptions = [
  {
    value: "admin",
    label: "Admin",
    description: "Can use power controls, run commands, and edit files.",
  },
  {
    value: "viewer",
    label: "Viewer",
    description:
      "Can watch the console and read files, but cannot change them.",
  },
] as const;

type AssignableRole = (typeof roleOptions)[number]["value"];

const roleLabels: Record<SubUserRole, string> = {
  owner: "Owner",
  admin: "Admin",
  viewer: "Viewer",
};

export function SubUsers({ serverId }: { serverId: number }) {
  const [subusers, setSubusers] = useState<SubUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<AssignableRole>("viewer");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/v1/servers/${serverId}/subusers`);
    if (!response.ok) {
      throw new Error(
        await errorMessage(response, "Could not load sub-users."),
      );
    }
    const data = (await response.json()) as SubUsersResponse;
    setSubusers(data.subusers);
  }, [serverId]);

  useEffect(() => {
    load()
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load sub-users.",
        );
      })
      .finally(() => setLoading(false));
  }, [load]);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setUsername("");
      setRole("viewer");
      setFormError(null);
      setPending(false);
    }
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setPending(true);

    try {
      const response = await fetch(`/v1/servers/${serverId}/subusers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), role }),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not add sub-user."),
        );
      }
      await load();
      toast.success(`${username.trim()} added as ${roleLabels[role]}`);
      handleOpenChange(false);
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not add sub-user.",
      );
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="subusers-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="subusers-heading"
            className="text-lg font-medium tracking-[-0.02em]"
          >
            Sub-users
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Who else can reach this server. The owner always has full access.
          </p>
        </div>

        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogTrigger render={<Button />}>
            <PlusIcon data-icon="inline-start" />
            Add
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <form onSubmit={handleAdd} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>Add a sub-user</DialogTitle>
                <DialogDescription>
                  Find someone by their Granite username and choose what they
                  can do.
                </DialogDescription>
              </DialogHeader>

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

              <div className="grid gap-2">
                <Label htmlFor="subuser-role">
                  Role
                  <RequiredMark />
                </Label>
                <Select
                  items={roleOptions}
                  value={role}
                  onValueChange={(value) => {
                    if (value !== null) {
                      setRole(value as AssignableRole);
                    }
                  }}
                >
                  <SelectTrigger id="subuser-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((option) => (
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

              {formError && (
                <p
                  role="alert"
                  aria-live="polite"
                  className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
                >
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                  <span>{formError}</span>
                </p>
              )}

              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>
                  Cancel
                </DialogClose>
                <Button type="submit" disabled={pending}>
                  {pending ? (
                    <Loader2Icon
                      className="animate-spin"
                      data-icon="inline-start"
                    />
                  ) : (
                    <PlusIcon data-icon="inline-start" />
                  )}
                  Add
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {error ? (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <TriangleAlertIcon className="size-5 text-destructive" />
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
                      : "Could not load sub-users.",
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
          <ul aria-label="Sub-users" className="divide-y">
            {subusers.map((subuser) => (
              <li
                key={subuser.id}
                className="flex items-center gap-3 px-4 py-3"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground font-mono text-xs font-semibold text-background">
                  {Array.from(subuser.username.trim())[0]?.toUpperCase() ?? "?"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{subuser.username}</p>
                  {subuser.role === "owner" && (
                    <p className="text-xs text-muted-foreground">
                      Server owner
                    </p>
                  )}
                </div>
                <Badge
                  variant={subuser.role === "owner" ? "secondary" : "outline"}
                  className="font-mono text-xs"
                >
                  {roleLabels[subuser.role]}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
        <UsersIcon className="size-3.5" />
        Viewers can look but not change. Admins can manage files, power, and
        console commands. Only the owner can add sub-users.
      </p>
    </section>
  );
}
