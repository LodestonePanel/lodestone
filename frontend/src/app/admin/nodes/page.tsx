"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useQueryState } from "nuqs";
import { ArrowLeft, Boxes, Loader2, Pencil, Plus, PlugZap, Trash2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createNode, deleteNode, getNodes, testNodeConnection, updateNode } from "@/lib/api";
import { connectionLabels, connectionVariant } from "@/lib/node-status";
import type { Node, NodePayload } from "@/lib/types";

interface NodeForm {
  name: string;
  description: string;
  url: string;
  key: string;
}

const emptyForm: NodeForm = { name: "", description: "", url: "", key: "" };

export default function NodesPage() {
  const [tab, setTab] = useQueryState("tab", {
    defaultValue: "nodes",
    parse: (value) => (value === "services" ? "services" : "nodes"),
    serialize: (value) => value,
  });
  const [nodes, setNodes] = useState<Node[]>([]);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Node | null>(null);
  const [form, setForm] = useState<NodeForm>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Node | null>(null);

  const refresh = useCallback(async () => {
    try {
      setNodes(await getNodes());
      setOffline(false);
    } catch {
      setNodes([]);
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function openAdd() {
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(node: Node) {
    setEditing(node);
    setForm({
      name: node.name,
      description: node.description,
      url: node.url,
      // Keys are never returned by the API; leaving this blank keeps the key.
      key: "",
    });
    setFormError(null);
    setDialogOpen(true);
  }

  async function saveNode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const name = form.name.trim();
    const url = form.url.trim();
    const key = form.key.trim();
    if (!name || name.length > 64) {
      setFormError("Node name must be between 1 and 64 characters.");
      return;
    }
    if (!/^https?:\/\/[^\s]+$/i.test(url)) {
      setFormError("Daemon URL must be an http:// or https:// URL.");
      return;
    }
    if ((!editing || key) && (key.length < 32 || key.length > 128)) {
      setFormError("Daemon key must be between 32 and 128 characters.");
      return;
    }
    const payload: NodePayload = {
      name,
      description: form.description.trim(),
      url,
      ...(key ? { key } : {}),
    };
    setBusy(true);
    try {
      if (editing) await updateNode(editing.id, payload);
      else await createNode(payload);
      setDialogOpen(false);
      await refresh();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not save the node.");
    } finally {
      setBusy(false);
    }
  }

  async function test(node: Node) {
    setPageError(null);
    setTestingId(node.id);
    try {
      const result = await testNodeConnection(node.id);
      setNodes((current) =>
        current.map((entry) => (entry.id === node.id ? { ...entry, connection: result } : entry)),
      );
    } catch (cause) {
      setPageError(cause instanceof Error ? cause.message : "Could not test the connection.");
    } finally {
      setTestingId(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setPageError(null);
    try {
      await deleteNode(deleting.id);
      setDeleting(null);
      await refresh();
    } catch (cause) {
      setPageError(cause instanceof Error ? cause.message : "Could not delete the node.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" nativeButton={false} render={<Link href="/dashboard" />}>
          <ArrowLeft data-icon="inline-start" />
          Dashboard
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(value) => void setTab(value)} className="mt-8">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="services">
            <Boxes className="mr-1.5 h-4 w-4" />
            Services
          </TabsTrigger>
          <TabsTrigger value="nodes">Nodes</TabsTrigger>
        </TabsList>

        <TabsContent value="services">
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <header>
              <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">
                Services
              </h1>
              <p className="mt-3 text-sm text-muted-foreground">
                Templates offered when creating a Minecraft server.
              </p>
            </header>
            <Button nativeButton={false} render={<Link href="/admin?tab=services" />}>
              <Plus data-icon="inline-start" />
              New service
            </Button>
          </div>
          <p className="mt-8 text-center text-muted-foreground">
            Service management is available on the Services tab.
          </p>
        </TabsContent>

        <TabsContent value="nodes">
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <header>
              <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">Nodes</h1>
              <p className="mt-3 text-sm text-muted-foreground">
                Registered daemons. Authentication keys are stored privately and never shown here.
              </p>
              {offline && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Panel API is offline — start the backend with <code>cargo run</code>.
                </p>
              )}
            </header>
            <Button onClick={openAdd}>
              <Plus data-icon="inline-start" />
              Add node
            </Button>
          </div>

          {pageError && (
            <p
              className="mt-6 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              role="alert"
            >
              {pageError}
            </p>
          )}

          {nodes.length > 0 ? (
            <Card className="mt-8 gap-0 py-0">
              <ul className="divide-y divide-border/70">
                {nodes.map((node) => (
                  <li key={node.id} className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground ring-1 ring-foreground/5">
                      <Boxes className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-medium">{node.name}</h2>
                        <Badge variant={connectionVariant(node.connection.state)}>
                          {connectionLabels[node.connection.state]}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {node.description || "No description"}
                      </p>
                      <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                        {node.url}
                      </p>
                      {node.connection.info && (
                        <p className="mt-1 truncate text-[11px] text-muted-foreground">
                          {node.connection.info.name} {node.connection.info.version} ·{" "}
                          {node.connection.info.platform}/{node.connection.info.arch} · Podman{" "}
                          {node.connection.info.podmanAvailable ? "available" : "unavailable"}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void test(node)}
                        disabled={testingId === node.id}
                      >
                        {testingId === node.id ? (
                          <Loader2 className="animate-spin motion-reduce:animate-none" />
                        ) : (
                          <PlugZap />
                        )}
                        Test connection
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => openEdit(node)}
                        aria-label={`Edit ${node.name}`}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDeleting(node)}
                        aria-label={`Delete ${node.name}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            !offline && (
              <Empty className="mt-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Boxes />
                  </EmptyMedia>
                  <EmptyTitle>No nodes yet</EmptyTitle>
                  <EmptyDescription>
                    Register a daemon to make it available when creating servers.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button onClick={openAdd}>
                    <Plus data-icon="inline-start" />
                    Add node
                  </Button>
                </EmptyContent>
              </Empty>
            )
          )}

          <Dialog
            open={dialogOpen}
            onOpenChange={(open) => {
              if (!open) setDialogOpen(false);
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editing ? "Edit node" : "Add node"}</DialogTitle>
                <DialogDescription>
                  Register a Lodestone daemon. Remote daemons require HTTPS; local development
                  daemons may use HTTP on loopback.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={(event) => void saveNode(event)} className="grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="node-name" className="flex items-center gap-1.5">
                    Name
                    <span className="text-destructive" aria-hidden="true">
                      *
                    </span>
                  </Label>
                  <Input
                    id="node-name"
                    value={form.name}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, name: event.target.value }))
                    }
                    placeholder="Home node"
                    maxLength={64}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="node-description">Description</Label>
                  <Textarea
                    id="node-description"
                    value={form.description}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, description: event.target.value }))
                    }
                    placeholder="Optional"
                    rows={2}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="node-url" className="flex items-center gap-1.5">
                    Daemon URL
                    <span className="text-destructive" aria-hidden="true">
                      *
                    </span>
                  </Label>
                  <Input
                    id="node-url"
                    value={form.url}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, url: event.target.value }))
                    }
                    placeholder="https://node.example.com:8443"
                    type="url"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="node-key" className="flex items-center gap-1.5">
                    Authentication key
                    {!editing && (
                      <span className="text-destructive" aria-hidden="true">
                        *
                      </span>
                    )}
                  </Label>
                  <Input
                    id="node-key"
                    type="password"
                    value={form.key}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, key: event.target.value }))
                    }
                    placeholder={editing ? "Leave blank to keep the current key" : "Daemon key"}
                    autoComplete="off"
                  />
                </div>
                {formError && (
                  <p className="text-xs text-destructive" role="alert">
                    {formError}
                  </p>
                )}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
                    {editing ? "Save changes" : "Add node"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <AlertDialog
            open={deleting !== null}
            onOpenChange={(open) => {
              if (!open) setDeleting(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  The node registration is removed. Servers using this node cannot be deleted until
                  they are removed first.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => void confirmDelete()}
                  disabled={busy}
                >
                  {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </TabsContent>
      </Tabs>
    </div>
  );
}
