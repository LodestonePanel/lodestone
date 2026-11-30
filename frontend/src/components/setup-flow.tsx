"use client";

import {
  ArrowRight01Icon,
  BoxIcon,
  CheckIcon,
  ChevronLeftIcon,
  DatabaseIcon,
  LoaderCircleIcon,
  ServerIcon,
  Shield01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Brand } from "@/components/brand";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type ProjectType = "blank" | "docker" | "minecraft";

const projectTypes = [
  {
    value: "minecraft" as const,
    label: "Minecraft Server",
    hint: "Vanilla, Paper, Fabric, Forge...",
    icon: ServerIcon,
  },
  {
    value: "docker" as const,
    label: "Docker Service",
    hint: "Any container image",
    icon: DatabaseIcon,
  },
  {
    value: "blank" as const,
    label: "Blank Project",
    hint: "Start with compose.yaml",
    icon: BoxIcon,
  },
] as const;

const mcSoftwareOptions = [
  { value: "paper", label: "Paper (Recommended)" },
  { value: "purpur", label: "Purpur" },
  { value: "fabric", label: "Fabric" },
  { value: "forge", label: "Forge" },
  { value: "neoforge", label: "NeoForge" },
  { value: "vanilla", label: "Vanilla" },
];

type Step = "about" | "project" | "admin" | "complete";

const stepLabels: Record<Step, string> = {
  about: "About you",
  project: "Project",
  admin: "You're the admin",
  complete: "Done",
};

type SetupFlowProps = {
  /** Whether the signed-up account is the panel administrator. */
  isAdmin: boolean;
};

