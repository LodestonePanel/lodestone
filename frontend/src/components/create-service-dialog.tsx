"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { createService, updateService } from "@/lib/api";
import {
  draftToToml,
  INITIAL_DRAFT,
  SOFTWARE_OPTIONS,
  type ServiceDraft,
  tomlToDraft,
} from "@/lib/toml";
import type { Service } from "@/lib/types";

const TomlEditor = dynamic(
  () => import("@/components/toml-editor").then((module) => module.TomlEditor),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-80 place-items-center text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" />
      </div>
    ),
  },
);

const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

interface CreateServiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  initialService?: Service;
}

export function CreateServiceDialog({
  open,
  onOpenChange,
  onCreated,
  initialService,
}: CreateServiceDialogProps) {
  const [view, setView] = useState<"visual" | "toml">("visual");
  const [key, setKey] = useState("");
  const [draft, setDraft] = useState<ServiceDraft>(INITIAL_DRAFT);
  const [source, setSource] = useState(() => draftToToml(INITIAL_DRAFT));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextSource = initialService?.source ?? draftToToml(INITIAL_DRAFT);
    setKey(initialService?.key ?? "");
    setSource(nextSource);
    setDraft(tomlToDraft(nextSource));
    setView("visual");
    setError(null);
  }, [open, initialService]);

  function switchView(next: "visual" | "toml") {
    if (next === view) return;
    if (next === "visual") setDraft(tomlToDraft(source));
    else setSource(draftToToml(draft));
    setError(null);
    setView(next);
  }

  function update<K extends keyof ServiceDraft>(field: K, value: ServiceDraft[K]) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (view === "visual") setSource(draftToToml(next));
  }

  async function handleSubmit() {
    setError(null);
    const toml = view === "toml" ? source : draftToToml(draft);
    if (!initialService) {
      const trimmedKey = key.trim();
      if (!KEY_PATTERN.test(trimmedKey)) {
        setError("Key must be 1-64 lowercase letters, digits, '-' or '_'.");
        return;
      }
    }
    setPending(true);
    try {
      if (initialService) await updateService(initialService.key, toml);
      else await createService(key.trim(), toml);
      onCreated();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the service.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader className="pr-8">
          <DialogTitle>
            {initialService ? `Edit ${initialService.name}` : "New service"}
          </DialogTitle>
          <DialogDescription>
            Define a Minecraft service or point at any Docker image. The key is its file name.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          <Label htmlFor="service-key">Key</Label>
          <Input
            id="service-key"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            placeholder="papercore"
            className="font-mono"
            disabled={Boolean(initialService)}
          />
        </div>

        <Tabs value={view} onValueChange={(next) => switchView(next as "visual" | "toml")}>
          <TabsList>
            <TabsTrigger value="visual">Visual editor</TabsTrigger>
            <TabsTrigger value="toml">TOML editor</TabsTrigger>
          </TabsList>

          <TabsContent value="visual" className="mt-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="service-name">Name</Label>
                <Input
                  id="service-name"
                  value={draft.name}
                  onChange={(event) => update("name", event.target.value)}
                  placeholder="Paper"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="service-software">Software</Label>
                <select
                  id="service-software"
                  value={draft.software}
                  onChange={(event) => update("software", event.target.value)}
                  className="h-8 w-full rounded-2xl border border-border bg-muted/50 px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  {SOFTWARE_OPTIONS.map((software) => (
                    <option key={software} value={software}>
                      {software || "None — run image as-is"}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  Clear software to use a plain Docker image.
                </p>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="service-image">Docker image</Label>
                <Input
                  id="service-image"
                  value={draft.image}
                  onChange={(event) => update("image", event.target.value)}
                  placeholder="itzg/minecraft-server"
                  className="font-mono"
                />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="service-description">Description</Label>
                <Input
                  id="service-description"
                  value={draft.description}
                  onChange={(event) => update("description", event.target.value)}
                  placeholder="What this service runs"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="service-port">Container port</Label>
                <Input
                  id="service-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={draft.containerPort}
                  onChange={(event) => update("containerPort", Number(event.target.value))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="service-command">Startup command</Label>
                <Input
                  id="service-command"
                  value={draft.startupCommand}
                  onChange={(event) => update("startupCommand", event.target.value)}
                  placeholder="sh -c ..."
                  className="font-mono"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="service-memory">Memory (MB)</Label>
                <Input
                  id="service-memory"
                  type="number"
                  min={0}
                  max={16384}
                  value={draft.memoryMb}
                  onChange={(event) => update("memoryMb", Number(event.target.value))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="service-cpu">CPU cores</Label>
                <Input
                  id="service-cpu"
                  type="number"
                  min={0}
                  max={32}
                  value={draft.cpuCores}
                  onChange={(event) => update("cpuCores", Number(event.target.value))}
                />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="service-env">Extra environment variables</Label>
                <Textarea
                  id="service-env"
                  value={draft.env}
                  onChange={(event) => update("env", event.target.value)}
                  placeholder={'DIFFICULTY = "normal"'}
                  className="min-h-20 font-mono text-xs"
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="toml" className="mt-4">
            <div className="overflow-hidden rounded-2xl border">
              <TomlEditor value={source} onChange={setSource} />
            </div>
          </TabsContent>
        </Tabs>

        {error && (
          <p className="whitespace-pre-wrap text-xs text-destructive" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={pending}>
            {pending && <Loader2 className="animate-spin motion-reduce:animate-none" />}
            {initialService ? "Save changes" : "Save service"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
