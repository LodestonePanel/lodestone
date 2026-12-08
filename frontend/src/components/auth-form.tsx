"use client";

import Link from "next/link";
import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const isRegister = mode === "register";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const submitAuth = isRegister ? register : login;
      await submitAuth(username, password);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="font-pixel text-2xl tracking-tight">
            {isRegister ? "Create account" : "Welcome back"}
          </CardTitle>
          <CardDescription>
            {isRegister
              ? "The first account created on this panel becomes the administrator."
              : "Sign in to manage your Minecraft servers."}
          </CardDescription>
        </CardHeader>
        <form onSubmit={(event) => void submit(event)}>
          <CardContent className="grid gap-4">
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
            {error && (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            )}
          </CardContent>
          <CardFooter className="mt-4 flex flex-col gap-3">
            <Button type="submit" className="w-full" disabled={pending}>
              {pending && <Loader2 className="animate-spin motion-reduce:animate-none" />}
              {isRegister ? "Create account" : "Sign in"}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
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
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
