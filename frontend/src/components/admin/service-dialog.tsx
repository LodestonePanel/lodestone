"use client";

import {
  LoaderCircleIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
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
import { apiRequest, causeMessage } from "@/lib/client-api";
import { SERVICE_TEMPLATE } from "@/lib/services";
import type { ServiceDefinition, ServiceSourceResponse } from "@/lib/types";

// Monaco touches `window` when its module is evaluated, so the editor must
// never be part of the server render of the admin page.
const CodeEditor = dynamic(
  () => import("@/components/code-editor").then((mod) => mod.CodeEditor),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-full place-items-center text-sm text-muted-foreground">
        <HugeiconsIcon
          icon={LoaderCircleIcon}
          className="size-5 animate-spin motion-reduce:animate-none"
        />
      </div>
    ),
  },
);

const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** `null` closes the dialog; `key: null` creates a new service. */
export type ServiceDialogTarget = { key: string | null } | null;

/** Create or edit a service definition as raw TOML. */
export function ServiceDialog({
  target,
  onClose,
}: {
  target: ServiceDialogTarget;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        {target && (
          <ServiceForm
            key={target.key ?? "new"}
            serviceKey={target.key}
            onDone={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ServiceForm({
  serviceKey,
  onDone,
}: {
  serviceKey: string | null;
  onDone: () => void;
}) {
  const router = useRouter();
  const editing = serviceKey !== null;
  const [key, setKey] = useState(serviceKey ?? "");
  const [source, setSource] = useState(editing ? "" : SERVICE_TEMPLATE);
  const [loading, setLoading] = useState(editing);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (serviceKey === null) return;
    let cancelled = false;
    apiRequest<ServiceSourceResponse>(`/v0/admin/services/${serviceKey}`, {
      fallbackError: "Could not load the service definition.",
    })
      .then((data) => {
        if (cancelled) return;
        setSource(data.source);
        // Surface why a broken file is broken before the admin edits it.
        setError(data.error ?? null);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(causeMessage(cause, "Could not load the service definition."));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [serviceKey]);

  const keyInvalid = !editing && key.length > 0 && !KEY_PATTERN.test(key);

  async function save() {
    if (pending || loading) return;
    if (!editing && !KEY_PATTERN.test(key)) {
      setError(
        "Keys are 1-64 lowercase letters, digits, '-' or '_', starting with a letter or digit.",
      );
      return;
    }
    setError(null);
    setPending(true);
    try {
      const service = editing
        ? await apiRequest<ServiceDefinition>(
            `/v0/admin/services/${serviceKey}`,
            {
              method: "PUT",
              body: { source },
              fallbackError: "Could not save the service definition.",
            },
          )
        : await apiRequest<ServiceDefinition>("/v0/admin/services", {
            method: "POST",
            body: { key, source },
            fallbackError: "Could not create the service definition.",
          });
      toast.success(
        editing ? `Saved ${service.name}` : `Added ${service.name}`,
      );
      onDone();
      router.refresh();
    } catch (cause) {
      setError(causeMessage(cause, "Could not save the service definition."));
      setPending(false);
    }
  }

  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <DialogHeader>
        <DialogTitle>{editing ? "Edit service" : "New service"}</DialogTitle>
        <DialogDescription>
          A service is a server template defined in TOML, like a Pterodactyl
          egg. It is checked when you save; invalid definitions are rejected.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor="service-key">
          Key
          {!editing && <RequiredMark />}
        </Label>
        <Input
          id="service-key"
          required
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          readOnly={editing}
          disabled={pending}
          placeholder="minecraft-paper"
          value={key}
          onChange={(event) => setKey(event.target.value.toLowerCase())}
          aria-invalid={keyInvalid || undefined}
          className="font-mono"
        />
        <p
          className={
            keyInvalid
              ? "text-xs text-destructive"
              : "text-xs text-muted-foreground"
          }
        >
          {editing
            ? `Stored as services/${key}.toml. The key cannot be changed.`
            : "Lowercase letters, digits, '-' and '_'. Becomes the file name."}
        </p>
      </div>

      <div className="grid gap-2">
        <Label>Definition</Label>
        <div className="h-80 overflow-hidden rounded-xl border bg-background">
          {loading ? (
            <div className="grid h-full place-items-center text-sm text-muted-foreground">
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="size-5 animate-spin motion-reduce:animate-none"
              />
            </div>
          ) : (
            <CodeEditor
              path={`services/${serviceKey ?? "new-service"}.toml`}
              value={source}
              onChange={setSource}
              onSave={() => void save()}
              readOnly={pending}
            />
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Press ⌘/Ctrl+S in the editor to save.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="mt-0.5 size-4 shrink-0"
          />
          <pre className="min-w-0 overflow-x-auto font-mono text-xs leading-5 whitespace-pre-wrap">
            {error}
          </pre>
        </div>
      )}

      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={pending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={pending || loading}>
          {pending && (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          )}
          {editing ? "Save service" : "Add service"}
        </Button>
      </DialogFooter>
    </form>
  );
}
