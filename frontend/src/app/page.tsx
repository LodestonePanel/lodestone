import {
  ArrowRight01Icon,
  Folder01Icon,
  SquareTerminalIcon,
  UsersIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { SiteFooter } from "@/components/site-footer";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { UserMenu } from "@/components/user-menu";
import { getCurrentUser } from "@/lib/auth";

const features = [
  {
    icon: SquareTerminalIcon,
    title: "One console, every service",
    text: "Follow logs as they happen and run commands with arrow-key history, whichever service you are working on.",
  },
  {
    icon: Folder01Icon,
    title: "Real file access",
    text: "Edit configs, drop in plugins, and download a folder as an archive without leaving the panel.",
  },
  {
    icon: UsersIcon,
    title: "One identity, every service",
    text: "One login and exact per-capability access for teammates across everything you host.",
  },
];

const serviceRows = [
  { initial: "S", name: "survival", type: "minecraft" },
  { initial: "G", name: "gateway", type: "web" },
  { initial: "A", name: "aegis", type: "discord" },
];

const logLines = [
  {
    service: "survival",
    text: 'Done (4.812s)! For help, type "help"',
    tone: "text-foreground",
  },
  {
    service: "gateway",
    text: "GET / 200 · 12ms",
    tone: "text-muted-foreground",
  },
  { service: "aegis", text: "Ready as aegis#4211", tone: "text-foreground" },
  {
    service: "survival",
    text: "There are 2 of 20 players online",
    tone: "text-muted-foreground",
  },
  {
    service: "gateway",
    text: "GET /health 200 · 3ms",
    tone: "text-muted-foreground",
  },
];

export default function Home() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand />
          <Suspense fallback={<div className="h-9 w-40" />}>
            <HomeAccountNav />
          </Suspense>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-14 sm:px-6 sm:pt-20"
      >
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <div>
            <p className="font-mono text-xs text-muted-foreground">
              The control plane for everything you host
            </p>
            <h1 className="mt-4 max-w-xl text-4xl font-semibold tracking-[-0.04em] text-balance sm:text-6xl">
              Every service you run, in one panel.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-muted-foreground">
              Minecraft worlds, web apps, bots, databases — whatever you deploy.
              Start it, follow its logs, edit its files, and give your team
              exactly the access they need, all from the same place.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className={buttonVariants({ size: "lg" })}>
                Create an account
                <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
              </Link>
              <Link
                href="/login"
                className={buttonVariants({ size: "lg", variant: "outline" })}
              >
                Sign in
              </Link>
            </div>
            <p className="mt-5 font-mono text-xs text-muted-foreground">
              Bring your own service definitions. One login, exact access for
              everyone.
            </p>
          </div>

          <div
            aria-hidden
            className="overflow-hidden rounded-xl border bg-card shadow-xs"
          >
            <div className="flex items-center justify-between gap-3 border-b bg-muted/40 px-4 py-2.5">
              <span className="font-medium">Services</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                <span className="size-1.5 rounded-full bg-[var(--lodestone-clay)]" />
                3 running
              </span>
            </div>
            <ul className="divide-y">
              {serviceRows.map((service) => (
                <li
                  key={service.name}
                  className="flex items-center gap-3 px-4 py-2.5"
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-foreground font-mono text-[0.65rem] font-semibold text-background">
                    {service.initial}
                  </span>
                  <span className="truncate font-medium">{service.name}</span>
                  <span className="font-mono text-[0.65rem] text-muted-foreground">
                    {service.type}
                  </span>
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-medium">
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    Running
                  </span>
                </li>
              ))}
            </ul>
            <div className="terminal-scroll space-y-1.5 overflow-x-auto border-t bg-background px-4 py-5 font-mono text-xs leading-6">
              {logLines.map((line) => (
                <p
                  key={`${line.service}-${line.text}`}
                  className={`grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 whitespace-nowrap ${line.tone}`}
                >
                  <span className="text-[var(--lodestone-clay)]">
                    {line.service}
                  </span>
                  <span>{line.text}</span>
                </p>
              ))}
              <p className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 whitespace-nowrap font-medium text-emerald-700 dark:text-emerald-300">
                <span className="text-[var(--lodestone-clay)]">gateway</span>
                <span>&gt; deploy ./app</span>
              </p>
            </div>
            <div className="flex items-center gap-2 border-t px-4 py-3 font-mono text-xs text-muted-foreground">
              <span>&gt;</span>
              <span>Type a command to control any service</span>
            </div>
          </div>
        </div>

        <section
          aria-labelledby="features-heading"
          className="mt-20 border-t pt-10 sm:mt-28"
        >
          <h2 id="features-heading" className="sr-only">
            What Lodestone does
          </h2>
          <div className="grid gap-8 sm:grid-cols-3 sm:gap-0 sm:divide-x">
            {features.map(({ icon: Icon, title, text }) => (
              <div
                key={title}
                className="flex gap-4 sm:px-6 sm:first:pl-0 sm:last:pr-0"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-muted/50 text-muted-foreground">
                  <HugeiconsIcon icon={Icon} className="size-4" />
                </span>
                <div>
                  <h3 className="font-medium">{title}</h3>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    {text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

/** The account controls stay usable on the landing page in either state. */
async function HomeAccountNav() {
  const user = await getCurrentUser();

  return (
    <nav aria-label="Account" className="flex items-center gap-1">
      {user ? (
        <>
          <Link
            href="/dashboard"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Dashboard
          </Link>
          <UserMenu user={user} />
        </>
      ) : (
        <>
          <Link
            href="/login"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Sign in
          </Link>
          <Link href="/register" className={buttonVariants({ size: "sm" })}>
            Get started
          </Link>
        </>
      )}
      <ThemeToggle />
    </nav>
  );
}
