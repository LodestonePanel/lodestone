"use client";

import { Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useCallback, useState } from "react";
import { toast } from "sonner";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/files";
import type { AuthResponse, User } from "@/lib/types";

function Alert({ children }: { children: ReactNode }) {
  const focusError = useCallback(
    (node: HTMLElement | null) => node?.focus(),
    [],
  );
  return (
    <p
      role="alert"
      aria-live="polite"
      tabIndex={-1}
      ref={focusError}
      className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive outline-none"
    >
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function SettingsForm({ user }: { user: User }) {
  const router = useRouter();
  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email);
  const [displayName, setDisplayName] = useState(user.display_name);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [profilePending, setProfilePending] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError(null);
    setProfilePending(true);

    try {
      const response = await fetch("/v1/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          email: email.trim(),
          display_name: displayName.trim(),
        }),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not save profile."),
        );
      }
      const updated = (await response.json()) as AuthResponse;
      setUsername(updated.user.username);
      setEmail(updated.user.email);
      setDisplayName(updated.user.display_name);
      toast.success("Profile saved");
      router.refresh();
    } catch (cause) {
      setProfileError(
        cause instanceof Error ? cause.message : "Could not save profile.",
      );
    } finally {
      setProfilePending(false);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordPending(true);

    try {
      const response = await fetch("/v1/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not change password."),
        );
      }
      setCurrentPassword("");
      setNewPassword("");
      toast.success("Password changed");
    } catch (cause) {
      setPasswordError(
        cause instanceof Error ? cause.message : "Could not change password.",
      );
    } finally {
      setPasswordPending(false);
    }
  }

  return (
    <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
      <section
        aria-labelledby="profile-heading"
        className="rounded-xl border bg-card p-5 shadow-xs sm:p-6"
      >
        <h2
          id="profile-heading"
          className="text-lg font-medium tracking-[-0.02em]"
        >
          Profile
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Your username is how other players find this account.
        </p>

        <form method="post" onSubmit={saveProfile} className="mt-6 grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="settings-display-name">
              Display name
              <RequiredMark />
            </Label>
            <Input
              id="settings-display-name"
              name="display_name"
              required
              maxLength={50}
              autoComplete="nickname"
              spellCheck={false}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              Shown in the panel. Leave it empty to use your username.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="settings-username">
              Username
              <RequiredMark />
            </Label>
            <Input
              id="settings-username"
              name="username"
              required
              minLength={3}
              maxLength={32}
              autoComplete="username"
              spellCheck={false}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              3–32 letters, numbers, or underscores.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="settings-email">
              Email
              <RequiredMark />
            </Label>
            <Input
              id="settings-email"
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              spellCheck={false}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          {profileError && <Alert>{profileError}</Alert>}

          <Button
            type="submit"
            disabled={profilePending}
            className="justify-self-start"
          >
            {profilePending && (
              <Loader2Icon className="animate-spin" data-icon="inline-start" />
            )}
            Save profile
          </Button>
        </form>
      </section>

      <section
        aria-labelledby="password-heading"
        className="rounded-xl border bg-card p-5 shadow-xs sm:p-6"
      >
        <h2
          id="password-heading"
          className="text-lg font-medium tracking-[-0.02em]"
        >
          Password
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          You will stay signed in on this device after changing it.
        </p>

        <form method="post" onSubmit={savePassword} className="mt-6 grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="current-password">
              Current password
              <RequiredMark />
            </Label>
            <Input
              id="current-password"
              name="current_password"
              type="password"
              required
              autoComplete="current-password"
              spellCheck={false}
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="new-password">
              New password
              <RequiredMark />
            </Label>
            <Input
              id="new-password"
              name="new_password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              spellCheck={false}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              At least 8 characters.
            </p>
          </div>

          {passwordError && <Alert>{passwordError}</Alert>}

          <Button
            type="submit"
            disabled={passwordPending}
            className="justify-self-start"
          >
            {passwordPending && (
              <Loader2Icon className="animate-spin" data-icon="inline-start" />
            )}
            Change password
          </Button>
        </form>
      </section>
    </div>
  );
}
