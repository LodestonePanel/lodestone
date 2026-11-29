"use client";

import { Loader2Icon } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Brand } from "@/components/brand";
import { RequiredMark } from "@/components/required-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AuthResponse } from "@/lib/types";

type AuthMode = "login" | "register";

const sideLines = [
  "$ lodestone servers list",
  "survival   running   :25565",
  "creative   stopped   :25566",
  "$ lodestone console survival",
  'Done (4.812s)! For help, type "help"',
];

export function AuthForm({ mode }: { mode: AuthMode }) {
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [remember, setRemember] = useState(true);
  const [pending, setPending] = useState(false);
  const isRegister = mode === "register";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);

    try {
      const response = await fetch(`/v1/auth/${mode}`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegister
            ? { email, username, password, invite_code: inviteCode, remember }
            : { email, password, remember },
        ),
      });

      if (!response.ok) {
        const body = (await response.json()) as { error?: string };
        throw new Error(
          body.error ?? "Something went wrong. Please try again.",
        );
      }

      (await response.json()) as AuthResponse;
      if (isRegister) {
        window.location.assign("/setup");
      } else {
        window.location.assign("/dashboard");
      }
    } catch (cause) {
      toast.error(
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
      className="grid min-h-svh lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]"
    >
      <section className="relative hidden flex-col justify-between overflow-hidden border-r bg-muted/30 p-10 lg:flex">
        <Brand />
        <div className="relative z-10 max-w-md">
          <p className="font-mono text-xs text-muted-foreground">
            Your servers, in one place
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-balance">
            Create a world. Open the console. Get back to playing.
          </h1>
          <div className="mt-8 rounded-xl border bg-background p-4 font-mono text-xs leading-7 text-muted-foreground shadow-xs">
            {sideLines.map((line, index) => (
              <p
                key={line}
                className={
                  index === 0 || index === 3
                    ? "font-medium text-foreground"
                    : undefined
                }
              >
                {line}
              </p>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Lodestone runs each world in its own isolated container.
        </p>
      </section>

      <section className="flex flex-col items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center justify-between gap-4">
            <div className="lg:hidden">
              <Brand />
            </div>
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          </div>

          <div className="mb-7">
            <h2 className="text-2xl font-semibold tracking-[-0.03em]">
              {isRegister ? "Create your account" : "Welcome back"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {isRegister
                ? "You can create servers right after signing up."
                : "Sign in to manage your servers."}
            </p>
          </div>

          <form onSubmit={handleSubmit} method="post" className="grid gap-5">
            <div className="grid gap-2">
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
                onChange={(event) => setEmail(event.target.value)}
                className="h-11 text-base sm:text-sm"
              />
            </div>

            {isRegister && (
              <div className="grid gap-2">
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
                  onChange={(event) => setUsername(event.target.value)}
                  className="h-11 text-base sm:text-sm"
                />
                <p className="text-xs leading-5 text-muted-foreground">
                  3–32 letters, numbers, or underscores. Other players see this
                  name.
                </p>
              </div>
            )}

            <div className="grid gap-2">
              <Label htmlFor="password">
                Password
                <RequiredMark />
              </Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                spellCheck={false}
                autoComplete={isRegister ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-11 text-base sm:text-sm"
              />
              {isRegister && (
                <p className="text-xs leading-5 text-muted-foreground">
                  At least 8 characters.
                </p>
              )}
            </div>

            {isRegister && (
              <div className="grid gap-2">
                <Label htmlFor="invite-code">Invite code</Label>
                <Input
                  id="invite-code"
                  name="invite_code"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Only if your administrator gave you one"
                  value={inviteCode}
                  onChange={(event) => setInviteCode(event.target.value)}
                  className="h-11 text-base sm:text-sm"
                />
              </div>
            )}

            <Label
              htmlFor="remember"
              className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-normal text-muted-foreground"
            >
              <Checkbox
                id="remember"
                name="remember"
                checked={remember}
                onCheckedChange={(checked) => setRemember(checked === true)}
              />
              Keep me signed in
            </Label>

            <Button type="submit" disabled={pending} className="mt-1 h-11">
              {pending && (
                <Loader2Icon
                  className="animate-spin"
                  data-icon="inline-start"
                />
              )}
              {isRegister ? "Create account" : "Sign in"}
            </Button>
          </form>

          <p className="mt-7 border-t pt-6 text-sm text-muted-foreground">
            {isRegister ? "Already have an account?" : "New to Lodestone?"}{" "}
            <Link
              href={isRegister ? "/login" : "/register"}
              className="font-medium text-foreground underline underline-offset-4 hover:no-underline"
            >
              {isRegister ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
