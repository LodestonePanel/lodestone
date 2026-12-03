"use client";

import {
  AlertCircleIcon,
  ArrowRight01Icon,
  CheckIcon,
  LoaderCircleIcon,
  Mail01Icon,
  Shield01Icon,
  User02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AvatarPicker } from "@/components/avatar-picker";
import { Brand } from "@/components/brand";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Step = "about" | "admin" | "avatar" | "complete";

const stepLabels: Record<Step, string> = {
  about: "About you",
  admin: "You're the admin",
  avatar: "Profile picture",
  complete: "Done",
};

type SetupFlowProps = {
  /** Whether the signed-up account is the panel administrator. */
  isAdmin: boolean;
  /** Whether the account's role may create servers. */
  canCreateServers: boolean;
  /** Whether the account still needs a profile picture. */
  needsAvatar: boolean;
  /** Account values already supplied by an administrator (invite flow). */
  initialDisplayName: string;
  initialEmail: string;
};

export function SetupFlow({
  isAdmin,
  canCreateServers,
  needsAvatar,
  initialDisplayName,
  initialEmail,
}: SetupFlowProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  // A generated address from the invite flow is a placeholder the invitee
  // should replace; a real one means there is no need to ask again.
  const needsEmail =
    !initialEmail.trim() || initialEmail.trim().endsWith("@invited.local");
  const hasDisplayName = Boolean(initialDisplayName.trim());
  // Only ask for details that are actually missing.
  const needsAbout = !hasDisplayName || needsEmail;

  const afterAbout: Step = isAdmin
    ? "admin"
    : needsAvatar
      ? "avatar"
      : "complete";
  const steps: Step[] = [
    ...(needsAbout ? (["about"] as const) : []),
    ...(isAdmin ? (["admin"] as const) : []),
    ...(needsAvatar ? (["avatar"] as const) : []),
    "complete",
  ];
  const [step, setStep] = useState<Step>(needsAbout ? "about" : afterAbout);

  const currentIndex = steps.indexOf(step);

  // About you
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [email, setEmail] = useState(needsEmail ? "" : initialEmail);
  const [aboutError, setAboutError] = useState<string | null>(null);

  // Profile picture
  const [avatarUploaded, setAvatarUploaded] = useState(false);

  function clearError() {
    setAboutError(null);
  }

  function validateAbout() {
    if (!hasDisplayName && !displayName.trim()) {
      setAboutError("Enter a display name.");
      return false;
    }
    if (needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setAboutError("Enter a valid email address.");
      return false;
    }
    setAboutError(null);
    return true;
  }

  async function handleAboutSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validateAbout()) return;

    setPending(true);
    try {
      const response = await fetch("/v0/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(!hasDisplayName ? { display_name: displayName.trim() } : {}),
          ...(needsEmail ? { email: email.trim() } : {}),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? "Could not save your display name.");
      }
      setStep(afterAbout);
    } catch (cause) {
      setAboutError(
        cause instanceof Error
          ? cause.message
          : "Could not save your display name.",
      );
    } finally {
      setPending(false);
    }
  }

  function continueFromAvatar() {
    if (!avatarUploaded) {
      toast.error("Upload a profile picture to continue.");
      return;
    }
    setStep("complete");
  }

  return (
    <main id="main-content" className="min-h-svh flex flex-col bg-background">
      <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-8">
        <Brand />
        <a
          href="/login"
          className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Already have an account?
        </a>
      </header>

      <section className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6 lg:py-16">
        <div className="w-full max-w-xl">
          <div className="mb-8">
            <div className="flex items-center gap-4 mb-6">
              {steps.map((s, i) => (
                <div key={s} className="flex items-center gap-2">
                  <div
                    className={cn(
                      "size-6 shrink-0 rounded-full border flex items-center justify-center font-medium text-xs transition-colors",
                      currentIndex > i
                        ? "bg-primary border-primary text-primary-foreground"
                        : currentIndex === i
                          ? "bg-primary border-primary text-primary-foreground"
                          : "border-muted/50 text-muted-foreground",
                    )}
                  >
                    {currentIndex > i ? (
                      <HugeiconsIcon icon={CheckIcon} className="size-3.5" />
                    ) : (
                      i + 1
                    )}
                  </div>
                  {i < steps.length - 1 && (
                    <span
                      className={cn(
                        "h-px w-6 shrink-0 flex-1 max-w-12",
                        currentIndex > i ? "bg-primary" : "bg-muted/30",
                      )}
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="flex text-xs text-muted-foreground sm:justify-between">
              {steps.map((s) => (
                <span
                  key={s}
                  className={cn(
                    "flex-1 text-center",
                    steps.length > 2 ? "px-2" : undefined,
                  )}
                >
                  {stepLabels[s]}
                </span>
              ))}
            </div>
          </div>

          {step === "about" && (
            <form
              method="post"
              onSubmit={handleAboutSubmit}
              className="space-y-6"
            >
              <div className="grid gap-3">
                <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                  About you
                </h2>
                <p className="text-sm leading-6 text-muted-foreground">
                  This is how you'll appear in the panel.
                </p>
              </div>

              {!hasDisplayName && (
                <div className="grid gap-2">
                  <Label htmlFor="display-name">
                    <div className="flex items-center gap-1.5">
                      Display name
                      <span className="text-muted-foreground font-normal">
                        <RequiredMark />
                      </span>
                    </div>
                  </Label>
                  <div className="relative">
                    <Input
                      id="display-name"
                      required
                      maxLength={50}
                      autoComplete="name"
                      placeholder="Your name"
                      value={displayName}
                      onChange={(event) => {
                        setDisplayName(event.target.value);
                        clearError();
                      }}
                      aria-invalid={Boolean(aboutError && !displayName.trim())}
                      className="h-11 pl-10 pr-3 text-base sm:text-sm"
                    />
                    <HugeiconsIcon
                      icon={User02Icon}
                      className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                    />
                  </div>
                  {aboutError && !displayName.trim() && (
                    <p className="flex items-center gap-1.5 text-xs text-destructive">
                      <HugeiconsIcon
                        icon={AlertCircleIcon}
                        className="size-3.5 shrink-0"
                      />
                      {aboutError}
                    </p>
                  )}
                </div>
              )}

              {needsEmail && (
                <div className="grid gap-2">
                  <Label htmlFor="email">
                    <div className="flex items-center gap-1.5">
                      Email address
                      <span className="text-muted-foreground font-normal">
                        <RequiredMark />
                      </span>
                    </div>
                  </Label>
                  <div className="relative">
                    <Input
                      id="email"
                      type="email"
                      required
                      maxLength={254}
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        clearError();
                      }}
                      aria-invalid={Boolean(aboutError && needsEmail)}
                      className="h-11 pl-10 pr-3 text-base sm:text-sm"
                    />
                    <HugeiconsIcon
                      icon={Mail01Icon}
                      className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                    />
                  </div>
                  {aboutError && needsEmail && (
                    <p className="flex items-center gap-1.5 text-xs text-destructive">
                      <HugeiconsIcon
                        icon={AlertCircleIcon}
                        className="size-3.5 shrink-0"
                      />
                      {aboutError}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    An administrator created this account without a real email.
                  </p>
                </div>
              )}

              <Button
                type="submit"
                disabled={pending}
                className="mt-2 h-11 w-full"
              >
                {pending && (
                  <HugeiconsIcon
                    icon={LoaderCircleIcon}
                    className="animate-spin mr-2 size-4"
                  />
                )}
                Continue
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  className="ml-2 size-4"
                />
              </Button>
            </form>
          )}

          {step === "admin" && (
            <div className="rounded-xl border bg-card p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="size-8 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400">
                  <HugeiconsIcon icon={Shield01Icon} className="size-5" />
                </div>
                <div>
                  <h2 className="text-xl font-semibold tracking-[-0.03em]">
                    You're the administrator
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    First account on this panel
                  </p>
                </div>
              </div>
              <p className="text-sm leading-6 text-muted-foreground mb-6">
                You've been given the built-in admin role, which holds every
                panel permission. You can create servers, manage users, define
                roles, and configure service templates from the admin dashboard.
              </p>
              <ul className="space-y-2">
                <li className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
                  <HugeiconsIcon
                    icon={CheckIcon}
                    className="size-4 shrink-0 mt-0.5 text-primary"
                  />
                  <span>Create servers and manage service templates.</span>
                </li>
                <li className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
                  <HugeiconsIcon
                    icon={CheckIcon}
                    className="size-4 shrink-0 mt-0.5 text-primary"
                  />
                  <span>Create roles and decide what each one may do.</span>
                </li>
                <li className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
                  <HugeiconsIcon
                    icon={CheckIcon}
                    className="size-4 shrink-0 mt-0.5 text-primary"
                  />
                  <span>
                    New signups get the default user role automatically.
                  </span>
                </li>
              </ul>
              <Button
                onClick={() => setStep(needsAvatar ? "avatar" : "complete")}
                className="mt-4 h-11 w-full"
              >
                Continue
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  className="ml-2 size-4"
                />
              </Button>
            </div>
          )}

          {step === "avatar" && (
            <div className="space-y-6">
              <div className="grid gap-3">
                <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                  Add a profile picture
                </h2>
                <p className="text-sm leading-6 text-muted-foreground">
                  This picture appears next to your name across the panel. You
                  can change it later in settings.
                </p>
              </div>
              <div className="rounded-xl border bg-card p-6 text-center">
                <AvatarPicker
                  endpoint="me"
                  name={displayName || "You"}
                  canEdit
                  onUploaded={() => setAvatarUploaded(true)}
                  onRemoved={() => setAvatarUploaded(false)}
                />
                <p className="mt-4 text-xs text-muted-foreground">
                  {avatarUploaded
                    ? "Picture saved. You're ready to continue."
                    : "Upload a picture to continue."}
                </p>
              </div>
              <Button
                onClick={continueFromAvatar}
                disabled={!avatarUploaded}
                className="h-11 w-full"
              >
                Continue
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  className="ml-2 size-4"
                />
              </Button>
            </div>
          )}

          {step === "complete" && (
            <div className="text-center py-8">
              <div className="mx-auto size-16 rounded-full bg-green-50 flex items-center justify-center mb-6 border border-green-100">
                <HugeiconsIcon
                  icon={CheckIcon}
                  className="size-8 text-green-600"
                />
              </div>
              <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                All set!
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {canCreateServers
                  ? "Your account is ready. Head to the dashboard to create your first server."
                  : "Your account is ready. Servers are created by an administrator and shared with you."}
              </p>
              <Button
                onClick={() => router.push("/dashboard")}
                className="mt-6 h-11 w-full"
              >
                Go to dashboard
              </Button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
