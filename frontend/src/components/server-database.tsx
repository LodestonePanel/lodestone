"use client";

import {
  CheckIcon,
  CopyIcon,
  LockIcon,
  ViewIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { InlineError } from "@/components/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { errorMessage } from "@/lib/files";
import type { ConnectionScheme, ServerConnection } from "@/lib/types";

const ENGINE_LABELS: Record<ConnectionScheme, string> = {
  postgresql: "PostgreSQL",
  mysql: "MySQL / MariaDB",
  mongodb: "MongoDB",
  redis: "Redis / Valkey",
};

type Endpoint = { host: string; port: number };

/** `scheme://user:password@host:port/database` for the given endpoint. */
export function connectionUrl(
  connection: ServerConnection,
  { host, port }: Endpoint,
) {
  const user = encodeURIComponent(connection.user);
  const password = encodeURIComponent(connection.password);
  const database = encodeURIComponent(connection.database);
  const address = `${host}:${port}`;
  switch (connection.scheme) {
    case "postgresql":
    case "mysql":
      return `${connection.scheme}://${user}:${password}@${address}/${database}`;
    case "mongodb":
      // Root users created by MONGO_INITDB_* live in the admin database.
      return `mongodb://${user}:${password}@${address}/${database}?authSource=admin`;
    case "redis":
      return user
        ? `redis://${user}:${password}@${address}`
        : `redis://:${password}@${address}`;
  }
}

/** A command-line client invocation for the given endpoint. */
export function connectionCommand(
  connection: ServerConnection,
  endpoint: Endpoint,
) {
  const { host, port } = endpoint;
  switch (connection.scheme) {
    case "postgresql":
      return `psql "${connectionUrl(connection, endpoint)}"`;
    case "mysql":
      return `mysql -h ${host} -P ${port} -u ${connection.user} -p'${connection.password}' ${connection.database}`;
    case "mongodb":
      return `mongosh "${connectionUrl(connection, endpoint)}"`;
    case "redis":
      return `redis-cli -h ${host} -p ${port} -a '${connection.password}'`;
  }
}

/** Connection details and ready-made connection strings of a database. */
export function ServerDatabase({ serverId }: { serverId: number }) {
  const [connection, setConnection] = useState<ServerConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panelHost, setPanelHost] = useState<string | null>(null);

  useEffect(() => {
    setPanelHost(window.location.hostname);
    let cancelled = false;
    fetch(`/v0/servers/${serverId}/connection`)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(
            await errorMessage(response, "Could not load the connection."),
          );
        }
        return (await response.json()) as ServerConnection;
      })
      .then((data) => {
        if (!cancelled) setConnection(data);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load the connection.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [serverId]);

  if (error) return <InlineError message={error} />;
  if (!connection || !panelHost) {
    return (
      <div className="space-y-3" aria-busy>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </div>
    );
  }

  const isPrivate = connection.exposure === "private";
  const outside: Endpoint = {
    host: isPrivate ? "127.0.0.1" : connection.host || panelHost,
    port: connection.port,
  };
  const inside: Endpoint | null = connection.networkAlias
    ? { host: connection.networkAlias, port: connection.containerPort }
    : null;

  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">
            {ENGINE_LABELS[connection.scheme]}
          </h1>
          <p className="text-sm text-muted-foreground">
            Credentials were generated when this server was created.
          </p>
        </div>
        <Badge variant={isPrivate ? "secondary" : "outline"}>
          {isPrivate ? <HugeiconsIcon icon={LockIcon} /> : <Globe />}
          {isPrivate ? "Private" : "Public"}
        </Badge>
      </header>

      <section className="rounded-xl border bg-card">
        <dl className="divide-y text-sm">
          <Field label="Host" value={outside.host} />
          <Field label="Port" value={String(outside.port)} />
          {connection.user && <Field label="User" value={connection.user} />}
          <Field label="Password" value={connection.password} secret />
          {connection.database && (
            <Field label="Database" value={connection.database} />
          )}
        </dl>
      </section>

      <ConnectionGroup
        title={isPrivate ? "From the server's machine" : "From anywhere"}
        description={
          isPrivate
            ? "This database is private: its port only listens on 127.0.0.1 of the machine (node) it runs on. Use an SSH tunnel to reach it from elsewhere."
            : "This database is reachable from the internet on its host port. Keep the password secret."
        }
        connection={connection}
        endpoint={outside}
      />
      {inside && (
        <ConnectionGroup
          title="From other servers"
          description={`Servers on the same node reach this database by its name on the shared "${connection.network}" network; servers on other nodes cannot. New servers join it automatically.`}
          connection={connection}
          endpoint={inside}
        />
      )}
    </div>
  );
}

function ConnectionGroup({
  title,
  description,
  connection,
  endpoint,
}: {
  title: string;
  description: string;
  connection: ServerConnection;
  endpoint: Endpoint;
}) {
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="grid gap-2">
        <CopyLine
          label="Connection string"
          value={connectionUrl(connection, endpoint)}
        />
        <CopyLine
          label="Command line"
          value={connectionCommand(connection, endpoint)}
        />
      </div>
    </section>
  );
}

function Field({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const [revealed, setRevealed] = useState(false);
  const shown = secret && !revealed ? "•".repeat(16) : value;
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-1">
        <code className="min-w-0 flex-1 truncate font-mono text-[13px]">
          {shown}
        </code>
        {secret && (
          <IconButton
            label={revealed ? "Hide password" : "Show password"}
            onClick={() => setRevealed((value) => !value)}
          >
            <HugeiconsIcon icon={revealed ? ViewOffIcon : ViewIcon} />
          </IconButton>
        )}
        <CopyButton value={value} label={`Copy ${label.toLowerCase()}`} />
      </dd>
    </div>
  );
}

function CopyLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-muted/40 py-1.5 pr-1.5 pl-3">
      <span className="hidden w-32 shrink-0 text-xs text-muted-foreground sm:block">
        {label}
      </span>
      <code className="min-w-0 flex-1 truncate font-mono text-xs">{value}</code>
      <CopyButton value={value} label={`Copy ${label.toLowerCase()}`} />
    </div>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function copy() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
  }

  return (
    <IconButton label={copied ? "Copied" : label} onClick={copy}>
      {copied ? (
        <HugeiconsIcon
          icon={CheckIcon}
          className="text-emerald-600 dark:text-emerald-400"
        />
      ) : (
        <HugeiconsIcon icon={CopyIcon} />
      )}
    </IconButton>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClick}
            aria-label={label}
            className="shrink-0 text-muted-foreground"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