export function SetupFlow({ isAdmin }: SetupFlowProps) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("about");
  const [pending, setPending] = useState(false);

  // Administrators create their first project during setup, then get an extra
  // step telling them they're the administrator. Regular users skip straight
  // to "done" since only admins can create services.
  const steps: Step[] = isAdmin
    ? ["about", "project", "admin", "complete"]
    : ["about", "complete"];

  // About you
  const [displayName, setDisplayName] = useState("");
  const [birthDate, setBirthDate] = useState<Date | undefined>(undefined);
  const [maxDate, setMaxDate] = useState<Date | undefined>(undefined);
  const [aboutError, setAboutError] = useState<string | null>(null);

  useEffect(() => setMaxDate(new Date()), []);

  // Project
  const [projectType, setProjectType] = useState<ProjectType>("minecraft");
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [mcSoftware, setMcSoftware] = useState("paper");
  const [mcPort, setMcPort] = useState("");
  const [dockerImage, setDockerImage] = useState("");
  const [dockerPort, setDockerPort] = useState("");
  const [acceptEula, setAcceptEula] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);

  function validateAbout() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (!displayName.trim()) {
      setAboutError("Enter a display name.");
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

  function validateProject() {
    if (!projectName.trim()) {
      setProjectError("Enter a project name.");
      return false;
    }
    if (projectType === "minecraft" && !acceptEula) {
      setProjectError("You must accept the Minecraft EULA.");
      return false;
    }
    if (projectType === "docker" && !dockerImage.trim()) {
      setProjectError("Enter a container image.");
      return false;
    }
    setProjectError(null);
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
        body: JSON.stringify({ display_name: displayName.trim() }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? "Could not save your display name.");
      }
      setStep(isAdmin ? "project" : "complete");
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

  async function handleProjectSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validateProject()) return;

    setPending(true);
    try {
      const response = await fetch("/v0/servers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: projectName.trim(),
          description: projectDescription.trim(),
          kind: projectType,
          software: projectType === "minecraft" ? mcSoftware : undefined,
          image: projectType === "docker" ? dockerImage.trim() : undefined,
          port:
            projectType === "minecraft" && mcPort
              ? Number(mcPort)
              : projectType === "docker" && dockerPort
                ? Number(dockerPort)
                : undefined,
          accept_eula: projectType === "minecraft" ? acceptEula : true,
        }),
      });

      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error ?? "Could not create the project.");
      }

      toast.success("Project created!");
      setStep(isAdmin ? "admin" : "complete");
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not create the project.",
      );
    } finally {
      setPending(false);
    }
  }

  function skipProject() {
    setStep(isAdmin ? "admin" : "complete");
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
                {aboutError && (
                  <p className="text-sm text-destructive" role="alert">
                    {aboutError}
                  </p>
                )}
              </div>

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

          {step === "project" && (
            <form
              method="post"
              onSubmit={handleProjectSubmit}
              className="grid gap-5"
            >
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                    Let's setup your first project!
                  </h2>
                  <p className="text-sm leading-6 text-muted-foreground">
                    This creates your first server. You can skip and do it
                    later.
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={skipProject}>
                  Skip
                </Button>
              </div>

              <div className="grid gap-2">
                <Label>Type</Label>
                <div className="grid gap-3 sm:grid-cols-3">
                  {projectTypes.map(({ value, label, hint, icon: Icon }) => (
                    <Button
                      key={value}
                      type="button"
                      variant="outline"
                      aria-pressed={projectType === value}
                      onClick={() => setProjectType(value)}
                      className={cn(
                        "relative h-auto flex-col items-center gap-2 rounded-xl border p-4 text-left transition-all",
                        projectType === value
                          ? "border-primary bg-primary/5"
                          : "border-muted hover:border-foreground/20",
                      )}
                    >
                      <span className="grid size-10 place-items-center rounded-lg bg-muted/50 text-muted-foreground">
                        <HugeiconsIcon icon={Icon} className="size-5" />
                      </span>
                      <span className="font-medium">{label}</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {hint}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="project-name">
                  Name <RequiredMark />
                </Label>
                <Input
                  id="project-name"
                  required
                  maxLength={64}
                  placeholder={
                    projectType === "minecraft"
                      ? "My server"
                      : projectType === "docker"
                        ? "My app"
                        : "My project"
                  }
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="project-description">Description</Label>
                <Textarea
                  id="project-description"
                  maxLength={500}
                  placeholder="What is this for?"
                  value={projectDescription}
                  onChange={(e) => setProjectDescription(e.target.value)}
                  rows={3}
                />
              </div>

              {projectType === "minecraft" && (
                <div className="space-y-4 border-t pt-4">
                  <h3 className="font-medium">Minecraft settings</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label htmlFor="mc-software">Software</Label>
                      <Select
                        items={mcSoftwareOptions}
                        value={mcSoftware}
                        onValueChange={(v) => v !== null && setMcSoftware(v)}
                      >
                        <SelectTrigger id="mc-software" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {mcSoftwareOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="mc-port">Port</Label>
                      <Input
                        id="mc-port"
                        type="number"
                        inputMode="numeric"
                        min={1024}
                        max={65535}
                        placeholder="Auto-assign"
                        value={mcPort}
                        onChange={(e) => setMcPort(e.target.value)}
                      />
                      <p className="text-xs text-muted-foreground">
                        Leave empty for auto-assign.
                      </p>
                    </div>
                  </div>

                  <Label className="flex items-start gap-2 font-normal leading-snug">
                    <Checkbox
                      checked={acceptEula}
                      onCheckedChange={(checked) =>
                        setAcceptEula(checked === true)
                      }
                      className="mt-0.5 shrink-0"
                    />
                    <span>
                      I accept the{" "}
                      <a
                        href="https://aka.ms/MinecraftEULA"
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-3"
                      >
                        Minecraft EULA
                      </a>{" "}
                      for this server.
                    </span>
                  </Label>
                </div>
              )}

              {projectType === "docker" && (
                <div className="space-y-4 border-t pt-4">
                  <h3 className="font-medium">Docker settings</h3>
                  <div className="grid gap-2">
                    <Label htmlFor="docker-image">
                      Container image <RequiredMark />
                    </Label>
                    <Input
                      id="docker-image"
                      required
                      maxLength={256}
                      placeholder="docker.io/library/nginx:latest"
                      value={dockerImage}
                      onChange={(e) => setDockerImage(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      The image is pulled when the service is created.
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="docker-port">Host port</Label>
                    <Input
                      id="docker-port"
                      type="number"
                      inputMode="numeric"
                      min={1024}
                      max={65535}
                      placeholder="Auto-assign"
                      value={dockerPort}
                      onChange={(e) => setDockerPort(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      Leave empty to auto-assign.
                    </p>
                  </div>
                </div>
              )}

              {projectError && (
                <p
                  className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none"
                  role="alert"
                >
                  {projectError}
                </p>
              )}

              <div className="flex gap-3 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep("about")}
                >
                  <HugeiconsIcon
                    icon={ChevronLeftIcon}
                    className="mr-2 size-4"
                  />
                  Back
                </Button>
                <Button type="submit" disabled={pending} className="flex-1">
                  {pending && (
                    <HugeiconsIcon
                      icon={LoaderCircleIcon}
                      className="mr-2 size-4 animate-spin"
                    />
                  )}
                  Create project
                </Button>
              </div>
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
                  the admin role. As admin you can create and manage every
                  service, and see all users from the admin dashboard.
                </p>
              </div>
              <div className="rounded-xl border bg-card p-4 text-sm leading-6 text-muted-foreground">
                <p className="font-medium text-foreground">What this means:</p>
                <ul className="mt-2 list-inside list-disc space-y-1">
                  <li>Only you can create new servers and services.</li>
                  <li>You can manage all users and servers in one place.</li>
                  <li>New signups become regular users automatically.</li>
                </ul>
              </div>
              <Button
                onClick={() => setStep("complete")}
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
                {isAdmin
                  ? "Your first project is ready. Head to the dashboard to start it."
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
