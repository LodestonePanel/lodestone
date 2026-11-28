"use client";

import { Loader2Icon, SaveIcon, TriangleAlertIcon } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CodeEditor } from "@/components/code-editor";
import { Button } from "@/components/ui/button";
import { errorMessage, filesUrl } from "@/lib/files";
import type { FileContentResponse } from "@/lib/types";

const COMPOSE_FILE = "compose.yaml";
const DEFAULT_COMPOSE =
  "# Describe this project's services here.\nservices: {}\n";

/** The Main tab for blank projects: edit the project's compose.yaml. */
export function ComposeEditor({ serverId }: { serverId: number }) {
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
      onSubmit={handleSubmit}
      className="flex h-full min-h-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-medium tracking-[-0.02em]">Main</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Define this project in{" "}
            <code className="font-mono text-foreground">compose.yaml</code>.
          </p>
        </div>
        <Button
          type="submit"
          disabled={saving || loading || value === baseline}
        >
          {saving ? (
            <Loader2Icon className="animate-spin" data-icon="inline-start" />
          ) : (
            <SaveIcon data-icon="inline-start" />
          )}
          Save changes
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-xl border bg-background">
        {loading ? (
          <div className="grid h-full place-items-center text-sm text-muted-foreground">
            <Loader2Icon className="size-5 animate-spin motion-reduce:animate-none" />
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
