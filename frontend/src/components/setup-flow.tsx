"use client";

import {
  ArrowRight01Icon,
  CheckIcon,
  Shield01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AvatarPicker } from "@/components/avatar-picker";
import { Brand } from "@/components/brand";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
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

  // About you
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [email, setEmail] = useState(needsEmail ? "" : initialEmail);
  const [birthDate, setBirthDate] = useState<Date | undefined>(undefined);
  const [maxDate, setMaxDate] = useState<Date | undefined>(undefined);
  const [aboutError, setAboutError] = useState<string | null>(null);

  useEffect(() => setMaxDate(new Date()), []);

  // Profile picture
  const [avatarUploaded, setAvatarUploaded] = useState(false);

  function validateAbout() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (!hasDisplayName && !displayName.trim()) {
      setAboutError("Enter a display name.");
      return false;
    }
    if (needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setAboutError("Enter a valid email address.");
      return false;
    }
    if (birthDate) {
      const age = today.getFullYear() - birthDate.getFullYear();
      const monthDiff = today.getMonth() - birthDate.getMonth();
      if (
        monthDiff < 0 ||
        (monthDiff === 0 && today.getDate() < birthDate.getDate())
      ) {
        if (age - 1 < 13) {
          setAboutError("You must be at least 13 years old.");
          return false;
        }
      } else if (age < 13) {
        setAboutError("You must be at least 13 years old.");
        return false;
      }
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
    <main id="main-content" className="min-h-svh flex">
      <aside className="hidden lg:flex lg:w-[480px] flex-col justify-between overflow-hidden bg-muted/30 p-10">
        <Brand />
        <div className="relative z-10 max-w-md">
          <p className="font-mono text-xs text-muted-foreground">
            Welcome to Lodestone
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-balance">
            Your servers, in one place
          </h1>
          <p className="mt-4 text-sm leading-7 text-muted-foreground">
            Create Minecraft servers, run Docker services, and manage projects
            from one control plane.
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          One panel. Every service.
        </p>
      </aside>

      <section className="flex flex-col items-center justify-center px-4 py-12 sm:px-6 flex-1">
        <div className="w-full max-w-xl">
          <div className="mb-8">
            <div className="flex items-center gap-4 mb-6">
              {steps.map((s, i) => (
                <div key={s} className="flex items-center gap-2">
                  <div
                    className={cn(
                      "h-2 w-12 rounded-full transition-colors",
                      steps.indexOf(step) > i ? "bg-primary" : "bg-muted",
                    )}
                  />
                  {i < steps.length - 1 && (
                    <span className="h-2 w-8 bg-muted flex-1 max-w-12 rounded-full" />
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
              className="grid gap-5"
            >
              <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                About you
              </h2>
              <p className="text-sm leading-6 text-muted-foreground">
                This is how you'll appear in the panel.
              </p>

              {hasDisplayName ? (
                <p className="text-sm text-muted-foreground">
                  Display name:{" "}
                  <span className="font-medium text-foreground">
                    {initialDisplayName}
                  </span>
                </p>
              ) : (
                <div className="grid gap-2">
                  <Label htmlFor="display-name">
                    Display name
                    <RequiredMark />
                  </Label>
                  <Input
                    id="display-name"
                    required
                    maxLength={50}
                    autoComplete="nickname"
                    placeholder="Your name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    aria-invalid={aboutError !== null && !displayName.trim()}
                  />
                </div>
              )}

              {needsEmail && (
                <div className="grid gap-2">
                  <Label htmlFor="email">
                    Email address
                    <RequiredMark />
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    An administrator created this account without a real email.
                  </p>
                </div>
              )}

              {aboutError && (
                <p className="text-sm text-destructive" role="alert">
                  {aboutError}
                </p>
              )}

              <div className="grid gap-2">
                <Label htmlFor="birth-date">Age (optional)</Label>
                <DatePicker
                  id="birth-date"
                  placeholder="Your birth date"
                  maxDate={maxDate}
                  onChange={setBirthDate}
                  format={(date) => date.toLocaleDateString()}
                />
                <p className="text-xs text-muted-foreground">
                  Used to enforce minimum age. We don't store the exact date.
                </p>
              </div>

              <Button
                type="submit"
                disabled={pending}
                className="mt-4 w-full h-11"
              >
                Continue
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  className="ml-2 size-4"
                />
              </Button>
            </form>
          )}

          {step === "admin" && (
            <div className="grid gap-5">
              <div className="mx-auto grid size-16 place-items-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <HugeiconsIcon icon={Shield01Icon} className="size-8" />
              </div>
              <div className="text-center">
                <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                  You're the administrator
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  You're the first account on this panel, so you've been given
                  the built-in admin role. It holds every panel permission, so
                  you can create servers, manage users and define roles from the
                  admin dashboard.
                </p>
              </div>
              <div className="rounded-xl border bg-card p-4 text-sm leading-6 text-muted-foreground">
                <p className="font-medium text-foreground">What this means:</p>
                <ul className="mt-2 list-inside list-disc space-y-1">
                  <li>You can create servers and manage service templates.</li>
                  <li>You can create roles and decide what each one may do.</li>
                  <li>New signups get the default user role automatically.</li>
                </ul>
              </div>
              <Button
                onClick={() => setStep(needsAvatar ? "avatar" : "complete")}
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

          {step === "avatar" && (
            <div className="grid gap-5">
              <div className="text-center">
                <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                  Add a profile picture
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  This picture appears next to your name across the panel. You
                  can change it later in settings.
                </p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <AvatarPicker
                  endpoint="me"
                  name={displayName || "You"}
                  canEdit
                  onUploaded={() => setAvatarUploaded(true)}
                  onRemoved={() => setAvatarUploaded(false)}
                />
                <p className="mt-3 text-xs text-muted-foreground">
                  {avatarUploaded
                    ? "Picture saved. You're ready to continue."
                    : "Upload a picture to continue."}
                </p>
              </div>
              <Button onClick={continueFromAvatar} className="h-11 w-full">
                Continue
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  className="ml-2 size-4"
                />
              </Button>
            </div>
          )}

          {step === "complete" && (
            <div className="text-center py-12">
              <div className="mx-auto size-16 rounded-full bg-green-100 flex items-center justify-center mb-6">
                <HugeiconsIcon
                  icon={CheckIcon}
                  className="size-8 text-green-600"
                />
              </div>
              <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                All set!
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {canCreateServers
                  ? "Your account is ready. Head to the dashboard to create your first server."
                  : "Your account is ready. Servers are created by an administrator and shared with you."}
              </p>
              <Button
                onClick={() => router.push("/dashboard")}
                className="mt-6 w-full"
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
