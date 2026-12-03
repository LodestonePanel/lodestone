"use client";

import {
  AlertCircleIcon,
  EyeIcon,
  EyeOffIcon,
  LoaderCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { type FormEvent, type KeyboardEvent, useState } from "react";
import { Brand } from "@/components/brand";
import { RequiredMark } from "@/components/required-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type AuthMode = "login" | "register";

type FieldErrors = {
  email?: string;
  username?: string;
  password?: string;
};

function validate(
  mode: AuthMode,
  email: string,
  username: string,
  password: string,
): FieldErrors {
  const errors: FieldErrors = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (mode === "register") {
    if (!/^[A-Za-z0-9_]{3,32}$/.test(username.trim())) {
      errors.username = "Use 3–32 letters, numbers, or underscores.";
    }
  }
  if (password.length < 8) {
    errors.password = "Use at least 8 characters.";
  }
  return errors;
}

function strength(value: string) {
  if (value.length < 8) return 0;
  let score = 1;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) && /[^A-Za-z0-9]/.test(value)) score += 1;
  return Math.min(score, 4);
}

const strengthLabels = ["Too short", "Weak", "Fair", "Good", "Strong"];

export function AuthForm({ mode }: { mode: AuthMode }) {
  const isRegister = mode === "register";
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [revealPassword, setRevealPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const passwordScore = strength(password);

  function clearError(field: keyof FieldErrors) {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setFormError(null);
  }

  function checkCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    setCapsLock(event.getModifierState("CapsLock"));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validate(mode, email, username, password);
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      const response = await fetch(`/v0/auth/${mode}`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegister
            ? { email, username, password, remember }
            : { email, password, remember },
        ),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          body.error ?? "Something went wrong. Please try again.",
        );
      }

      window.location.assign(isRegister ? "/setup" : "/dashboard");
    } catch (cause) {
      setFormError(
        cause instanceof Error
          ? cause.message
          : "Something went wrong. Please try again.",
      );
      setPending(false);
    }
  }

  return (
    <main
      id="main-content"
      className="relative flex min-h-svh flex-col overflow-hidden bg-background"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage:
            "radial-gradient(ellipse 70% 55% at 50% 0%, black 10%, transparent 80%)",
        }}
      />

      <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-8">
        <Brand />
        <ThemeToggle />
      </header>

      <div className="relative z-10 flex flex-1 items-center justify-center px-5 pb-16">
        <div className="w-full max-w-[360px]">
          <div className="mb-8">
            <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.04em] text-balance">
              {isRegister ? "Create your account" : "Sign in to Lodestone"}
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {isRegister
                ? "One account for every server and service you run."
                : "Pick up where you left off. Your services are waiting."}
            </p>
          </div>

          <form onSubmit={handleSubmit} method="post" className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="email">
                Email
                <RequiredMark />
              </Label>
              <Input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                spellCheck={false}
                placeholder="you@example.com"
                value={email}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "email-error" : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  clearError("email");
                }}
                className="h-11 px-3 text-base sm:text-sm"
              />
              {errors.email && (
                <p
                  id="email-error"
                  className="flex items-center gap-1.5 text-xs text-destructive"
                >
                  <HugeiconsIcon
                    icon={AlertCircleIcon}
                    className="size-3.5 shrink-0"
                  />
                  {errors.email}
                </p>
              )}
            </div>

            {isRegister && (
              <div className="grid gap-1.5">
                <Label htmlFor="username">
                  Username
                  <RequiredMark />
                </Label>
                <Input
                  id="username"
                  name="username"
                  type="text"
                  required
                  minLength={3}
                  maxLength={32}
                  autoComplete="username"
                  spellCheck={false}
                  placeholder="yourname"
                  value={username}
                  aria-invalid={Boolean(errors.username)}
                  aria-describedby={
                    errors.username ? "username-error" : "username-hint"
                  }
                  onChange={(event) => {
                    setUsername(event.target.value);
                    clearError("username");
                  }}
                  className="h-11 px-3 text-base sm:text-sm"
                />
                {errors.username ? (
                  <p
                    id="username-error"
                    className="flex items-center gap-1.5 text-xs text-destructive"
                  >
                    <HugeiconsIcon
                      icon={AlertCircleIcon}
                      className="size-3.5 shrink-0"
                    />
                    {errors.username}
                  </p>
                ) : (
                  <p
                    id="username-hint"
                    className="text-xs leading-5 text-muted-foreground"
                  >
                    This is the name other players see.
                  </p>
                )}
              </div>
            )}

            <div className="grid gap-1.5">
              <Label htmlFor="password">
                Password
                <RequiredMark />
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={revealPassword ? "text" : "password"}
                  required
                  minLength={8}
                  spellCheck={false}
                  autoComplete={
                    isRegister ? "new-password" : "current-password"
                  }
                  placeholder={isRegister ? "At least 8 characters" : undefined}
                  value={password}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    errors.password ? "password-error" : undefined
                  }
                  onChange={(event) => {
                    setPassword(event.target.value);
                    clearError("password");
                  }}
                  onKeyDown={checkCapsLock}
                  onKeyUp={checkCapsLock}
                  className="h-11 pr-11 pl-3 text-base sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setRevealPassword((value) => !value)}
                  aria-label={
                    revealPassword ? "Hide password" : "Show password"
                  }
                  className="absolute inset-y-1 right-1 grid size-9 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <HugeiconsIcon
                    icon={revealPassword ? EyeOffIcon : EyeIcon}
                    className="size-4"
                  />
                </button>
              </div>

              {errors.password && (
                <p
                  id="password-error"
                  className="flex items-center gap-1.5 text-xs text-destructive"
                >
                  <HugeiconsIcon
                    icon={AlertCircleIcon}
                    className="size-3.5 shrink-0"
                  />
                  {errors.password}
                </p>
              )}

              {capsLock && (
                <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                  <HugeiconsIcon
                    icon={AlertCircleIcon}
                    className="size-3.5 shrink-0"
                  />
                  Caps Lock is on
                </p>
              )}

              {isRegister && password.length > 0 && (
                <div className="mt-1 grid gap-1.5">
                  <div className="flex gap-1" aria-hidden="true">
                    {[1, 2, 3, 4].map((step) => (
                      <span
                        key={step}
                        className={cn(
                          "h-1 flex-1 rounded-full transition-colors",
                          step <= passwordScore
                            ? passwordScore >= 4
                              ? "bg-emerald-500"
                              : passwordScore === 3
                                ? "bg-primary"
                                : "bg-amber-500"
                            : "bg-muted",
                        )}
                      />
                    ))}
                  </div>
                  <p
                    className="text-xs text-muted-foreground"
                    aria-live="polite"
                  >
                    Password strength:{" "}
                    <span className="font-medium text-foreground">
                      {strengthLabels[passwordScore]}
                    </span>
                  </p>
                </div>
              )}
            </div>

            <Label
              htmlFor="remember"
              className="mt-1 flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-normal text-muted-foreground"
            >
              <Checkbox
                id="remember"
                name="remember"
                checked={remember}
                onCheckedChange={(checked) => setRemember(checked === true)}
              />
              Keep me signed in
            </Label>

            {formError && (
              <div
                role="alert"
                aria-live="polite"
                className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
              >
                <HugeiconsIcon
                  icon={AlertCircleIcon}
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>{formError}</span>
              </div>
            )}

            <Button
              type="submit"
              size="lg"
              disabled={pending}
              className="mt-1 h-11 w-full"
            >
              {pending && (
                <HugeiconsIcon
                  icon={LoaderCircleIcon}
                  className="animate-spin"
                  data-icon="inline-start"
                />
              )}
              {isRegister ? "Create account" : "Sign in"}
            </Button>
          </form>

          {!isRegister && (
            <details className="group mt-4 text-sm">
              <summary className="w-fit cursor-pointer list-none text-xs font-medium text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                Trouble signing in?
              </summary>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                Use the email you registered with. If an administrator invited
                you, open the invite link and choose a password before signing
                in.
              </p>
            </details>
          )}

          <p className="mt-8 border-t pt-6 text-sm text-muted-foreground">
            {isRegister ? "Already have an account?" : "New to Lodestone?"}{" "}
            <Link
              href={isRegister ? "/login" : "/register"}
              className="font-medium text-foreground underline underline-offset-4 hover:no-underline"
            >
              {isRegister ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
