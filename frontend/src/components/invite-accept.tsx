"use client";

import { LoaderCircleIcon, Shield01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ApiErrorBody } from "@/lib/types";

export type InviteUser = {
  username: string;
  displayName: string;
  needsAvatar: boolean;
  role: string;
};

/** Accepts an admin-created invite; the endpoint sets the session cookie. */
export function InviteAccept({
  token,
  user,
}: {
  token: string;
  user: InviteUser;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    if (password.length < 8) {
      setError("Choose a password with at least 8 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setPending(true);
    setError(null);
    try {
      const response = await fetch(
        `/v0/invites/${encodeURIComponent(token)}/accept`,
        {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        throw new Error(body.error ?? "Could not accept the invitation.");
      }
      router.push("/setup");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not accept the invitation.",
      );
      setPending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:py-24">
      <form
        className="rounded-xl border bg-card p-6 text-card-foreground shadow-xs"
        onSubmit={(event) => {
          event.preventDefault();
          void accept();
        }}
      >
        <span className="grid size-12 place-items-center rounded-xl bg-muted text-[var(--lodestone-clay)]">
          <HugeiconsIcon icon={Shield01Icon} className="size-6" />
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-[-0.03em]">
          You&apos;re invited
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          An administrator has invited{" "}
          <span className="font-medium text-foreground">
            {user.displayName}
          </span>{" "}
          (@{user.username}) to this panel with the {user.role} role.
        </p>
        {user.needsAvatar && (
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            You&apos;ll be asked to set a profile picture during setup.
          </p>
        )}

        <div className="mt-5 grid gap-2">
          <Label htmlFor="invite-password">Choose a password</Label>
          <Input
            id="invite-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            spellCheck={false}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-11 text-base sm:text-sm"
          />
          <p className="text-xs leading-5 text-muted-foreground">
            At least 8 characters. You&apos;ll use it to sign in from now on.
          </p>
        </div>

        <div className="mt-4 grid gap-2">
          <Label htmlFor="invite-confirmation">Confirm password</Label>
          <Input
            id="invite-confirmation"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            spellCheck={false}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            className="h-11 text-base sm:text-sm"
          />
        </div>

        {error && (
          <p
            role="alert"
            aria-live="polite"
            className="mt-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <Button type="submit" className="mt-6 h-11 w-full" disabled={pending}>
          {pending && (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          )}
          Accept invitation
        </Button>
      </form>
    </div>
  );
}
