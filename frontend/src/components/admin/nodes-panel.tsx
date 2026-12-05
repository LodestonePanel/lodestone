"use client";

import {
  AlertCircleIcon,
  CheckIcon,
  CopyIcon,
  CpuIcon,
  HardDriveIcon,
  LoaderCircleIcon,
  PencilEdit02Icon,
  RamMemoryIcon,
  ServerStack01Icon,
  TrashIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDeleteDialog } from "@/components/admin/confirm-delete-dialog";
import { formatBytes } from "@/components/admin/servers-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest, causeMessage } from "@/lib/client-api";
import type { CreateNodeResponse, Node, NodesResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

/** How often node status is refreshed while the page is visible. */
const POLL_MS = 10_000;

/** "12 s ago", "5 min ago", "3 h ago". */
function ago(unixSeconds: number | null, now: number) {
  if (unixSeconds === null) return "never";
  const seconds = Math.max(0, Math.round(now / 1000 - unixSeconds));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86_400)} d ago`;
}

/**
 * The machines servers run on: status, load and the agent's version, with
 * add, edit, disable and remove for accounts with `nodes.manage`.
 */
export function NodesPanel({
  initial,
  adding,
  onAddingChange,
}: {
  initial: NodesResponse;
  /** The "Add node" dialog lives in the page header. */
  adding: boolean;
  onAddingChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [editing, setEditing] = useState<Node | null>(null);
  const [removing, setRemoving] = useState<Node | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiRequest<NodesResponse>("/v0/admin/nodes"));
      setNow(Date.now());
    } catch {
      // Keep the last known state; the next poll tries again.
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(tick);
    };
  }, [load]);

  async function setEnabled(node: Node, enabled: boolean) {
    setToggling(node.id);
    try {
      await apiRequest<Node>(`/v0/admin/nodes/${node.id}`, {
        method: "PATCH",
        body: { enabled },
        fallbackError: "Could not update the node.",
      });
      toast.success(
        enabled
          ? `${node.name} takes new servers again`
          : `${node.name} no longer gets new servers`,
      );
      await load();
    } catch (cause) {
      toast.error(causeMessage(cause, "Could not update the node."));
    } finally {
      setToggling(null);
    }
  }

  return (
    <>
      <p className="mb-4 text-sm text-muted-foreground">
        Servers run on nodes. Players connect to their node&apos;s public host,
        and a server&apos;s server-&lt;id&gt; name on the shared network only
        reaches servers on the same node.
        {data.defaultNodeId !== null &&
          ` New servers go to ${
            data.nodes.find((node) => node.id === data.defaultNodeId)?.name ??
            "the default node"
          } unless another node is chosen (most free memory).`}
      </p>
      <ul className="grid gap-3 lg:grid-cols-2">
        {data.nodes.map((node) => (
          <NodeCard
            key={node.id}
            node={node}
            now={now}
            isDefault={node.id === data.defaultNodeId}
            toggling={toggling === node.id}
            onEdit={() => setEditing(node)}
            onRemove={() => setRemoving(node)}
            onToggle={() => void setEnabled(node, !node.enabled)}
          />
        ))}
      </ul>

      <AddNodeDialog
        open={adding}
        onOpenChange={onAddingChange}
        onCreated={() => {
          void load();
          router.refresh();
        }}
      />
      <EditNodeDialog
        node={editing}
        onClose={() => setEditing(null)}
        onSaved={() => void load()}
      />
      <ConfirmDeleteDialog
        open={removing !== null}
        title={`Remove ${removing?.name ?? "node"}?`}
        description="The panel forgets this node and its token. Stop the agent on that machine afterwards. Nodes with servers cannot be removed."
        action="Remove node"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await apiRequest(`/v0/admin/nodes/${removing.id}`, {
              method: "DELETE",
              fallbackError: "Could not remove the node.",
            });
          } catch (cause) {
            toast.error(causeMessage(cause, "Could not remove the node."));
            throw cause;
          }
          toast.success(`${removing.name} removed`);
          await load();
          router.refresh();
        }}
      />
    </>
  );
}

function NodeCard({
  node,
  now,
  isDefault,
  toggling,
  onEdit,
  onRemove,
  onToggle,
}: {
  node: Node;
  now: number;
  isDefault: boolean;
  toggling: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onToggle: () => void;
}) {
  const { usage, resources } = node;
  const removeBlocker = node.local
    ? "The built-in node cannot be removed."
    : usage.serverCount > 0
      ? "Delete or move this node's servers first."
      : null;
  const memoryUsed =
    resources.memory_total_bytes !== null &&
    resources.memory_available_bytes !== null
      ? resources.memory_total_bytes - resources.memory_available_bytes
      : null;
  const diskUsed =
    resources.disk_total_bytes !== null &&
    resources.disk_available_bytes !== null
      ? resources.disk_total_bytes - resources.disk_available_bytes
      : null;

  return (
    <li
      className="flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-xs"
      data-testid={`node-${node.name}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-muted/50 text-muted-foreground">
            <HugeiconsIcon icon={ServerStack01Icon} className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-medium">{node.name}</h2>
              <StatusBadge node={node} />
              {node.local && <Badge variant="outline">This panel</Badge>}
              {isDefault && <Badge variant="secondary">Default</Badge>}
            </div>
            <p
              className="mt-0.5 truncate font-mono text-xs text-muted-foreground"
              title={node.url}
            >
              {node.local ? "Runs on the panel's machine" : node.url}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${node.name}`}
            onClick={onEdit}
          >
            <HugeiconsIcon icon={PencilEdit02Icon} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${node.name}`}
            title={removeBlocker ?? undefined}
            disabled={removeBlocker !== null}
            onClick={onRemove}
          >
            <HugeiconsIcon icon={TrashIcon} />
          </Button>
        </div>
      </div>

      {node.error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <HugeiconsIcon
            icon={AlertCircleIcon}
            className="mt-px size-3.5 shrink-0"
          />
          <span className="min-w-0 break-words">{node.error}</span>
        </p>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Meter
          icon={CpuIcon}
          label="CPU"
          value={`${usage.cpuPercent.toFixed(1)}%`}
          detail={
            resources.cpu_count !== null
              ? `${resources.cpu_count} cores`
              : undefined
          }
          ratio={
            resources.cpu_count
              ? usage.cpuPercent / (100 * resources.cpu_count)
              : undefined
          }
        />
        <Meter
          icon={RamMemoryIcon}
          label="RAM"
          value={formatBytes(usage.memoryBytes)}
          detail={
            resources.memory_total_bytes !== null
              ? `of ${formatBytes(resources.memory_total_bytes)}${
                  memoryUsed !== null
                    ? ` · host ${formatBytes(memoryUsed)} used`
                    : ""
                }`
              : "used by servers"
          }
          ratio={
            resources.memory_total_bytes
              ? (memoryUsed ?? usage.memoryBytes) / resources.memory_total_bytes
              : undefined
          }
        />
        <Meter
          icon={HardDriveIcon}
          label="Disk"
          value={formatBytes(usage.diskBytes)}
          detail={
            resources.disk_total_bytes !== null
              ? `of ${formatBytes(resources.disk_total_bytes)}`
              : "used by servers"
          }
          ratio={
            resources.disk_total_bytes
              ? (diskUsed ?? usage.diskBytes) / resources.disk_total_bytes
              : undefined
          }
        />
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3 text-xs sm:grid-cols-4">
        <Fact label="Servers">
          {usage.runningCount} running / {usage.serverCount}
        </Fact>
        <Fact label="Last seen">
          {node.local ? "now" : ago(node.lastSeenAt, now)}
        </Fact>
        <Fact label="Version">{node.version || "unknown"}</Fact>
        <Fact label="Runtime">
          {node.runtime
            ? `${node.runtime}${node.runtimeAvailable ? "" : " (down)"}`
            : "unknown"}
        </Fact>
        <Fact label="Public host">
          {node.publicHost || (node.local ? "panel's host name" : "not set")}
        </Fact>
        <Fact label="Ports from">{node.portBase}</Fact>
        <Fact label="SFTP ports from">{node.sftpPortBase}</Fact>
        <Fact label="New servers">
          <button
            type="button"
            onClick={onToggle}
            disabled={toggling}
            className="inline-flex items-center gap-1 font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
          >
            {toggling && (
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="size-3 animate-spin"
              />
            )}
            {node.enabled ? "Allowed · stop" : "Stopped · allow"}
          </button>
        </Fact>
      </dl>
    </li>
  );
}

