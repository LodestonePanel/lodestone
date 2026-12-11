"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Fingerprint, Loader2, Shield, ArrowLeft } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { startDiscoverableLogin } from "@/lib/api";
import { notifyError } from "@/lib/toast";
import { getPasskey, isWebAuthnSupported } from "@/lib/webauthn";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const {
    login,
    register,
    loginWithPasskey,
    loginWithDiscoverablePasskey,
    completeDiscoverableLogin,
    verifyTotpLogin,
  } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [passkeyPending, setPasskeyPending] = useState(false);
  const [totpUsername, setTotpUsername] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [showTotp, setShowTotp] = useState(false);
  const isRegister = mode === "register";
  const conditionalAbort = useRef<AbortController | null>(null);

  // Conditional UI: let browsers offer saved passkeys in the username
  // field's autofill dropdown. Selecting one signs the user in directly.
  useEffect(() => {
    if (isRegister || !isWebAuthnSupported()) return;
    const pkCredential = PublicKeyCredential as typeof PublicKeyCredential & {
      isConditionalMediationAvailable?: () => Promise<boolean>;
    };
    if (!pkCredential.isConditionalMediationAvailable) return;

    let active = true;
    void pkCredential.isConditionalMediationAvailable().then(async (available) => {
      if (!available || !active) return;
      const controller = new AbortController();
      conditionalAbort.current = controller;
      try {
        const { challenge, authId } = await startDiscoverableLogin();
        const credential = await getPasskey(challenge, "conditional", controller.signal);
        if (active) await completeDiscoverableLogin(credential, authId);
      } catch {
        // A cancelled or failed conditional request is silent by design.
      }
    });

    return () => {
      active = false;
      conditionalAbort.current?.abort();
    };
  }, [isRegister, completeDiscoverableLogin]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const submitAuth = isRegister ? register : login;
      await submitAuth(username, password);
    } catch (cause) {
      if (cause instanceof Error && cause.message === "TOTP_REQUIRED") {
        const errorWithUsername = cause as Error & { username: string };
        setTotpUsername(errorWithUsername.username);
        setShowTotp(true);
      } else {
        notifyError(
          cause instanceof Error ? cause.message : "Could not sign in.",
          isRegister ? "Could not create account" : "Could not sign in",
        );
      }
    } finally {
      setPending(false);
    }
  }

  async function signInWithPasskey() {
    setPasskeyPending(true);
    try {
      await loginWithDiscoverablePasskey();
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not sign in with a passkey.",
        "Passkey sign-in failed",
      );
    } finally {
      setPasskeyPending(false);
    }
  }

  async function signInWithUsernamePasskey() {
    if (!username.trim()) {
      notifyError("Enter your username first.", "Username required");
      return;
    }
    setPasskeyPending(true);
    try {
      await loginWithPasskey(username.trim());
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not sign in with a passkey.",
        "Passkey sign-in failed",
      );
    } finally {
      setPasskeyPending(false);
    }
  }

  async function submitTotp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!totpCode.trim() || totpCode.length !== 6) return;
    setPending(true);
    try {
      await verifyTotpLogin(totpUsername, totpCode.trim());
    } catch (cause) {
      notifyError(cause instanceof Error ? cause.message : "Invalid code.", "Verification failed");
    } finally {
      setPending(false);
    }
  }

  function backToLogin() {
    setShowTotp(false);
    setTotpCode("");
    setTotpUsername("");
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b px-4 sm:px-6">
        {showTotp && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={backToLogin}
            className="text-muted-foreground"
            aria-label="Back to login"
          >
            <ArrowLeft className="size-4" />
          </Button>
        )}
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
            {showTotp ? "Enter 2FA code" : isRegister ? "Create account" : "Welcome back"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {showTotp
              ? `Enter the 6-digit code from your authenticator app for ${totpUsername}.`
              : isRegister
                ? "The first account created on this panel becomes the administrator."
                : "Sign in to manage your Minecraft servers."}
          </p>

          {showTotp ? (
            <form onSubmit={(event) => void submitTotp(event)} className="mt-8 space-y-5">
              <div className="grid gap-1.5">
                <Label htmlFor="totp-code" className="flex items-center gap-1.5">
                  <Shield className="size-3.5" />
                  6-digit code
                  <span className="text-destructive" aria-hidden="true">
                    *
                  </span>
                </Label>
                <Input
                  id="totp-code"
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value)}
                  placeholder="123456"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  disabled={pending}
                  className="text-center text-2xl tracking-widest font-mono"
                />
              </div>
              <Button type="submit" className="w-full" disabled={pending || totpCode.length !== 6}>
                {pending ? (
                  <Loader2 className="animate-spin motion-reduce:animate-none" />
                ) : (
                  "Verify"
                )}
              </Button>
            </form>
          ) : (
            <>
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
                    autoComplete={isRegister ? "username" : "username webauthn"}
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

                {!isRegister && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="px-0"
                    onClick={() => void signInWithUsernamePasskey()}
                    disabled={passkeyPending}
                  >
                    <Fingerprint data-icon="inline-start" />
                    Use a passkey for this account
                  </Button>
                )}

                <Button type="submit" className="w-full" disabled={pending || passkeyPending}>
                  {pending && <Loader2 className="animate-spin motion-reduce:animate-none" />}
                  {isRegister ? "Create account" : "Sign in with password"}
                </Button>
              </form>

              {!isRegister && (
                <>
                  <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="h-px flex-1 bg-border" />
                    or
                    <span className="h-px flex-1 bg-border" />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => void signInWithPasskey()}
                    disabled={passkeyPending}
                  >
                    {passkeyPending ? (
                      <Loader2 className="animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Fingerprint />
                    )}
                    Sign in with a passkey
                  </Button>
                </>
              )}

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
            </>
          )}
        </div>
      </main>
    </div>
  );
}
