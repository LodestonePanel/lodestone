"use client";

import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  DatabaseIcon,
  EyeIcon,
  EyeOffIcon,
  GlobeIcon,
  Key01Icon,
  LoaderCircleIcon,
  ServerIcon,
  SquareTerminalIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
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

const services: {
  name: string;
  kind: string;
  detail: string;
  state: "running" | "stopped";
  icon: IconSvgElement;
}[] = [
  {
    name: "survival",
    kind: "Minecraft",
    detail: ":25565",
    state: "running",
    icon: ServerIcon,
  },
  {
    name: "creative",
    kind: "Minecraft",
    detail: ":25566",
    state: "stopped",
    icon: ServerIcon,
  },
  {
    name: "docs",
    kind: "Web app",
    detail: ":8080",
    state: "running",
    icon: GlobeIcon,
  },
  {
    name: "community",
    kind: "Discord bot",
    detail: "gateway",
    state: "running",
    icon: SquareTerminalIcon,
  },
  {
    name: "lore-db",
    kind: "PostgreSQL",
    detail: ":5432",
    state: "running",
    icon: DatabaseIcon,
  },
];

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
      className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]"
    >
      <OperationsPanel />

      <section className="relative flex min-h-svh flex-col">
        <div className="flex items-center justify-between px-5 py-5 sm:px-8">
          <div className="lg:hidden">
            <Brand />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center px-5 pb-14 sm:px-8">
          <div className="w-full max-w-[380px]">
            <div className="mb-8">
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                <HugeiconsIcon icon={Key01Icon} className="size-3.5" />
                {isRegister ? "New account" : "Welcome back"}
              </span>
              <h1 className="mt-5 text-[1.75rem] leading-tight font-semibold tracking-[-0.04em] text-balance">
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
                    placeholder={
                      isRegister ? "At least 8 characters" : undefined
                    }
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
              <details className="group mt-1 text-sm">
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

            <Link
              href="/"
              className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              <HugeiconsIcon icon={ArrowLeft01Icon} className="size-3.5" />
              Back to home
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

function OperationsPanel() {
  return (
    <aside className="relative hidden overflow-hidden border-r border-white/10 bg-[#09090b] text-zinc-50 lg:flex lg:flex-col">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.055) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.055) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
          maskImage:
            "radial-gradient(ellipse 90% 70% at 30% 0%, black 20%, transparent 80%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 size-[28rem] rounded-full bg-[var(--lodestone-clay)]/10 blur-3xl"
      />

      <div className="relative z-10 flex h-full flex-col p-10 xl:p-12">
        <div className="flex items-center justify-between">
          <Brand />
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-zinc-400">
            control plane
          </span>
        </div>

        <div className="mt-16 max-w-lg xl:mt-20">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-zinc-300">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            All systems operational
          </span>
          <h2 className="mt-6 text-4xl leading-[1.08] font-semibold tracking-[-0.045em] text-balance xl:text-[2.75rem]">
            Every service.
            <br />
            One console.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-7 text-zinc-400">
            Minecraft worlds, web apps, bots, and databases — started, stopped,
            and watched from the same place.
          </p>
        </div>

        <div className="mt-10 max-w-lg overflow-hidden rounded-xl border border-white/10 bg-white/[0.025]">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
            <span className="font-mono text-[11px] text-zinc-500">
              services
            </span>
            <span className="font-mono text-[11px] text-zinc-500">state</span>
          </div>
          <ul className="divide-y divide-white/[0.06]">
            {services.map((service) => (
              <li
                key={service.name}
                className="flex items-center gap-3 px-4 py-2.5"
              >
                <HugeiconsIcon
                  icon={service.icon}
                  className="size-4 shrink-0 text-zinc-500"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-200">
                    {service.name}
                  </p>
                  <p className="truncate text-xs text-zinc-500">
                    {service.kind}
                  </p>
                </div>
                <span className="hidden font-mono text-[11px] text-zinc-500 sm:block">
                  {service.detail}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]",
                    service.state === "running"
                      ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                      : "border-white/10 bg-white/5 text-zinc-400",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      service.state === "running"
                        ? "bg-emerald-400"
                        : "bg-zinc-500",
                    )}
                  />
                  {service.state}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-auto flex items-end justify-between gap-6 pt-10">
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 font-mono text-[11px] text-zinc-400">
            <span className="text-zinc-600">$</span> lodestone status
            <span className="ml-2 text-emerald-400">4 services healthy</span>
          </div>
          <p className="font-mono text-[11px] text-zinc-600">
            one panel. every service.
          </p>
        </div>
      </div>
    </aside>
  );
}
