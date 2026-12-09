"use client";

import Link from "next/link";
import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { notifyError } from "@/lib/toast";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const isRegister = mode === "register";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const submitAuth = isRegister ? register : login;
      await submitAuth(username, password);
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not sign in.",
        isRegister ? "Could not create account" : "Could not sign in",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b px-4 sm:px-6">
        <Link
          href="/"
          className="font-pixel text-lg tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Lodestone
        </Link>
        <span className="text-xs text-muted-foreground">Minecraft panel</span>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-medium tracking-[-0.03em]">
            {isRegister ? "Create account" : "Welcome back"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {isRegister
              ? "The first account created on this panel becomes the administrator."
              : "Sign in to manage your Minecraft servers."}
          </p>

          <form onSubmit={(event) => void submit(event)} className="mt-8 space-y-5">
            <div className="grid gap-1.5">
              <Label htmlFor="auth-username" className="flex items-center gap-1.5">
                Username
                <span className="text-destructive" aria-hidden="true">
                  *
                </span>
              </Label>
              <Input
                id="auth-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="admin"
                autoComplete="username"
                maxLength={32}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="auth-password" className="flex items-center gap-1.5">
                Password
                <span className="text-destructive" aria-hidden="true">
                  *
                </span>
              </Label>
              <div className="relative">
                <Input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  maxLength={128}
                  className="pr-10"
                  required
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute top-1 right-1 text-muted-foreground"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff /> : <Eye />}
                </Button>
              </div>
              {isRegister && (
                <p className="text-xs text-muted-foreground">
                  8–128 characters. Stored as an Argon2 hash.
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={pending}>
              {pending && <Loader2 className="animate-spin motion-reduce:animate-none" />}
              {isRegister ? "Create account" : "Sign in"}
            </Button>
          </form>

          <p className="mt-6 border-t pt-5 text-center text-sm text-muted-foreground">
            {isRegister ? "Already have an account? " : "No account yet? "}
            <Button
              variant="link"
              size="sm"
              className="px-0"
              nativeButton={false}
              render={<Link href={isRegister ? "/login" : "/register"} />}
            >
              {isRegister ? "Sign in" : "Register"}
            </Button>
          </p>
        </div>
      </main>
    </div>
  );
}
