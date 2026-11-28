import {
  ArrowRightIcon,
  FolderIcon,
  SquareTerminalIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { TerminalLine } from "@/components/terminal-line";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";

const features = [
  {
    icon: SquareTerminalIcon,
    title: "Live console",
    text: "Follow the color-coded log as it happens and run commands with arrow-key history.",
  },
  {
    icon: FolderIcon,
    title: "Real file access",
    text: "Edit server.properties, drop in mods, and download a folder as an archive.",
  },
  {
    icon: UsersIcon,
    title: "Your choice of owner",
    text: "Assign ownership to a teammate. As the creator, you keep access too.",
  },
];

const ESC = String.fromCharCode(27);
const reset = `${ESC}[0m`;
const consoleLines = [
  `${ESC}[0;32m[Server] Starting Minecraft on 0.0.0.0:25565${reset}`,
  `${ESC}[0;37mLoading libraries, please wait…${reset}`,
  `${ESC}[0;36mPreparing level ${ESC}[1m"world"${reset}`,
  `${ESC}[0;32mDone (4.812s)!${reset} For help, type ${ESC}[1mhelp${reset}`,
];

export default function Home() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand />
          <nav aria-label="Account" className="flex items-center gap-1">
            <Link
              href="/login"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Sign in
            </Link>
            <Link href="/register" className={buttonVariants({ size: "sm" })}>
              Get started
            </Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-14 sm:px-6 sm:pt-20"
      >
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <div>
            <p className="font-mono text-xs text-muted-foreground">
              Minecraft server panel
            </p>
            <h1 className="mt-4 max-w-xl text-4xl font-semibold tracking-[-0.04em] text-balance sm:text-6xl">
              Every server, one panel.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-muted-foreground">
              Create a world in a few clicks, watch its console, and edit its
              files without leaving the browser. Each server runs in its own
              container with its own address.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className={buttonVariants({ size: "lg" })}>
                Create an account
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
              <Link
                href="/login"
                className={buttonVariants({ size: "lg", variant: "outline" })}
              >
                Sign in
              </Link>
            </div>
            <p className="mt-5 font-mono text-xs text-muted-foreground">
              Choose software, pick a port, accept the EULA. That is the setup.
            </p>
          </div>

          <div
            aria-hidden
            className="console-surface overflow-hidden rounded-xl border shadow-lg"
          >
            <div className="console-header flex items-center justify-between gap-3 border-b px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[var(--granite-clay)] font-mono text-[0.65rem] font-semibold text-[#2a1a12]">
                  S
                </span>
                <span className="truncate font-medium">survival</span>
                <span className="console-line--system hidden font-mono text-xs sm:inline">
                  :25565
                </span>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--console-border)] px-2.5 py-1 text-xs font-medium">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                Running
              </span>
            </div>
            <div className="terminal-scroll space-y-1 overflow-x-auto px-4 py-5 font-mono text-xs leading-6">
              {consoleLines.map((line) => (
                <p key={line} className="whitespace-nowrap">
                  <TerminalLine text={line} />
                </p>
              ))}
              <p className="console-line--command whitespace-nowrap">
                &gt; list
              </p>
              <p className="console-line--system whitespace-nowrap">
                There are 2 of a max of 20 players online
              </p>
            </div>
            <div className="console-prompt console-line--system flex items-center gap-2 border-t px-4 py-3 font-mono text-xs">
              <span>&gt;</span>
              <span>Type a command to control your server</span>
            </div>
          </div>
        </div>

        <section
          aria-labelledby="features-heading"
          className="mt-20 border-t pt-10 sm:mt-28"
        >
          <h2 id="features-heading" className="sr-only">
            What Granite does
          </h2>
          <div className="grid gap-8 sm:grid-cols-3 sm:gap-0 sm:divide-x">
            {features.map(({ icon: Icon, title, text }) => (
              <div
                key={title}
                className="flex gap-4 sm:px-6 sm:first:pl-0 sm:last:pr-0"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-muted/50 text-muted-foreground">
                  <Icon className="size-4" />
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

      <footer className="border-t py-6">
        <div className="mx-auto w-full max-w-6xl px-4 text-xs text-muted-foreground sm:px-6">
          Granite runs on a Rust API and Podman. One panel for every world you
          host.
        </div>
      </footer>
    </div>
  );
}
