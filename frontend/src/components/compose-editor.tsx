"use client";

import {
  LoaderCircleIcon,
  SaveIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/lazy-code-editor";
import { Button } from "@/components/ui/button";
import { errorMessage, filesUrl } from "@/lib/files";
import type { FileContentResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

const COMPOSE_FILE = "compose.yaml";
const DEFAULT_COMPOSE =
  "# Describe this project's services here.\nservices: {}\n";

/** Edit a blank project's compose.yaml, standalone or inside Settings. */
export function ComposeEditor({
  serverId,
  embedded = false,
}: {
  serverId: number;
  embedded?: boolean;
}) {
  const [value, setValue] = useState("");
  const [baseline, setBaseline] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        filesUrl(serverId, "/content", { path: COMPOSE_FILE }),
      );
      const content =
        response.status === 404
          ? DEFAULT_COMPOSE
          : response.ok
            ? ((await response.json()) as FileContentResponse).content
            : null;
      if (content === null) {
        throw new Error(
          await errorMessage(response, "Could not load compose.yaml."),
        );
      }
      setValue(content);
      setBaseline(content);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load compose.yaml.",
      );
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (saving || value === baseline) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(
        filesUrl(serverId, "/content", {
          path: COMPOSE_FILE,
          overwrite: "true",
        }),
        {
          method: "PUT",
          headers: { "Content-Type": "text/plain" },
          body: value,
        },
      );
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not save compose.yaml."),
        );
      }
      setBaseline(value);
      toast.success("Saved compose.yaml");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save compose.yaml.",
      );
    } finally {
      setSaving(false);
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save();
  };

  return (
    <form
      method="post"
      onSubmit={handleSubmit}
      className={cn(
        "flex flex-col gap-4",
        embedded ? "min-h-0" : "h-full min-h-0",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {embedded ? (
            <p className="text-sm font-medium">
              <code className="font-mono text-foreground">compose.yaml</code>
            </p>
          ) : (
            <>
              <h2 className="text-lg font-medium tracking-[-0.02em]">Main</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Define this project in{" "}
                <code className="font-mono text-foreground">compose.yaml</code>.
              </p>
            </>
          )}
        </div>
        <Button
          type="submit"
          size={embedded ? "sm" : "default"}
          disabled={saving || loading || value === baseline}
        >
          {saving ? (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          ) : (
            <HugeiconsIcon icon={SaveIcon} data-icon="inline-start" />
          )}
          Save
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="mt-0.5 size-4 shrink-0"
          />
          {error}
        </p>
      )}

      <div
        className={cn(
          "overflow-hidden rounded-xl border bg-background",
          embedded ? "h-80" : "min-h-0 flex-1",
        )}
      >
        {loading ? (
          <div className="grid h-full place-items-center text-sm text-muted-foreground">
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="size-5 animate-spin motion-reduce:animate-none"
            />
          </div>
        ) : (
          <CodeEditor
            path={COMPOSE_FILE}
            value={value}
            onChange={setValue}
            onSave={() => void save()}
          />
        )}
      </div>
    </form>
  );
}
