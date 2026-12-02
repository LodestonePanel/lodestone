"use client";

import {
  ChevronLeftIcon,
  CodeIcon,
  EyeIcon,
  LoaderCircleIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/lazy-code-editor";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest, causeMessage } from "@/lib/client-api";
import {
  DEFAULT_JAR_API,
  draftToToml,
  type ServiceDraft,
  tomlToDraft,
} from "@/lib/services";
import type { ServiceDefinition } from "@/lib/types";
import { cn } from "@/lib/utils";

const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const INITIAL_DRAFT: ServiceDraft = {
  name: "",
  description: "",
  jarApi: DEFAULT_JAR_API,
  software: "paper",
  memoryMb: 2048,
  cpuCores: 2,
  pidsLimit: 512,
  env: "",
};

/** Standalone service creator with a visual form and a TOML editor. */
export function ServiceCreator({
  collectionId,
  collectionName,
  canManage,
}: {
  collectionId: number;
  collectionName: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<"visual" | "toml">("visual");
  const [key, setKey] = useState("");
  const [draft, setDraft] = useState<ServiceDraft>(INITIAL_DRAFT);
  const [source, setSource] = useState(() => draftToToml(INITIAL_DRAFT));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function switchView(next: "visual" | "toml") {
    if (next === view) return;
    if (next === "visual") {
      // Pull the fields back out of the current TOML text.
      setDraft(tomlToDraft(source));
    } else {
      setSource(draftToToml(draft));
    }
    setError(null);
    setView(next);
  }

  function update<K extends keyof ServiceDraft>(
    field: K,
    value: ServiceDraft[K],
  ) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (view === "visual") setSource(draftToToml(next));
  }

  async function handleSubmit() {
    setError(null);
    const trimmedKey = key.trim();
    if (!KEY_PATTERN.test(trimmedKey)) {
      setError(
        "Keys are 1-64 lowercase letters, digits, '-' or '_', starting with a letter or digit.",
      );
      return;
    }
    const toml = view === "toml" ? source : draftToToml(draft);
    if (!toml.trim()) {
      setError("Write a service definition.");
      return;
    }

    setPending(true);
    try {
      const service = await apiRequest<ServiceDefinition>(
        "/v0/admin/services",
        {
          method: "POST",
          body: { key: trimmedKey, source: toml },
          fallbackError: "Could not create the service.",
        },
      );
      await apiRequest(`/v0/admin/collections/${collectionId}/services`, {
        method: "POST",
        body: { serviceKey: service.key },
        fallbackError: "Could not add the service to this collection.",
      });
      toast.success(`Added ${service.name} to ${collectionName}`);
      router.push(`/admin/collections/${collectionId}`);
      router.refresh();
    } catch (cause) {
      setError(causeMessage(cause, "Could not create the service."));
      setPending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <Link
        href={`/admin/collections/${collectionId}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <HugeiconsIcon icon={ChevronLeftIcon} className="size-4" />
        {collectionName}
      </Link>

      <div className="mt-4">
        <h1 className="text-2xl font-semibold tracking-[-0.03em]">
          New service
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Create a service template in <b>{collectionName}</b>. A service pulls
          its server JAR from the API you specify, and versions are chosen when
          a server is created.
        </p>
      </div>

      <div
        className="mt-6 flex items-center gap-1 rounded-xl border bg-muted/30 p-1"
        role="tablist"
        aria-label="Editor mode"
      >
        <button
          type="button"
          role="tab"
          aria-selected={view === "visual"}
          onClick={() => switchView("visual")}
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
            view === "visual"
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <HugeiconsIcon icon={EyeIcon} className="size-4" />
          Visual editor
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "toml"}
          onClick={() => switchView("toml")}
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
            view === "toml"
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <HugeiconsIcon icon={CodeIcon} className="size-4" />
          TOML editor
        </button>
      </div>

      <div className="mt-4 grid gap-4 rounded-xl border bg-card p-4 sm:p-6">
        <div className="grid gap-2">
          <Label htmlFor="service-key">
            Key
            <RequiredMark />
          </Label>
          <Input
            id="service-key"
            required
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            disabled={pending || !canManage}
            placeholder="velocity"
            value={key}
            onChange={(event) => setKey(event.target.value.toLowerCase())}
            aria-invalid={
              (key.length > 0 && !KEY_PATTERN.test(key)) || undefined
            }
            className="font-mono"
          />
          <p className="text-xs text-muted-foreground">
            Becomes{" "}
            <code className="font-mono">services/{key || "key"}.toml</code>.
          </p>
        </div>

        {view === "visual" ? (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="service-name">
                Name
                <RequiredMark />
              </Label>
              <Input
                id="service-name"
                required
                maxLength={100}
                disabled={pending || !canManage}
                placeholder="Velocity proxy"
                value={draft.name}
                onChange={(event) => update("name", event.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="service-description">Description</Label>
              <Textarea
                id="service-description"
                maxLength={500}
                disabled={pending || !canManage}
                placeholder="What does this service run?"
                value={draft.description}
                onChange={(event) => update("description", event.target.value)}
                rows={2}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="service-jar-api">
                JAR API
                <RequiredMark />
              </Label>
              <Input
                id="service-jar-api"
                required
                disabled={pending || !canManage}
                placeholder={DEFAULT_JAR_API}
                value={draft.jarApi}
                onChange={(event) => update("jarApi", event.target.value)}
                className="font-mono"
              />
              <p className="text-xs text-muted-foreground">
                Base URL of an API that serves JARs. Defaults to MC Utils.
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="service-software">
                Platform key
                <RequiredMark />
              </Label>
              <Input
                id="service-software"
                required
                disabled={pending || !canManage}
                placeholder="paper, velocity, purpur…"
                value={draft.software}
                onChange={(event) =>
                  update("software", event.target.value.toLowerCase())
                }
                className="font-mono"
              />
              <p className="text-xs text-muted-foreground">
                Used as the path segment of the JAR API. Any name is allowed.
              </p>
            </div>
            <fieldset
              className="grid gap-3 sm:grid-cols-3"
              disabled={pending || !canManage}
            >
              <div className="grid gap-2">
                <Label htmlFor="service-memory">Memory (MiB)</Label>
                <Input
                  id="service-memory"
                  type="number"
                  min={0}
                  max={16384}
                  value={draft.memoryMb}
                  onChange={(event) =>
                    update("memoryMb", Number(event.target.value))
                  }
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
                  onChange={(event) =>
                    update("cpuCores", Number(event.target.value))
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="service-pids">PIDs</Label>
                <Input
                  id="service-pids"
                  type="number"
                  min={0}
                  max={4096}
                  value={draft.pidsLimit}
                  onChange={(event) =>
                    update("pidsLimit", Number(event.target.value))
                  }
                />
              </div>
            </fieldset>
            <p className="text-xs text-muted-foreground">
              0 or empty uses the container runtime default.
            </p>
          </div>
        ) : (
          <div className="grid gap-2">
            <Label>Definition</Label>
            <div className="h-96 overflow-hidden rounded-xl border bg-background">
              <CodeEditor
                path={`services/${key || "new-service"}.toml`}
                value={source}
                onChange={setSource}
                onSave={() => void handleSubmit()}
                readOnly={pending || !canManage}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Press ⌘/Ctrl+S in the editor to create the service.
            </p>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="mt-0.5 size-4 shrink-0"
          />
          <pre className="min-w-0 overflow-x-auto font-mono text-xs whitespace-pre-wrap">
            {error}
          </pre>
        </div>
      )}

      <div className="mt-6 flex items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => router.push(`/admin/collections/${collectionId}`)}
        >
          Cancel
        </Button>
        <Button
          type="button"
          disabled={pending || !canManage}
          onClick={handleSubmit}
        >
          {pending && (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          )}
          Create service
        </Button>
      </div>
    </div>
  );
}