function StatusBadge({ node }: { node: Node }) {
  if (!node.online) {
    return <Badge variant="destructive">Offline</Badge>;
  }
  return (
    <Badge
      variant="outline"
      className="gap-1.5 border-emerald-600/30 text-emerald-700 dark:text-emerald-400"
    >
      <span aria-hidden className="size-1.5 rounded-full bg-emerald-500" />
      Online
    </Badge>
  );
}

function Meter({
  icon,
  label,
  value,
  detail,
  ratio,
}: {
  icon: IconSvgElement;
  label: string;
  value: string;
  detail?: string;
  ratio?: number;
}) {
  const clamped = ratio === undefined ? null : Math.min(Math.max(ratio, 0), 1);
  return (
    <div className="min-w-0 rounded-lg border bg-muted/30 px-3 py-2">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon icon={icon} className="size-3.5" />
        {label}
      </div>
      <div className="mt-1 truncate text-sm font-medium tabular-nums">
        {value}
      </div>
      {clamped !== null && (
        <div
          aria-hidden
          className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn(
              "h-full rounded-full",
              clamped > 0.9 ? "bg-destructive" : "bg-[var(--lodestone-clay)]",
            )}
            style={{ width: `${clamped * 100}%` }}
          />
        </div>
      )}
      {detail && (
        <div className="mt-1 truncate text-[11px] text-muted-foreground">
          {detail}
        </div>
      )}
    </div>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium">{children}</dd>
    </div>
  );
}

