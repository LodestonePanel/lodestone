"use client";

import {
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  LoaderCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/files";
import { cn } from "@/lib/utils";

type SftpInfo = {
  enabled: boolean;
  port?: number;
  username: string;
  usesAccountPassword: boolean;
  exposure: "public" | "private";
  state?: string;
  folder: string;
  /** The node's public host; empty means the panel's own host name. */
  host: string;
};

/**
 * SFTP access for desktop tools such as FileZilla or WinSCP. Shown to people
 * who may edit files; only the owner can turn it on or change the password.
 */
export function ServerSftp({
  serverId,
  canManage,
  embedded = false,
}: {
  serverId: number;
  canManage: boolean;
  /** Render inside an existing card instead of as a standalone panel. */
  embedded?: boolean;
}) {
  const [info, setInfo] = useState<SftpInfo | null>(null);
  const [hidden, setHidden] = useState(false);
  const [pending, setPending] = useState<"toggle" | "password" | null>(null);
  const [host, setHost] = useState("");
  const [password, setPassword] = useState("");
  const [passwordMode, setPasswordMode] = useState<"enable" | "update" | null>(
    null,
  );

  const load = useCallback(async () => {
    const response = await fetch(`/v0/servers/${serverId}/sftp`, {
      cache: "no-store",
    });
    // No file-edit permission (or the server is not ready): no SFTP section.
    if (!response.ok) {
      setHidden(true);
      return;
    }
    setInfo((await response.json()) as SftpInfo);
  }, [serverId]);

  useEffect(() => {
    setHost(window.location.hostname);
    void load();
  }, [load]);

  function closePasswordForm() {
    setPasswordMode(null);
    setPassword("");
  }

  async function change(
    kind: "toggle" | "password",
    request: () => Promise<Response>,
    success: string,
  ) {
    setPending(kind);
    try {
      const response = await request();
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not change SFTP access."),
        );
      }
      setInfo((await response.json()) as SftpInfo);
      closePasswordForm();
      toast.success(success);
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not change SFTP access.",
      );
    } finally {
      setPending(null);
    }
  }

  function submitPassword() {
    if (!password) {
      toast.error("Enter your Lodestone account password.");
      return;
    }
    const update = passwordMode === "update";
    void change(
      "password",
      () =>
        fetch(
          update
            ? `/v0/servers/${serverId}/sftp/password`
            : `/v0/servers/${serverId}/sftp`,
          {
            method: update ? "POST" : "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              update ? { password } : { enabled: true, password },
            ),
          },
        ),
      update ? "SFTP password updated" : "SFTP turned on",
    );
  }

  if (hidden || !info) return null;
  const address =
    info.exposure === "private"
      ? "127.0.0.1"
      : info.host || host || "your-server";
  const sftpAddress = `sftp://${info.username}@${address}:${info.port ?? 22}`;

  return (
    <section
      aria-labelledby="sftp-heading"
      className={cn(!embedded && "rounded-xl border bg-card p-5 shadow-xs")}
    >
      <header className="flex items-center justify-between gap-3">
        <h3 id="sftp-heading" className="text-sm font-medium tracking-tight">
          SFTP access
        </h3>
        <Badge variant={info.enabled ? "secondary" : "outline"}>
          {info.enabled
            ? info.state === "running"
              ? "On"
              : (info.state ?? "On")
            : "Off"}
        </Badge>
      </header>
      <p className="mt-1 text-sm text-muted-foreground">
        Manage files with FileZilla, WinSCP or any SFTP client. Sign in with
        your Lodestone username and account password; the server's files are in
        the <code className="font-mono">data</code> folder.
      </p>

      {info.enabled && info.port && (
        <dl className="mt-4 grid gap-1 border-t pt-3 text-sm">
          <Row label="Host" value={address} />
          <Row label="Port" value={String(info.port)} />
          <Row label="Username" value={info.username} />
          <Row label="Address" value={sftpAddress} />
          <div className="flex items-center gap-2">
            <dt className="w-20 shrink-0 text-muted-foreground">Password</dt>
            <dd className="min-w-0 flex-1 text-xs">
              {info.usesAccountPassword
                ? "Your Lodestone account password"
                : "Set below to use your account password"}
            </dd>
          </div>
        </dl>
      )}
      {info.enabled && !info.usesAccountPassword && (
        <p className="mt-2 text-xs text-muted-foreground">
          This login was created before SFTP used account passwords. Enter your
          current Lodestone password below to switch it over.
        </p>
      )}
      {info.enabled && info.exposure === "private" && (
        <p className="mt-2 text-xs text-muted-foreground">
          This server is private, so SFTP only listens on the panel host. Use an
          SSH tunnel, or make the server public under Network access.
        </p>
      )}
      {info.enabled && info.port && (
        <p className="mt-2 text-xs text-muted-foreground">
          Your Lodestone account password is never shown here. If you change it,
          update the SFTP password below.
        </p>
      )}

      {canManage && passwordMode && (
        <div className="mt-4 grid gap-2 rounded-lg border bg-muted/30 p-3">
          <Label htmlFor={`sftp-password-${serverId}`} className="text-xs">
            {passwordMode === "enable"
              ? "Lodestone account password"
              : "Current Lodestone account password"}
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={`sftp-password-${serverId}`}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submitPassword();
                }
              }}
              className="h-7 min-w-40 flex-1"
              autoFocus
            />
            <Button
              type="button"
              size="sm"
              disabled={pending !== null || !password}
              onClick={submitPassword}
            >
              {pending === "password" && (
                <HugeiconsIcon
                  icon={LoaderCircleIcon}
                  className="animate-spin motion-reduce:animate-none"
                  data-icon="inline-start"
                />
              )}
              {passwordMode === "enable" ? "Turn on" : "Update"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending !== null}
              onClick={closePasswordForm}
            >
              Cancel
            </Button>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            This is the password you sign in to Lodestone with. It is used once
            to set up the SFTP login and is never shown again or sent back to
            this page.
          </p>
        </div>
      )}

      {canManage && (
        <div className="mt-4 flex flex-wrap gap-2">
          {info.enabled ? (
            <>
              {info.port && (
                <a
                  href={sftpAddress}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <HugeiconsIcon
                    icon={ArrowUpRightIcon}
                    data-icon="inline-end"
                  />
                  Open in SFTP client
                </a>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending !== null}
                onClick={() => {
                  setPasswordMode("update");
                  setPassword("");
                }}
              >
                {info.usesAccountPassword ? "Update password" : "Set password"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending !== null}
                onClick={() =>
                  void change(
                    "toggle",
                    () =>
                      fetch(`/v0/servers/${serverId}/sftp`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ enabled: false }),
                      }),
                    "SFTP turned off",
                  )
                }
              >
                {pending === "toggle" && (
                  <HugeiconsIcon
                    icon={LoaderCircleIcon}
                    className="animate-spin motion-reduce:animate-none"
                    data-icon="inline-start"
                  />
                )}
                Turn off
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={pending !== null}
              onClick={() => {
                setPasswordMode("enable");
                setPassword("");
              }}
            >
              Turn on SFTP
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <div className="flex items-center gap-2">
      <dt className="w-20 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-0.5">
        <code className="min-w-0 flex-1 truncate font-mono text-xs">
          {value}
        </code>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          }}
          className="text-muted-foreground"
        >
          <HugeiconsIcon
            icon={copied ? CheckIcon : CopyIcon}
            className={copied ? "text-emerald-600 dark:text-emerald-400" : ""}
          />
        </Button>
      </dd>
    </div>
  );
}
