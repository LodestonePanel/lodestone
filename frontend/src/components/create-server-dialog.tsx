"use client";

import { PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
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
import type {
  ApiErrorBody,
  ServerResponse,
  User,
  UserSummary,
} from "@/lib/types";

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
  const [acceptEula, setAcceptEula] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const owners = users.map((user) => ({
    value: String(user.id),
    label:
      user.id === currentUser.id ? `${user.username} (you)` : user.username,
  }));

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setName("");
      setDescription("");
      setOwnerId(String(currentUser.id));
      setAcceptEula(false);
      setError(null);
      setPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
        Create Server
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create server</DialogTitle>
            <DialogDescription>
              A new Minecraft server is started in its own container.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label htmlFor="server-name">Name</Label>
            <Input
              id="server-name"
              required
              maxLength={64}
              placeholder="Survival"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="server-description">Description</Label>
            <Textarea
              id="server-description"
              maxLength={500}
              placeholder="What is this server for?"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="server-owner">Owner</Label>
            <Select
              items={owners}
              value={ownerId}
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
            </span>
          </Label>

          {error && (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          )}

          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              disabled={pending || !name.trim() || !acceptEula}
            >
              {pending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