function CopyBlock({
  label,
  value,
  rows,
}: {
  label: string;
  value: string;
  rows: number;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timeout);
  }, [copied]);
  const id = `copy-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id} className="text-xs">
          {label}
        </Label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          }}
        >
          <HugeiconsIcon
            icon={copied ? CheckIcon : CopyIcon}
            data-icon="inline-start"
          />
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <Textarea
        id={id}
        readOnly
        rows={rows}
        value={value}
        className="resize-none font-mono text-xs"
        onFocus={(event) => event.currentTarget.select()}
      />
    </div>
  );
}

function AddNodeDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [created, setCreated] = useState<CreateNodeResponse | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setCreated(null);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        {created ? (
          <NodeCreated created={created} />
        ) : (
          <AddNodeForm
            onCreated={(response) => {
              setCreated(response);
              onCreated();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddNodeForm({
  onCreated,
}: {
  onCreated: (response: CreateNodeResponse) => void;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [publicHost, setPublicHost] = useState("");
  const [portBase, setPortBase] = useState("25565");
  const [sftpPortBase, setSftpPortBase] = useState("2022");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await apiRequest<CreateNodeResponse>("/v0/admin/nodes", {
        method: "POST",
        body: {
          name: name.trim(),
          url: url.trim(),
          publicHost: publicHost.trim(),
          portBase: Number(portBase) || undefined,
          sftpPortBase: Number(sftpPortBase) || undefined,
        },
        fallbackError: "Could not add the node.",
      });
      toast.success(`${response.node.name} added`);
      onCreated(response);
    } catch (cause) {
      setError(causeMessage(cause, "Could not add the node."));
      setPending(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Add node</DialogTitle>
        <DialogDescription>
          A node is another machine that runs servers with the lodestone-node
          agent. You get its token and the command to start the agent next.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="node-name">Name</Label>
        <Input
          id="node-name"
          required
          maxLength={32}
          pattern="[A-Za-z0-9._\-]+"
          placeholder="node-1"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="node-url">Agent URL</Label>
        <Input
          id="node-url"
          required
          type="url"
          placeholder="https://node-1.example.com:8443"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          Where the panel reaches the agent. Use HTTPS or a private network such
          as WireGuard; plain HTTP is only safe on a trusted network.
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="node-public-host">Public host</Label>
        <Input
          id="node-public-host"
          placeholder="mc.example.com"
          value={publicHost}
          onChange={(event) => setPublicHost(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          Host name or IP players and SFTP clients connect to.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-2">
          <Label htmlFor="node-port-base">First server port</Label>
          <Input
            id="node-port-base"
            type="number"
            min={1024}
            max={65535}
            value={portBase}
            onChange={(event) => setPortBase(event.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="node-sftp-port-base">First SFTP port</Label>
          <Input
            id="node-sftp-port-base"
            type="number"
            min={1024}
            max={65535}
            value={sftpPortBase}
            onChange={(event) => setSftpPortBase(event.target.value)}
          />
        </div>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={pending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          )}
          Add node
        </Button>
      </DialogFooter>
    </form>
  );
}

function NodeCreated({ created }: { created: CreateNodeResponse }) {
  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Start the agent on {created.node.name}</DialogTitle>
        <DialogDescription>
          Run one of these on the node. The token is shown only now; the panel
          keeps just an encrypted copy. The node turns online within 30 seconds
          of the agent starting.
        </DialogDescription>
      </DialogHeader>
      <CopyBlock label="Token" value={created.token} rows={2} />
      <CopyBlock label="docker run" value={created.dockerRun} rows={7} />
      <CopyBlock label="compose.yaml" value={created.compose} rows={9} />
      <DialogFooter>
        <DialogClose render={<Button />}>Done</DialogClose>
      </DialogFooter>
    </div>
  );
}

function EditNodeDialog({
  node,
  onClose,
  onSaved,
}: {
  node: Node | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={node !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        {node && (
          <EditNodeForm
            key={node.id}
            node={node}
            onDone={() => {
              onSaved();
              onClose();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditNodeForm({ node, onDone }: { node: Node; onDone: () => void }) {
  const [name, setName] = useState(node.name);
  const [url, setUrl] = useState(node.local ? "" : node.url);
  const [publicHost, setPublicHost] = useState(node.publicHost);
  const [sftpPortBase, setSftpPortBase] = useState(String(node.sftpPortBase));
  const [enabled, setEnabled] = useState(node.enabled);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiRequest<Node>(`/v0/admin/nodes/${node.id}`, {
        method: "PATCH",
        body: node.local
          ? { publicHost: publicHost.trim(), enabled }
          : {
              name: name.trim(),
              url: url.trim(),
              publicHost: publicHost.trim(),
              sftpPortBase: Number(sftpPortBase) || undefined,
              enabled,
            },
        fallbackError: "Could not save the node.",
      });
      toast.success(`${name.trim() || node.name} saved`);
      onDone();
    } catch (cause) {
      setError(causeMessage(cause, "Could not save the node."));
      setPending(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Edit {node.name}</DialogTitle>
        <DialogDescription>
          {node.local
            ? "The built-in node is the panel's own machine. Its ports come from MC_PORT_BASE and SFTP_PORT_BASE."
            : "Changes apply to new connections right away. Servers stay on this node."}
        </DialogDescription>
      </DialogHeader>
      {!node.local && (
        <>
          <div className="grid gap-2">
            <Label htmlFor="edit-node-name">Name</Label>
            <Input
              id="edit-node-name"
              required
              maxLength={32}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="edit-node-url">Agent URL</Label>
            <Input
              id="edit-node-url"
              required
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>
        </>
      )}
      <div className="grid gap-2">
        <Label htmlFor="edit-node-host">Public host</Label>
        <Input
          id="edit-node-host"
          placeholder={node.local ? "The panel's host name" : "mc.example.com"}
          value={publicHost}
          onChange={(event) => setPublicHost(event.target.value)}
        />
      </div>
      {!node.local && (
        <div className="grid gap-2">
          <Label htmlFor="edit-node-sftp">First SFTP port</Label>
          <Input
            id="edit-node-sftp"
            type="number"
            min={1024}
            max={65535}
            value={sftpPortBase}
            onChange={(event) => setSftpPortBase(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Server ports start at {node.portBase}, as the agent reports
            (MC_PORT_BASE on the node).
          </p>
        </div>
      )}
      <Label className="items-start font-normal leading-snug">
        <Checkbox
          checked={enabled}
          onCheckedChange={(checked) => setEnabled(checked === true)}
          className="mt-0.5"
        />
        <span className="grid gap-0.5">
          <span>Takes new servers</span>
          <span className="text-xs text-muted-foreground">
            When off, existing servers keep running here but new ones go to
            other nodes.
          </span>
        </span>
      </Label>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={pending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          )}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
